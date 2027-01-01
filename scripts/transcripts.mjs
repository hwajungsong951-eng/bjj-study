// 영상 자막(트랜스크립트) 수집기.
// 1) yt-dlp 자막/자동자막 (android_vr 클라이언트) → 2) 오디오 다운로드 + faster-whisper(CPU, small) 받아쓰기.
// 결과는 .cache/transcripts/<id>.json 에 저장해 다시 씁니다. 실패해도 예외를 던지지 않습니다.
// 회원 전용 영상은 저장소 시크릿 YT_COOKIES(Netscape 쿠키 파일 내용)가 있을 때만 시도합니다.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE_DIR = process.env.BJJ_TRANSCRIPT_CACHE || path.join(ROOT, '.cache', 'transcripts');
const WHISPER_MODEL = process.env.BJJ_WHISPER_MODEL || 'small';
const PYTHON = process.env.BJJ_PYTHON || 'python3';

export const MAIN_TOKEN_CAP = Number(process.env.BJJ_MAIN_TRANSCRIPT_TOKENS || 6000);
export const REF_TOKEN_CAP = Number(process.env.BJJ_REF_TRANSCRIPT_TOKENS || 1500);
export const MEMBERSHIP_TOKEN_CAP = Number(process.env.BJJ_MEMBERSHIP_TRANSCRIPT_TOKENS || 1500);

let cookieFile = null;
let cookieChecked = false;
let whisperBroken = false;
const memo = new Map();

function log(msg) {
  console.error('[자막] ' + msg);
}

function cookiesPath() {
  if (cookieChecked) return cookieFile;
  cookieChecked = true;
  const raw = String(process.env.YT_COOKIES || '').trim();
  if (!raw) return null;
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bjj-yt-'));
    const file = path.join(dir, 'cookies.txt');
    fs.writeFileSync(file, raw.endsWith('\n') ? raw : raw + '\n', { mode: 0o600 });
    cookieFile = file;
    log('YT_COOKIES 시크릿을 임시 쿠키 파일로 사용합니다.');
  } catch (error) {
    log('쿠키 파일 생성 실패: ' + error.message);
  }
  return cookieFile;
}

function run(cmd, args, timeoutMs) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
  return { ok: res.status === 0, status: res.status, stdout: res.stdout || '', stderr: res.stderr || '', error: res.error };
}

function stamp(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? h + ':' + String(m).padStart(2, '0') + ':' + sec : m + ':' + sec;
}

/** VTT → [{t, text}] (자동자막의 중복 줄을 제거) */
export function parseVtt(vtt) {
  const out = [];
  let cur = null;
  const seen = new Set();
  for (const raw of String(vtt).split(/\r?\n/)) {
    const line = raw.trim();
    const m = line.match(/^(\d{1,2}:)?(\d{2}):(\d{2})\.\d{3}\s+-->/);
    if (m) {
      cur = (m[1] ? Number(m[1].slice(0, -1)) * 3600 : 0) + Number(m[2]) * 60 + Number(m[3]);
      continue;
    }
    if (cur === null || !line || /^(WEBVTT|Kind:|Language:|NOTE)/.test(line) || /^\d+$/.test(line)) continue;
    const text = line.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/\s+/g, ' ').trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push({ t: cur, text });
  }
  return out;
}

/** 짧은 줄을 약 20초 단위 문단으로 합쳐 타임스탬프를 유지합니다. */
export function groupSegments(segments, windowSec = 20) {
  const out = [];
  for (const seg of segments) {
    const last = out[out.length - 1];
    if (last && seg.t - last.t < windowSec) last.text += ' ' + seg.text;
    else out.push({ t: seg.t, text: seg.text });
  }
  return out.map((s) => ({ t: s.t, text: s.text.replace(/\s+/g, ' ').trim() }));
}

export function estimateTokens(text) {
  let ascii = 0;
  let other = 0;
  for (const ch of String(text)) {
    if (ch.charCodeAt(0) < 128) ascii += 1; else other += 1;
  }
  return Math.ceil(ascii / 4 + other / 1.6);
}

function render(groups) {
  return groups.map((g) => '[' + stamp(g.t) + '] ' + g.text).join('\n');
}

/** 토큰 상한을 넘으면 영상 전체에 고르게 간격을 두고 문단을 남깁니다(처음·끝 포함). */
export function capTranscript(groups, cap) {
  const full = render(groups);
  if (estimateTokens(full) <= cap || groups.length <= 2) return { text: full, trimmed: false };
  let keep = groups.length;
  while (keep > 2) {
    keep = Math.max(2, Math.floor(keep * 0.85));
    const picked = [];
    for (let i = 0; i < keep; i += 1) {
      const idx = Math.round((i * (groups.length - 1)) / (keep - 1));
      if (!picked.includes(groups[idx])) picked.push(groups[idx]);
    }
    const text = render(picked);
    if (estimateTokens(text) <= cap) return { text, trimmed: true };
  }
  return { text: render(groups.slice(0, 2)), trimmed: true };
}

function pickSubtitleFile(dir, id) {
  const files = fs.readdirSync(dir).filter((f) => f.startsWith(id) && f.endsWith('.vtt'));
  const order = ['en-orig', 'en.', 'ko-orig', 'ko.'];
  for (const lang of order) {
    const hit = files.find((f) => f.includes('.' + lang));
    if (hit) return { file: path.join(dir, hit), lang: lang.replace('.', '') };
  }
  if (files.length) return { file: path.join(dir, files[0]), lang: 'other' };
  return null;
}

function tryYtDlpSubs(videoId, useCookies) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bjj-subs-'));
  const errors = [];
  try {
    for (const client of ['android_vr', 'default']) {
      const args = [
        '--skip-download', '--write-subs', '--write-auto-subs',
        '--sub-langs', 'en-orig,en,ko-orig,ko', '--sub-format', 'vtt',
        '--no-warnings', '--socket-timeout', '20', '--retries', '2',
        '-o', path.join(dir, videoId + '.%(ext)s')
      ];
      if (client !== 'default') args.push('--extractor-args', 'youtube:player_client=' + client);
      const ck = useCookies ? cookiesPath() : null;
      if (ck) args.push('--cookies', ck);
      args.push('https://www.youtube.com/watch?v=' + videoId);
      const res = run('yt-dlp', args, 90000);
      const picked = pickSubtitleFile(dir, videoId);
      if (picked) {
        const segments = parseVtt(fs.readFileSync(picked.file, 'utf8'));
        if (segments.length >= 3) return { segments, lang: picked.lang, client };
      }
      const err = (res.stderr || res.error?.message || '').split('\n').filter((l) => /ERROR/.test(l)).join(' ').slice(0, 200);
      errors.push(client + ': ' + (err || '자막 파일 없음'));
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return { segments: null, errors };
}

const WHISPER_SCRIPT = [
  'import sys, json, wave',
  'import numpy as np',
  'from faster_whisper import WhisperModel',
  'src, dst, name = sys.argv[1], sys.argv[2], sys.argv[3]',
  'w = wave.open(src)',
  'a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0',
  'model = WhisperModel(name, device="cpu", compute_type="int8")',
  'segments, info = model.transcribe(a, vad_filter=True, beam_size=5)',
  'out = [{"t": s.start, "text": s.text.strip()} for s in segments if s.text.strip()]',
  'json.dump({"language": info.language, "segments": out}, open(dst, "w"), ensure_ascii=False)',
  ''
].join('\n');

function tryWhisper(videoId, useCookies) {
  if (whisperBroken) return { segments: null, errors: ['whisper 사용 불가'] };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bjj-audio-'));
  try {
    const base = ['-f', 'bestaudio/best', '--no-warnings', '--socket-timeout', '20', '--retries', '2', '-o', path.join(dir, videoId + '.%(ext)s')];
    const ck = useCookies ? cookiesPath() : null;
    if (ck) base.push('--cookies', ck);
    const url = 'https://www.youtube.com/watch?v=' + videoId;
    let res = { stderr: '' };
    let audio = null;
    const errs = [];
    for (const client of ['default', 'android_vr', 'web_safari']) {
      const extra = client === 'default' ? [] : ['--extractor-args', 'youtube:player_client=' + client];
      res = run('yt-dlp', [...base, ...extra, url], 180000);
      audio = fs.readdirSync(dir).find((f) => f.startsWith(videoId + '.') && !f.endsWith('.part'));
      if (audio) break;
      errs.push(client + ': ' + (res.stderr || res.error?.message || '').split(String.fromCharCode(10)).filter((l) => /ERROR/.test(l)).join(' ').slice(0, 120));
    }
    res = { stderr: errs.join(' / '), error: res.error };
    if (!audio) {
      const err = (res.stderr || res.error?.message || '').split('\n').filter((l) => /ERROR/.test(l)).join(' ').slice(0, 200);
      return { segments: null, errors: ['오디오 다운로드 실패 ' + err] };
    }
    const wav = path.join(dir, videoId + '.wav');
    const ff = run('ffmpeg', ['-y', '-v', 'error', '-i', path.join(dir, audio), '-vn', '-ac', '1', '-ar', '16000', wav], 120000);
    if (!fs.existsSync(wav)) return { segments: null, errors: ['ffmpeg 변환 실패 ' + (ff.stderr || '').slice(0, 150)] };
    const script = path.join(dir, 'whisper.py');
    fs.writeFileSync(script, WHISPER_SCRIPT);
    const out = path.join(dir, 'out.json');
    const wh = run(PYTHON, [script, wav, out, WHISPER_MODEL], 20 * 60000);
    if (!fs.existsSync(out)) {
      const msg = (wh.stderr || wh.error?.message || '').slice(-300);
      if (/ModuleNotFoundError|No module named/.test(msg)) whisperBroken = true;
      return { segments: null, errors: ['whisper 실패 ' + msg] };
    }
    const data = JSON.parse(fs.readFileSync(out, 'utf8'));
    if (!data.segments?.length) return { segments: null, errors: ['whisper 결과 비어 있음'] };
    return { segments: data.segments, lang: data.language };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * 한 영상의 자막을 가져옵니다.
 * membership=true 이면 YT_COOKIES가 있을 때만 시도합니다.
 */
export async function getTranscript(videoId, { membership = false } = {}) {
  if (!videoId) return { video_id: videoId, ok: false, method: 'none', reason: 'video_id 없음' };
  const key = videoId + (membership ? ':m' : '');
  if (memo.has(key)) return memo.get(key);
  if (membership && !String(process.env.YT_COOKIES || '').trim()) {
    const skipped = { video_id: videoId, ok: false, method: 'skipped', reason: 'YT_COOKIES 없음 — 회원 전용 영상 자막은 건너뜁니다.' };
    log(videoId + ' 회원 전용: ' + skipped.reason);
    memo.set(key, skipped);
    return skipped;
  }
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const cacheFile = path.join(CACHE_DIR, videoId + '.json');
  if (fs.existsSync(cacheFile)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (cached?.groups?.length) {
        const hit = { ...cached, video_id: videoId, ok: true, cached: true };
        log(videoId + ' 캐시 사용 (' + cached.method + ', ' + cached.groups.length + '문단)');
        memo.set(key, hit);
        return hit;
      }
    } catch { /* refetch */ }
  }
  const started = Date.now();
  const notes = [];
  let method = 'none';
  let segments = null;
  const subs = tryYtDlpSubs(videoId, membership);
  if (subs.segments) {
    segments = subs.segments;
    method = 'yt-dlp-captions(' + subs.client + ',' + subs.lang + ')';
  } else {
    notes.push('yt-dlp 자막 실패: ' + (subs.errors || []).join(' / '));
    const wh = tryWhisper(videoId, membership);
    if (wh.segments) {
      segments = wh.segments;
      method = 'faster-whisper-' + WHISPER_MODEL + '(' + (wh.lang || '?') + ')';
    } else {
      notes.push('whisper 실패: ' + (wh.errors || []).join(' / '));
    }
  }
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  let result;
  if (segments) {
    const groups = groupSegments(segments);
    result = { video_id: videoId, ok: true, method, groups, chars: render(groups).length };
    fs.writeFileSync(cacheFile, JSON.stringify(result));
    log(videoId + ' 확보: ' + method + ', ' + groups.length + '문단, ' + result.chars + '자, ' + secs + '초');
  } else {
    result = { video_id: videoId, ok: false, method: 'none', reason: notes.join(' | ') };
    log(videoId + ' 자막 없음: ' + result.reason);
  }
  memo.set(key, result);
  return result;
}

/** 프롬프트에 넣을 자막 묶음을 만듭니다. */
export async function collectWeekTranscripts({ mainId, referenceIds = [], membershipId = null }) {
  const main = await getTranscript(mainId);
  const refs = [];
  for (const id of referenceIds) {
    if (!id || id === mainId || refs.some((r) => r.video_id === id)) continue;
    refs.push(await getTranscript(id));
  }
  const membership = membershipId ? await getTranscript(membershipId, { membership: true }) : null;
  const fmt = (t, cap) => {
    if (!t?.ok) return { video_id: t?.video_id || null, available: false, method: t?.method || 'none', note: t?.reason || '자막 없음' };
    const capped = capTranscript(t.groups, cap);
    return { video_id: t.video_id, available: true, method: t.method, trimmed: capped.trimmed, transcript: capped.text };
  };
  return {
    main: fmt(main, MAIN_TOKEN_CAP),
    references: refs.map((r) => fmt(r, REF_TOKEN_CAP)),
    membership: membership ? fmt(membership, MEMBERSHIP_TOKEN_CAP) : null,
    main_missing: !main.ok
  };
}

const COMMITTED_DIR = path.join(ROOT, 'data', 'transcripts');

export function renderTranscript(groups) {
  return render(groups);
}

/** 저장소에 커밋된 자막 data/transcripts/<id>.txt 를 읽습니다. 없으면 null. */
export function readCommittedTranscript(videoId) {
  if (!videoId) return null;
  const file = path.join(COMMITTED_DIR, videoId + '.txt');
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8');
  const groups = [];
  let method = 'committed';
  for (const line of raw.split(/\r?\n/)) {
    const meta = line.match(/^#\s*method:\s*(.+)$/);
    if (meta) { method = meta[1].trim(); continue; }
    if (line.startsWith('#')) continue;
    const m = line.match(/^\[(?:(\d+):)?(\d{1,2}):(\d{2})\]\s*(.*)$/);
    if (!m || !m[4].trim()) continue;
    const t = (m[1] ? Number(m[1]) * 3600 : 0) + Number(m[2]) * 60 + Number(m[3]);
    groups.push({ t, text: m[4].trim() });
  }
  if (!groups.length) return null;
  return { video_id: videoId, ok: true, method: 'committed:' + method, groups, chars: render(groups).length };
}

export function committedTranscriptPath(videoId) {
  return path.join(COMMITTED_DIR, videoId + '.txt');
}

/**
 * 커밋된 자막을 먼저 쓰고, 없을 때만 기존 방식(yt-dlp → whisper)으로 가져옵니다.
 */
export async function collectWeekTranscriptsPreferCommitted({ mainId, referenceIds = [], membershipId = null }) {
  const load = async (id, membership = false) => {
    if (!id) return { video_id: id, ok: false, method: 'none', reason: 'video_id 없음' };
    if (membership) return { video_id: id, ok: false, method: 'skipped', reason: '회원 전용 영상은 자막을 쓰지 않습니다.' };
    const committed = readCommittedTranscript(id);
    if (committed) {
      log(id + ' 커밋된 자막 사용 (' + committed.method + ', ' + committed.groups.length + '문단)');
      return committed;
    }
    return getTranscript(id);
  };
  const main = await load(mainId);
  const refs = [];
  for (const id of referenceIds) {
    if (!id || id === mainId || refs.some((r) => r.video_id === id)) continue;
    refs.push(await load(id));
  }
  const membership = membershipId ? await load(membershipId, true) : null;
  const fmt = (t, cap) => {
    if (!t?.ok) return { video_id: t?.video_id || null, available: false, method: t?.method || 'none', note: t?.reason || '자막 없음' };
    const capped = capTranscript(t.groups, cap);
    return { video_id: t.video_id, available: true, method: t.method, trimmed: capped.trimmed, transcript: capped.text };
  };
  return {
    main: fmt(main, MAIN_TOKEN_CAP),
    references: refs.map((r) => fmt(r, REF_TOKEN_CAP)),
    membership: membership ? fmt(membership, MEMBERSHIP_TOKEN_CAP) : null,
    main_missing: !main.ok
  };
}

// 김관장박사장 회원 전용 영상 받아쓰기 (박스 전용).
// 회원 전용 영상은 자막이 없으므로, 박스 브라우저의 로그인된 YouTube 세션을 yt-dlp --cookies-from-browser 로 사용해
// 오디오만 임시 폴더에 받고 /workspace/tts-asr-venv 의 faster-whisper 로 받아씁니다.
// 쿠키는 파일로 내보내거나 저장소에 저장하지 않습니다. 결과 자막 텍스트만 data/transcripts 에 저장합니다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const VENV_PYTHON = process.env.BJJ_ASR_PYTHON || '/workspace/tts-asr-venv/bin/python';
const MODEL = process.env.BJJ_MEMBERSHIP_WHISPER_MODEL || 'small';

export function membershipBrowserProfile() {
  const candidates = [process.env.BJJ_BROWSER_PROFILE, '/home/box/chrome-profile', '/mnt/bot/box/chrome-profile'].filter(Boolean);
  return candidates.find((p) => fs.existsSync(path.join(p, 'Default', 'Cookies')) || fs.existsSync(path.join(p, 'Default', 'Network', 'Cookies'))) || null;
}

function run(cmd, args, timeout) {
  return spawnSync(cmd, args, { encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024 });
}

function stamp(sec) {
  const s = Math.max(0, Math.floor(sec));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

const WHISPER = [
  'import sys, json, wave',
  'import numpy as np',
  'from faster_whisper import WhisperModel',
  'src, dst, name = sys.argv[1], sys.argv[2], sys.argv[3]',
  'w = wave.open(src)',
  'a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0',
  'model = WhisperModel(name, device="cpu", compute_type="int8")',
  'segments, info = model.transcribe(a, vad_filter=True, beam_size=5)',
  'json.dump({"language": info.language, "segments": [{"t": s.start, "text": s.text.strip()} for s in segments if s.text.strip()]}, open(dst, "w"), ensure_ascii=False)',
  ''
].join('\n');

export function transcribeMembershipVideo(videoId) {
  const profile = membershipBrowserProfile();
  if (!profile) return { ok: false, reason: '박스 브라우저 프로필을 찾지 못해 멤버십 영상을 받을 수 없습니다.' };
  if (!fs.existsSync(VENV_PYTHON)) return { ok: false, reason: '받아쓰기 환경이 없습니다: ' + VENV_PYTHON };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bjj-member-'));
  try {
    const dl = run('yt-dlp', ['--cookies-from-browser', 'chrome:' + profile, '-f', 'bestaudio/best', '--no-warnings', '--retries', '2', '-o', path.join(dir, videoId + '.%(ext)s'), 'https://www.youtube.com/watch?v=' + videoId], 300000);
    const audio = fs.readdirSync(dir).find((f) => f.startsWith(videoId + '.') && !f.endsWith('.part'));
    if (!audio) {
      const err = String(dl.stderr || dl.error?.message || '').split('\n').filter((l) => /ERROR/.test(l)).join(' ').slice(0, 220);
      return { ok: false, reason: '멤버십 오디오 다운로드 실패 ' + err };
    }
    const wav = path.join(dir, videoId + '.wav');
    run('ffmpeg', ['-y', '-v', 'error', '-i', path.join(dir, audio), '-vn', '-ac', '1', '-ar', '16000', wav], 180000);
    if (!fs.existsSync(wav)) return { ok: false, reason: 'ffmpeg 변환 실패' };
    const script = path.join(dir, 'whisper.py');
    fs.writeFileSync(script, WHISPER);
    const out = path.join(dir, 'out.json');
    const wh = run(VENV_PYTHON, [script, wav, out, MODEL], 40 * 60000);
    if (!fs.existsSync(out)) return { ok: false, reason: 'whisper 실패 ' + String(wh.stderr || wh.error?.message || '').slice(-200) };
    const data = JSON.parse(fs.readFileSync(out, 'utf8'));
    if (!data.segments?.length) return { ok: false, reason: 'whisper 결과가 비어 있음' };
    const text = data.segments.map((s) => '[' + stamp(s.t) + '] ' + s.text).join('\n');
    return { ok: true, method: 'membership-audio-faster-whisper-' + MODEL + '(' + (data.language || '?') + ', cookies-from-browser)', text, lines: data.segments.length };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

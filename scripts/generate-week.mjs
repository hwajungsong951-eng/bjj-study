#!/usr/bin/env node
/**
 * Generate one weekly lesson (Korean translation + AI summary + practice plan)
 * from 4 YouTube metadata entries and 3 original source texts.
 *
 * The API key stays in .env / process environment. It is never written to data.
 *
 * Usage:
 *   node scripts/generate-week.mjs --month 2026-12 --week 2
 *   node scripts/generate-week.mjs --month 2026-12 --week 2 --input scripts/inputs/2026-12-w2.json
 *   node scripts/generate-week.mjs --month 2026-12 --week 2 --dry-run
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import fs, { existsSync, readFileSync } from 'node:fs';
import path, { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { requestCurriculum } from './opencode-chat.mjs';
import { readLearningChannels, learningPromptContext, learningPromptRules } from './learning-channels.mjs';
import { fetchVideoEvidence, isRealShort } from './youtube-evidence.mjs';
import { collectWeekTranscripts, collectWeekTranscriptsPreferCommitted } from './transcripts.mjs';
import { validateBriefing, validateCoachStyle, validateMentalImage, validateNogiAdaptation, validatePracticeProgram, validateExpertCoachDepth, validateCoachBrief, groupIssuesByRequirement } from './briefing-check.mjs';
import { loadTranscriptNotes } from './transcript-notes.mjs';
import { reviewWeekSelection, validatePrincipleCards, principleIssueLines, fallbackPrincipleCardsToMain, validateConceptSection } from './content-match.mjs';
import { earlierMembershipUses } from './membership-history.mjs';
import { stageForWeek, buildDraftMessages, buildJudgeReviseMessages, buildFlashJudgeMessages, buildSelectionCheckMessages, goldExample } from './prompts.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_BASE_URL = 'https://opencode.ai/zen/go/v1';
const DEFAULT_MODEL = 'deepseek-v4.1-flash';
const SESSION_ID = process.env.OPENCODE_GO_SESSION_ID || `bjj-week-${process.pid}-${Date.now()}`;

function loadEnv() {
  const envPath = resolve(ROOT, '.env');
  if (!existsSync(envPath)) return;
  for (const rawLine of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[match[1]] === undefined) process.env[match[1]] = value;
  }
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) continue;
    const body = token.slice(2);
    const equals = body.indexOf('=');
    if (equals >= 0) {
      args[body.slice(0, equals)] = body.slice(equals + 1);
    } else if (argv[index + 1] && !argv[index + 1].startsWith('--')) {
      args[body] = argv[index + 1];
      index += 1;
    } else {
      args[body] = true;
    }
  }
  return args;
}

function printHelp() {
  console.log(`주간 BJJ 콘텐츠 생성기

사용법:
  node scripts/generate-week.mjs --month 2026-12 --week 2 [options]

옵션:
  --month <YYYY-MM>   대상 월 (필수)
  --week <1-5>        대상 주차 (필수)
  --input <path>      입력 JSON (기본: scripts/inputs/YYYY-MM-wN.json)
  --month-file <path> 월간 JSON (기본: data/months/YYYY-MM.json)
  --dry-run           파일에 병합하지 않고 결과만 출력
  --help              이 도움말

입력 파일이 없으면 4개 영상·3개 소스 템플릿을 자동 생성합니다.
원문 텍스트는 번역용으로만 API에 보내고 data/*.json에는 저장하지 않습니다.

환경변수 (.env 또는 셸):
  OPENCODE_GO_BASE_URL   예: ${DEFAULT_BASE_URL}
  OPENCODE_GO_API_KEY    OpenCode Go API 키
  OPENCODE_GO_MODEL      DeepSeek 모델 ID (예: ${DEFAULT_MODEL})
`);
}

function requireEnv(name) {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`${name}가 비어 있습니다. .env.example을 .env로 복사하고 값을 채워 주세요.`);
  }
  return value.trim();
}

async function readProfile() {
  const configPath = resolve(ROOT, 'data/config.json');
  if (!existsSync(configPath)) return {};
  try {
    const config = JSON.parse(await readFile(configPath, 'utf8'));
    const profile = config?.profile || {};
    const latest = profile.latest_diagnostic || {};
    const belts = Array.isArray(config?.belt_options) ? config.belt_options : [];
    const beltKey = String(profile.current_belt || '').toLowerCase();
    const belt = belts.find((item) => (
      String(item.id || '').toLowerCase() === beltKey || String(item.label || '').toLowerCase() === beltKey
    ));
    return {
      current_belt: profile.current_belt || '',
      current_belt_ko: belt?.ko || profile.current_belt || '',
      current_stripes: Number(profile.current_stripes) || 0,
      target_belt: profile.target_belt || '',
      gi_preference: profile.gi_preference || latest.gi_preference || 'Gi',
      blocked_area: profile.blocked_area || latest.blocked_area || '',
      sparring_style: profile.sparring_style || latest.sparring_style || ''
    };
  } catch (error) {
    console.warn(`data/config.json 프로필을 읽지 못했습니다: ${error.message}`);
    return {};
  }
}

function describeProfile(profile) {
  const parts = [];
  if (profile.current_belt) {
    parts.push(`${profile.current_belt_ko || profile.current_belt} ${Number(profile.current_stripes) || 0}그랄`);
  }
  if (profile.target_belt) parts.push(`목표 ${profile.target_belt}`);
  if (profile.gi_preference) {
    parts.push(/병행|both/i.test(profile.gi_preference) ? '도복(Gi)·노기(No-Gi) 병행' : `${profile.gi_preference} 중심`);
  }
  if (profile.blocked_area) parts.push(`막히는 영역: ${profile.blocked_area}`);
  if (profile.sparring_style) parts.push(`스파링 성향: ${profile.sparring_style}`);
  return parts.length ? parts.join(' · ') : '프로필 정보 없음';
}

async function chat(messages) {
  return requestCurriculum({ messages, sessionId: SESSION_ID, userAgent: 'bjj-study-weekly-generator/1.0' });
}

function extractJSON(raw) {
  let text = String(raw).trim();
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) {
    throw new Error(`JSON 객체를 찾지 못했습니다. 응답 앞부분: ${text.slice(0, 240)}`);
  }
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch (error) {
    throw new Error(`JSON 파싱 실패: ${error.message}\n응답 앞부분: ${text.slice(0, 400)}`);
  }
}

function isHTTPURL(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch (error) {
    return false;
  }
}

function inputTemplate(monthId, weekNumber) {
  return {
    month_id: monthId,
    week_number: weekNumber,
    label: `${weekNumber}주차`,
    date_range: 'MM.DD – MM.DD',
    subtopic: '이번 주에 다룰 세부 주제를 한 문장으로 적으세요',
    tags: ['니슬라이스', '가드패스'],
    videos: Array.from({ length: 4 }, (_, index) => ({
      video_id: 'PLACEHOLDER',
      title: `YouTube 영상 제목 ${index + 1}`,
      channel: '채널명',
      language: '영어',
      duration: '0:00',
      url: 'https://www.youtube.com/watch?v=PLACEHOLDER',
      timestamps: [{ time: '0:00', label: '핵심 구간' }],
      tags: ['니슬라이스']
    })),
    principle_videos: Array.from({ length: 4 }, (_, index) => ({
      id: `principle-${monthId}-w${weekNumber}-${index + 1}`,
      video_id: 'PLACEHOLDER',
      title: `핵심원리 ${index + 1} 영상 제목`,
      title_ko: `핵심원리 ${index + 1} 영상`,
      channel: '채널명',
      url: 'https://www.youtube.com/watch?v=PLACEHOLDER',
      start: 0,
      tags: ['니슬라이스']
    })),
    sources: [
      {
        source: 'Reddit · r/bjj',
        source_type: 'reddit',
        author: '작성자',
        title: '원문 제목',
        original_url: 'https://www.reddit.com/r/bjj/',
        language: '영어',
        published: '',
        original_text: '여기에 원문 전체 텍스트를 붙여넣으세요. API는 이 텍스트를 번역용으로만 사용하고 결과 JSON에는 저장하지 않습니다.',
        tags: ['Reddit', '니슬라이스']
      },
      {
        source: 'BJJ Fanatics',
        source_type: 'blog',
        author: 'Fanatics Authors',
        title: '원문 제목',
        original_url: 'https://bjjfanatics.com/blogs/news/',
        language: '영어',
        published: '',
        original_text: '여기에 두 번째 원문 전체 텍스트를 붙여넣으세요.',
        tags: ['블로그', '가드패스']
      },
      {
        source: 'Grapplearts',
        source_type: 'blog',
        author: '작성자',
        title: '원문 제목',
        original_url: 'https://www.grapplearts.com/',
        language: '영어',
        published: '',
        original_text: '여기에 세 번째 원문 전체 텍스트를 붙여넣으세요.',
        tags: ['블로그', '니슬라이스']
      }
    ]
  };
}

function validateInput(input, monthId, weekNumber) {
  const problems = [];
  if (input.month_id && input.month_id !== monthId) problems.push(`month_id(${input.month_id})가 --month(${monthId})와 다릅니다.`);
  if (input.week_number && Number(input.week_number) !== weekNumber) problems.push(`week_number(${input.week_number})가 --week(${weekNumber})와 다릅니다.`);
  if (!Array.isArray(input.videos) || input.videos.length !== 4) problems.push('videos는 정확히 4개여야 합니다.');
  if (!Array.isArray(input.principle_videos) || input.principle_videos.length !== 4) problems.push('principle_videos는 정확히 4개여야 합니다.');
  if (!Array.isArray(input.sources) || input.sources.length !== 3) problems.push('sources는 정확히 3개여야 합니다.');

  (input.videos || []).forEach((video, index) => {
    if (!video?.video_id) problems.push(`videos[${index}].video_id가 없습니다.`);
    if (!video?.title) problems.push(`videos[${index}].title이 없습니다.`);
    if (!video?.channel) problems.push(`videos[${index}].channel이 없습니다.`);
    if (!video?.url || !isHTTPURL(video.url)) problems.push(`videos[${index}].url이 유효한 http(s) URL이 아닙니다.`);
  });

  (input.principle_videos || []).forEach((video, index) => {
    if (!video?.video_id) problems.push(`principle_videos[${index}].video_id가 없습니다.`);
    if (!video?.title_ko) problems.push(`principle_videos[${index}].title_ko가 없습니다.`);
    if (!video?.channel) problems.push(`principle_videos[${index}].channel이 없습니다.`);
    if (!video?.url || !isHTTPURL(video.url)) problems.push(`principle_videos[${index}].url이 유효한 http(s) URL이 아닙니다.`);
    if (video?.start !== undefined && (!Number.isInteger(Number(video.start)) || Number(video.start) < 0)) {
      problems.push(`principle_videos[${index}].start는 0 이상의 정수여야 합니다.`);
    }
  });

  (input.sources || []).forEach((source, index) => {
    if (!source?.source) problems.push(`sources[${index}].source가 없습니다.`);
    if (!source?.title) problems.push(`sources[${index}].title이 없습니다.`);
    if (!source?.original_url || !isHTTPURL(source.original_url)) problems.push(`sources[${index}].original_url이 유효한 http(s) URL이 아닙니다.`);
    if (!source?.original_text || String(source.original_text).trim().length < 80) {
      problems.push(`sources[${index}].original_text가 너무 짧습니다. 번역할 원문을 붙여넣으세요.`);
    }
  });

  if (problems.length) {
    throw new Error(`입력 파일을 확인해 주세요:\n- ${problems.join('\n- ')}`);
  }
}

function stampKey(time) {
  const parts = String(time || '').trim().split(':').map((n) => Number(n));
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return String(time || '').trim();
  return String(parts.reduce((acc, n) => acc * 60 + n, 0));
}

function isOnlyStart(list) {
  return !list || !list.length || list.every((item) => stampKey(item.time) === '0');
}

/** Keep real chapter times from discovery. Model labels are used only when they point at those chapter times. */
function preferChapterTimestamps(generatedValue, inputValue) {
  const generated = normalizeTimestamps(generatedValue);
  const input = normalizeTimestamps(inputValue);
  const fallback = [{ time: '0:00', label: '영상 시작' }];
  if (input && input.length >= 2 && !isOnlyStart(input)) {
    if (!generated || isOnlyStart(generated)) return input;
    const allowed = new Set(input.map((item) => stampKey(item.time)));
    const matched = generated.filter((item) => allowed.has(stampKey(item.time)));
    if (matched.length >= 2) return matched;
    return input;
  }
  const chosen = generated || input || fallback;
  return chosen.map((item) => ({
    time: item.time,
    label: /^대략/.test(item.label) ? item.label : ('대략 ' + item.label)
  }));
}

function normalizeTimestamps(value) {
  if (!Array.isArray(value)) return null;
  const cleaned = value
    .filter((item) => item && typeof item.time === 'string' && typeof item.label === 'string')
    .map((item) => ({ time: item.time.trim(), label: item.label.trim() }))
    .filter((item) => item.time && item.label);
  return cleaned.length ? cleaned : null;
}

function strings(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim());
}


function normalizeNogiAdaptation(value) {
  if (!value || typeof value !== 'object') return null;
  const swaps = Array.isArray(value.grip_swaps)
    ? value.grip_swaps
      .filter((item) => item && typeof item.gi === 'string' && typeof item.nogi === 'string' && item.gi.trim() && item.nogi.trim())
      .map((item) => ({ gi: item.gi.trim(), nogi: item.nogi.trim() }))
      .slice(0, 5)
    : [];
  const summary = typeof value.summary === 'string' ? value.summary.trim() : '';
  const reactionChanges = typeof value.reaction_changes === 'string' ? value.reaction_changes.trim() : '';
  const staysSame = typeof value.stays_same === 'string' ? value.stays_same.trim() : '';
  const noVideo = Boolean(value.no_video_available);
  let video = null;
  if (!noVideo && value.video && typeof value.video === 'object' && value.video.video_id) {
    const id = String(value.video.video_id).trim();
    const start = Number(value.video.start);
    video = {
      video_id: id,
      title: String(value.video.title || '').trim(),
      title_ko: String(value.video.title_ko || value.video.title || '').trim(),
      channel: String(value.video.channel || '').trim(),
      url: String(value.video.url || ('https://www.youtube.com/watch?v=' + id)).trim(),
      start: Number.isFinite(start) && start >= 0 ? Math.floor(start) : 0,
      is_short: Boolean(value.video.is_short || String(value.video.url || '').includes('/shorts/'))
    };
  }
  if (!summary && !swaps.length && !video) return null;
  return {
    ...(noVideo ? { no_video_available: true } : {}),
    ...(video ? { video } : {}),
    summary,
    grip_swaps: swaps,
    ...(reactionChanges ? { reaction_changes: reactionChanges } : {}),
    ...(staysSame ? { stays_same: staysSame } : {}),
    tips: strings(value.tips).slice(0, 3)
  };
}

function normalizeBriefing(value, inputShorts = [], inputMembership = []) {
  if (!value || typeof value !== 'object') return null;
  const out = {};
  ['goal', 'body_cue', 'avoid_mistake', 'entry_note', 'mental_picture', 'entry_gi', 'entry_nogi', 'key_detail', 'sparring_cue'].forEach((key) => {
    if (typeof value[key] === 'string' && value[key].trim()) out[key] = value[key].trim();
  });
  for (const key of ['shorts_cue', 'membership_watch_focus']) {
    if (typeof value[key] === 'string' && value[key].trim()) out[key] = value[key].trim();
  }
  const flowSteps = strings(value.flow_steps).slice(0, 8);
  if (flowSteps.length) out.flow_steps = flowSteps;
  if (value.mental_image && typeof value.mental_image === 'object' && !Array.isArray(value.mental_image)) {
    const mi = {};
    for (const k of ['short_explains', 'hold_picture', 'watch_points']) {
      if (typeof value.mental_image[k] === 'string' && value.mental_image[k].trim()) mi[k] = value.mental_image[k].trim();
    }
    if (Object.keys(mi).length) out.mental_image = mi;
  }

  // Only allow verified shorts from inputShorts (prevent hallucinated IDs)
  const verifiedShortMap = new Map((Array.isArray(inputShorts) ? inputShorts : []).filter((s) => s?.video_id).map((s) => [s.video_id, s]));
  if (Array.isArray(value.shorts) && verifiedShortMap.size) {
    const cleanShorts = value.shorts
      .filter((s) => s?.video_id && verifiedShortMap.has(s.video_id))
      .map((s) => {
        const base = verifiedShortMap.get(s.video_id);
        return {
          video_id: base.video_id,
          title: base.title,
          title_ko: typeof s.title_ko === 'string' && s.title_ko.trim() ? s.title_ko.trim() : base.title,
          channel: base.channel,
          url: base.url || `https://www.youtube.com/shorts/${base.video_id}`,
          duration: base.duration || s.duration || '',
          is_membership: Boolean(base.is_membership),
          ...(typeof s.cue === 'string' && s.cue.trim() ? { cue: s.cue.trim() } : {})
        };
      })
      .slice(0, 2);
    if (cleanShorts.length) out.shorts = cleanShorts;
  }

  // Only allow verified membership video/playlist URL from inputMembership
  const verifiedMemMap = new Map((Array.isArray(inputMembership) ? inputMembership : []).filter((m) => m?.url).map((m) => [m.url, m]));
  if (value.membership_assignment && typeof value.membership_assignment === 'object' && verifiedMemMap.has(value.membership_assignment.url)) {
    const base = verifiedMemMap.get(value.membership_assignment.url);
    out.membership_assignment = {
      ...(base.video_id ? { video_id: base.video_id } : {}),
      title: base.title,
      channel: base.channel || '김관장박사장',
      url: base.url,
      is_membership: true,
      exact_match: Boolean(value.membership_assignment.exact_match ?? base.exact_match ?? false),
      watch_focus: typeof value.membership_assignment.watch_focus === 'string' && value.membership_assignment.watch_focus.trim()
        ? value.membership_assignment.watch_focus.trim()
        : '이번 주 동작의 시작 자세, 상체 고정, 끝나는 포지션 순서를 집중해서 확인하세요.'
    };
  }
  return Object.keys(out).length ? out : null;
}

function normalizeConditioning(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const clean = (item) => typeof item === 'string' ? item.trim() : '';
  const mapItems = (arr) => (Array.isArray(arr) ? arr : [])
    .map((item) => ({
      name: clean(item?.name),
      prescription: clean(item?.prescription),
      purpose: clean(item?.purpose)
    }))
    .filter((item) => item.name && item.prescription);
  const warmup = mapItems(value.warmup).slice(0, 4);
  const strength = mapItems(value.strength).slice(0, 4);
  if (!warmup.length && !strength.length) return null;
  return {
    title: clean(value.title) || '주차별 몸풀기 & 기술 특화 근력 프로그램',
    warmup,
    strength,
    ...(clean(value.recovery_tip) ? { recovery_tip: clean(value.recovery_tip) } : {})
  };
}

function normalizeCoachBrief(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const clean = (v) => (typeof v === 'string' ? v.trim() : '');
  const ww = value.when_and_why && typeof value.when_and_why === 'object' ? {
    situation: clean(value.when_and_why.situation),
    trigger: clean(value.when_and_why.trigger),
    why_choose_over_alternatives: clean(value.when_and_why.why_choose_over_alternatives)
  } : null;
  const fundamentals = Array.isArray(value.fundamentals)
    ? value.fundamentals.filter((f) => f && typeof f === 'object').slice(0, 5).map((f) => ({
        skill: clean(f.skill),
        why_needed: clean(f.why_needed),
        check: clean(f.check),
        build: clean(f.build)
      })).filter((f) => f.skill && f.why_needed)
    : [];
  const lg = value.level_guide && typeof value.level_guide === 'object' ? {
    half_guard_link: clean(value.level_guide.half_guard_link),
    master_now: clean(value.level_guide.master_now),
    postpone: clean(value.level_guide.postpone)
  } : null;
  if (!ww && !fundamentals.length && !lg) return null;
  return {
    ...(ww ? { when_and_why: ww } : {}),
    ...(fundamentals.length ? { fundamentals } : {}),
    ...(lg ? { level_guide: lg } : {})
  };
}

function normalizeActionGuide(value) {
  const clean = (item) => typeof item === 'string' ? item.trim() : '';
  const guide = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const steps = (Array.isArray(guide.steps) ? guide.steps : [])
    .map((item) => {
      const cue = item?.video_cue && typeof item.video_cue === 'object' && clean(item.video_cue.time)
        ? { time: clean(item.video_cue.time), label: clean(item.video_cue.label) }
        : null;
      return { title: clean(item?.title), text: clean(item?.text), ...(cue ? { video_cue: cue } : {}) };
    })
    .filter((item) => item.title && item.text);
  const reactions = (Array.isArray(guide.reactions) ? guide.reactions : [])
    .map((item) => ({ if: clean(item?.if), then: clean(item?.then), why: clean(item?.why) }))
    .filter((item) => item.if && item.then && item.why);
  const important = strings(guide.most_important);
  if (!steps.length || !reactions.length || !important.length) {
    throw new Error('action_guide의 steps, reactions, most_important가 필요합니다.');
  }
  return {
    ...(clean(guide.reference_video_title) ? { reference_video_title: clean(guide.reference_video_title) } : {}),
    ...(clean(guide.start) ? { start: clean(guide.start) } : {}),
    steps,
    reactions,
    most_important: important
  };
}


// 핵심 원리 개념과 주차 공용 개념 클립을 정리합니다. 후보에 없는 ID는 버리고, 메타데이터는 후보에서 채웁니다.
function normalizeConceptSection(result, input, monthId, weekNumber) {
  const summary = result.ai_summary && typeof result.ai_summary === 'object' ? result.ai_summary : {};
  const rawConcepts = Array.isArray(summary.concepts) ? summary.concepts : (Array.isArray(result.concepts) ? result.concepts : []);
  const concepts = rawConcepts.filter((c) => c && typeof c === 'object').slice(0, 3).map((c) => ({
    title: String(c.title || '').trim(),
    explanation: String(c.explanation || '').trim(),
    feel_check: String(c.feel_check || '').trim(),
    misunderstanding: String(c.misunderstanding || '').trim(),
    steps: (Array.isArray(c.steps) ? c.steps : []).map(Number).filter((n) => Number.isInteger(n) && n > 0),
    key_terms: (Array.isArray(c.key_terms) ? c.key_terms : []).map((t) => String(t).trim()).filter(Boolean)
  }));
  const pool = [...(input.concept_clip_candidates || []), ...(input.videos || []), ...(input.principle_videos || [])].filter((v) => v?.video_id);
  const rawClips = Array.isArray(summary.concept_clips) ? summary.concept_clips : (Array.isArray(result.concept_clips) ? result.concept_clips : []);
  const clips = [];
  for (const clip of rawClips) {
    if (!clip || typeof clip !== 'object' || clips.length >= 3) continue;
    const id = String(clip.video_id || '').trim();
    const source = pool.find((v) => v.video_id === id);
    if (!source) continue;
    const start = Number(clip.start);
    const isShort = Boolean(source.is_short || String(source.url || '').includes('/shorts/'));
    clips.push({
      video_id: id,
      title: source.title || source.title_ko || '',
      title_ko: typeof clip.title_ko === 'string' && clip.title_ko.trim() ? clip.title_ko.trim() : (source.title_ko || source.title || ''),
      channel: source.channel || '',
      url: isShort ? 'https://www.youtube.com/shorts/' + id : 'https://www.youtube.com/watch?v=' + id,
      start: Number.isFinite(start) && start >= 0 ? Math.floor(start) : -1,
      is_short: isShort,
      ...(source.is_membership ? { is_membership: true } : {}),
      concepts: (Array.isArray(clip.concepts) ? clip.concepts : [clip.concept]).map(Number).filter((n) => Number.isInteger(n) && n > 0),
      note_ko: String(clip.note_ko || '').trim(),
      key_terms: (Array.isArray(clip.key_terms) ? clip.key_terms : []).map((t) => String(t).trim()).filter(Boolean)
    });
  }
  return { concepts, clips };
}

function monthConceptClipIds(monthId, weekNumber) {
  const used = new Set();
  try {
    const file = path.join(ROOT, 'data', 'months', monthId + '.json');
    if (!fs.existsSync(file)) return used;
    const month = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const w of month.weeks || []) {
      if (Number(w.week_number) === Number(weekNumber)) continue;
      for (const clip of w.ai_summary?.concept_clips || []) if (clip?.video_id) used.add(clip.video_id);
    }
  } catch {}
  return used;
}

function previousTranslatedSource(monthId, weekNumber, url, index) {
  try {
    const month = JSON.parse(readFileSync(resolve(ROOT, 'data', 'months', monthId + '.json'), 'utf8'));
    const week = (month.weeks || []).find((w) => Number(w.week_number) === Number(weekNumber));
    const list = Array.isArray(week?.translated_sources) ? week.translated_sources : [];
    return list.find((item) => item?.original_url === url) || list[index] || null;
  } catch {
    return null;
  }
}

function mergeWeek(result, input, monthId, weekNumber) {
  const aiVideos = Array.isArray(result.videos) ? result.videos : [];
  const aiSources = Array.isArray(result.translated_sources) ? result.translated_sources : [];
  const summary = result.ai_summary || {};
  const program = result.practice_program || {};

  const videos = input.videos.map((video, index) => {
    const generated = aiVideos.find((item) => item?.video_id === video.video_id) || aiVideos[index] || {};
    const isMain = index === 0;
    const refNote = !isMain && typeof generated.reference_note === 'string' && generated.reference_note.trim()
      ? generated.reference_note.trim()
      : undefined;
    return {
      id: video.id || `yt-${monthId}-w${weekNumber}-${index + 1}`,
      role: isMain ? 'main' : 'reference',
      is_primary: isMain,
      ...(refNote ? { reference_note: refNote } : {}),
      video_id: video.video_id,
      title: video.title,
      title_ko: typeof generated.title_ko === 'string' && generated.title_ko.trim()
        ? generated.title_ko.trim()
        : (video.title_ko || video.title),
      channel: video.channel,
      language: video.language || '영어',
      duration: video.duration || '–',
      url: video.url,
      timestamps: preferChapterTimestamps(generated.timestamps || generated.timestamp_labels, video.timestamps),
      reason: typeof generated.reason === 'string' && generated.reason.trim()
        ? generated.reason.trim()
        : '이번 주 주제와 직접 연결되는 핵심 영상입니다.',
      tags: strings(generated.tags).length
        ? strings(generated.tags)
        : (Array.isArray(video.tags) && video.tags.length ? video.tags : (input.tags || []))
    };
  });

  const sources = input.sources.map((source, index) => {
    const generated = aiSources.find((item) => item?.original_url === source.original_url) || aiSources[index] || {};
    let translation = strings(generated.translation_ko);
    const previousSource = previousTranslatedSource(monthId, weekNumber, source.original_url, index);
    if (!translation.length && previousSource) {
      translation = strings(previousSource.translation_ko);
      if (translation.length) console.error(`sources[${index}] 번역이 모델 응답에 없어 기존 공개본 번역을 유지합니다.`);
    }
    if (!translation.length) {
      throw new Error(`sources[${index}]의 translation_ko가 비어 있습니다. 모델 응답을 확인해 주세요.`);
    }
    let comments = Array.isArray(generated.key_comments)
      ? generated.key_comments
        .filter((item) => item && typeof item.text === 'string' && item.text.trim())
        .map((item) => ({
          label: typeof item.label === 'string' ? item.label.trim() : '핵심',
          text: item.text.trim()
        }))
      : [];
    if (!comments.length && previousSource && Array.isArray(previousSource.key_comments)) {
      comments.push(...previousSource.key_comments.filter((item) => item && typeof item.text === 'string' && item.text.trim()).map((item) => ({ label: typeof item.label === 'string' ? item.label.trim() : '핵심', text: item.text.trim() })));
    }
    if (!comments.length) {
      throw new Error(`sources[${index}]의 key_comments가 비어 있습니다. 모델 응답을 확인해 주세요.`);
    }
    return {
      id: source.id || `src-${monthId}-w${weekNumber}-${index + 1}`,
      source: source.source,
      source_type: source.source_type || (String(source.source).toLowerCase().includes('reddit') ? 'reddit' : 'blog'),
      author: source.author || '작성자 미상',
      title: source.title,
      title_ko: typeof generated.title_ko === 'string' && generated.title_ko.trim()
        ? generated.title_ko.trim()
        : source.title,
      original_url: source.original_url,
      language: source.language || '영어',
      published: source.published || '',
      original_excerpt: typeof generated.original_excerpt === 'string' ? generated.original_excerpt.trim() : '',
      translation_ko: translation,
      key_comments: comments,
      tags: strings(generated.tags).length
        ? strings(generated.tags)
        : (Array.isArray(source.tags) && source.tags.length ? source.tags : (input.tags || []))
    };
  });

  const aiPrinciples = Array.isArray(result.principle_videos) ? result.principle_videos : (Array.isArray(result.ai_summary?.principle_videos) ? result.ai_summary.principle_videos : []);
  const corePrinciples = strings(summary.core_principles);
  const principlePool = [...(input.videos || []), ...(input.principle_videos || [])].filter((video) => video?.video_id);
  const principleVideos = (input.principle_videos || []).map((video, index) => {
    const generated = aiPrinciples.find((item) => Number(item?.principle_index) === index + 1) || aiPrinciples[index] || {};
    const chosenId = typeof generated.video_id === 'string' ? generated.video_id.trim() : '';
    const chosen = chosenId && principlePool.find((item) => item.video_id === chosenId);
    const sourceVideo = chosen || video;
    const generatedStart = Number(generated.start);
    const start = Number.isFinite(generatedStart) && generatedStart >= 0
      ? Math.floor(generatedStart)
      : (Number(sourceVideo.start) || 0);
    const shows = typeof generated.shows_ko === 'string' ? generated.shows_ko.trim() : '';
    return {
      id: video.id || `principle-${monthId}-w${weekNumber}-${index + 1}`,
      video_id: sourceVideo.video_id,
      title: sourceVideo.title || sourceVideo.title_ko,
      title_ko: typeof generated.title_ko === 'string' && generated.title_ko.trim()
        ? generated.title_ko.trim()
        : (sourceVideo.title_ko || sourceVideo.title),
      channel: sourceVideo.channel,
      url: sourceVideo.url || ('https://www.youtube.com/watch?v=' + sourceVideo.video_id),
      start,
      ...(shows ? { shows_ko: shows } : {}),
      ...(sourceVideo.is_membership ? { is_membership: true } : {}),
      ...(video.is_membership ? { is_membership: true } : {}),
      tags: strings(generated.tags).length
        ? strings(generated.tags)
        : (Array.isArray(video.tags) && video.tags.length ? video.tags : (input.tags || []))
    };
  });
  const commonMistakes = strings(summary.common_mistakes);
  const transitions = Array.isArray(summary.transition_links)
    ? summary.transition_links
      .filter((item) => item && item.from && item.to && item.note)
      .map((item) => ({ from: String(item.from), to: String(item.to), note: String(item.note) }))
    : [];
  if (!corePrinciples.length || !commonMistakes.length || !transitions.length) {
    throw new Error('ai_summary의 core_principles, common_mistakes, transition_links가 필요합니다.');
  }
  if (corePrinciples.length !== 4 || principleVideos.length !== corePrinciples.length) {
    throw new Error('core_principles는 정확히 4개, principle_videos도 같은 순서로 4개여야 합니다.');
  }

  const isolatedDrills = Array.isArray(program.isolated_drills)
    ? program.isolated_drills.filter((d) => d && typeof d === 'object' && d.title).slice(0, 4).map((d) => ({
        title: String(d.title || '').trim(),
        setup: String(d.setup || '').trim(),
        reps: String(d.reps || '').trim(),
        resistance: String(d.resistance || '').trim(),
        feel_cue: String(d.feel_cue || '').trim(),
        ...(d.source_video && typeof d.source_video === 'object' && d.source_video.video_id ? {
          source_video: {
            video_id: String(d.source_video.video_id).trim(),
            title_ko: String(d.source_video.title_ko || d.source_video.title || '').trim(),
            start: Math.max(0, Math.floor(Number(d.source_video.start) || 0)),
            note: String(d.source_video.note || '').trim()
          }
        } : {})
      }))
    : [];
  const situationalSparring = program.situational_sparring && typeof program.situational_sparring === 'object' ? {
    start_position: String(program.situational_sparring.start_position || '').trim(),
    goal: String(program.situational_sparring.goal || '').trim(),
    top_win: String(program.situational_sparring.top_win || '').trim(),
    bottom_win: String(program.situational_sparring.bottom_win || '').trim(),
    rounds: String(program.situational_sparring.rounds || '').trim()
  } : null;
  const troubleshooting = Array.isArray(program.troubleshooting)
    ? program.troubleshooting.filter((t) => t && typeof t === 'object' && t.issue).slice(0, 4).map((t) => ({
        issue: String(t.issue || '').trim(),
        instructor_warning: String(t.instructor_warning || '').trim(),
        top_player_habit: String(t.top_player_habit || '').trim(),
        counter_and_fix: String(t.counter_and_fix || '').trim()
      }))
    : [];
  const progression = typeof program.progression === 'string' ? program.progression.trim() : '';
  const selfCheck = typeof program.self_check === 'string' ? program.self_check.trim() : '';
  const rawDrills = Array.isArray(program.drills)
    ? program.drills
      .filter((item) => item && item.title && item.detail)
      .map((item, index) => ({
        id: item.id || `w${weekNumber}-drill-${index + 1}`,
        title: String(item.title),
        detail: String(item.detail)
      }))
    : [];
  const drills = rawDrills.length
    ? rawDrills
    : isolatedDrills.map((d, index) => ({
        id: `w${weekNumber}-drill-${index + 1}`,
        title: d.title + (d.reps ? ' · ' + d.reps : ''),
        detail: [d.setup, d.resistance ? '저항: ' + d.resistance : '', d.feel_cue ? '느낌: ' + d.feel_cue : ''].filter(Boolean).join(' ')
      }));
  const sparringMission = (typeof program.sparring_mission === 'string' && program.sparring_mission.trim())
    ? program.sparring_mission.trim()
    : (situationalSparring?.goal || '');
  if (drills.length < 2) {
    throw new Error('practice_program.isolated_drills 또는 drills는 최소 2개가 필요합니다.');
  }
  if (!sparringMission) {
    throw new Error('practice_program.sparring_mission 또는 situational_sparring.goal이 필요합니다.');
  }

  const tags = strings(result.tags).length ? strings(result.tags) : (input.tags || []);
  const keyGrips = strings(summary.key_grips).slice(0, 4);
  const nogiAdaptation = normalizeNogiAdaptation(summary.nogi_adaptation || result.nogi_adaptation);
  if (nogiAdaptation?.video && input.nogi_video?.video_id && nogiAdaptation.video.video_id === input.nogi_video.video_id) {
    nogiAdaptation.video.title = input.nogi_video.title || nogiAdaptation.video.title;
    nogiAdaptation.video.channel = input.nogi_video.channel || nogiAdaptation.video.channel;
    nogiAdaptation.video.url = input.nogi_video.url || nogiAdaptation.video.url;
    if (!nogiAdaptation.video.title_ko) nogiAdaptation.video.title_ko = input.nogi_video.title;
  } else if (nogiAdaptation && !nogiAdaptation.no_video_available && !nogiAdaptation.video && input.nogi_video?.video_id) {
    nogiAdaptation.video = {
      video_id: input.nogi_video.video_id,
      title: input.nogi_video.title || '',
      title_ko: input.nogi_video.title || '',
      channel: input.nogi_video.channel || '',
      url: input.nogi_video.url || ('https://www.youtube.com/watch?v=' + input.nogi_video.video_id),
      start: 0,
      is_short: Boolean(input.nogi_video.is_short)
    };
  }
  const matBriefing = normalizeBriefing(result.mat_briefing, input.briefing_shorts, input.membership_candidates);
  const actionGuide = normalizeActionGuide(result.action_guide);
  const coachBrief = normalizeCoachBrief(result.coach_brief);
  const conditioningProgram = normalizeConditioning(result.conditioning_program);
  const stageMeta = stageForWeek(weekNumber);
  const subtopic = typeof result.subtopic === 'string' && result.subtopic.trim()
    ? result.subtopic.trim()
    : input.subtopic;

  return {
    week_number: weekNumber,
    curriculum_stage: stageMeta.stage,
    label: input.label || stageMeta.label,
    date_range: input.date_range || '',
    subtopic,
    status: 'published',
    tags,
    ...(coachBrief ? { coach_brief: coachBrief } : {}),
    action_guide: actionGuide,
    ai_summary: {
      core_principles: corePrinciples,
      ...(keyGrips.length ? { key_grips: keyGrips } : {}),
      principle_videos: principleVideos,
      ...(() => {
        const section = normalizeConceptSection(result, input, monthId, weekNumber);
        return section.concepts.length || section.clips.length ? { concepts: section.concepts, concept_clips: section.clips } : {};
      })(),
      common_mistakes: commonMistakes,
      transition_links: transitions
    },
    ...(nogiAdaptation ? { nogi_adaptation: nogiAdaptation } : {}),
    ...(matBriefing ? { mat_briefing: matBriefing } : {}),
    ...(conditioningProgram ? { conditioning_program: conditioningProgram } : {}),
    practice_program: {
      id: program.id || `${monthId}-w${weekNumber}-program`,
      title: program.title || `${weekNumber}주차 연습 루틴`,
      duration_min: Number(program.duration_min) || 20,
      drills,
      sparring_mission: sparringMission,
      ...(isolatedDrills.length ? { isolated_drills: isolatedDrills } : {}),
      ...(situationalSparring ? { situational_sparring: situationalSparring } : {}),
      ...(troubleshooting.length ? { troubleshooting } : {}),
      ...(progression ? { progression } : {}),
      ...(selfCheck ? { self_check: selfCheck } : {})
    },
    videos,
    translated_sources: sources
  };
}

// 심사·수정은 글만 고칩니다. 원리와 코드가 고른 원리 영상의 개수·짝·순서는 유지합니다.
function mergeRevision(source, draft, input, monthId, weekNumber) {
  const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
  const original = draft.ai_summary;
  const revisedSource = { ...source };
  const summary = isObject(source.ai_summary)
    ? { ...source.ai_summary }
    : structuredClone(original);

  const candidate = summary.core_principles !== undefined
    ? summary.core_principles
    : source.core_principles;
  const validCore = Array.isArray(candidate) && candidate.length === 4
    && candidate.every((item) => typeof item === 'string' && item.trim());

  const nested = Array.isArray(summary.principle_videos) ? summary.principle_videos : [];
  const top = Array.isArray(source.principle_videos) ? source.principle_videos : [];
  const findGenerated = (list, video, index) => {
    const identified = list.find((item) => isObject(item) && item.video_id === video.video_id);
    if (identified) return identified;
    return list.find((item) => isObject(item) && !item.video_id && Number(item.principle_index) === index + 1)
      || (isObject(list[index]) && !list[index].video_id && list[index].principle_index == null ? list[index] : null);
  };

  const revisionPool = [...(input.videos || []), ...(input.principle_videos || []), ...(original.principle_videos || [])].filter((video) => video?.video_id);
  const videos = original.principle_videos.map((video, index) => {
    const kept = structuredClone(video);
    if (validCore) {
      const byIndex = (list) => list.find((item) => isObject(item) && Number(item.principle_index) === index + 1) || (isObject(list[index]) ? list[index] : null);
      const generated = byIndex(nested) || byIndex(top) || findGenerated(nested, video, index) || findGenerated(top, video, index);
      if (generated) {
        const chosenId = typeof generated.video_id === 'string' ? generated.video_id.trim() : '';
        const chosen = chosenId && revisionPool.find((item) => item.video_id === chosenId);
        if (chosen && chosen.video_id !== kept.video_id) {
          kept.video_id = chosen.video_id;
          kept.title = chosen.title || chosen.title_ko || kept.title;
          kept.title_ko = chosen.title_ko || chosen.title || kept.title_ko;
          kept.channel = chosen.channel || kept.channel;
          kept.url = chosen.url || ('https://www.youtube.com/watch?v=' + chosen.video_id);
          if (chosen.is_membership) kept.is_membership = true; else delete kept.is_membership;
        }
        if (typeof generated.shows_ko === 'string' && generated.shows_ko.trim()) kept.shows_ko = generated.shows_ko.trim();
        if (typeof generated.title_ko === 'string' && generated.title_ko.trim()) kept.title_ko = generated.title_ko.trim();
        const start = generated.start;
        if (((typeof start === 'number') || (typeof start === 'string' && start.trim()))
            && Number.isFinite(Number(start)) && Number(start) >= 0) {
          kept.start = Math.floor(Number(start));
        }
        if (strings(generated.tags).length) kept.tags = strings(generated.tags);
      }
    }
    return kept;
  });

  if (validCore) {
    summary.core_principles = candidate.map((item) => item.trim());
  } else {
    summary.core_principles = structuredClone(original.core_principles);
    console.error(weekNumber + '주차 수정본의 핵심 원리 개수 또는 형식이 올바르지 않아 초안의 핵심 원리와 원리 영상 4쌍을 복원합니다.');
  }
  summary.principle_videos = videos;
  revisedSource.ai_summary = summary;
  revisedSource.principle_videos = videos.map((video, index) => ({ ...video, principle_index: index + 1 }));

  // 수정본이 브리핑을 빠뜨리거나 일부만 보내면 초안의 브리핑을 보존합니다.
  if (draft.mat_briefing) {
    const patch = isObject(source.mat_briefing) ? source.mat_briefing : {};
    revisedSource.mat_briefing = { ...draft.mat_briefing, ...patch };
    if (patch.body_cue && patch.avoid_mistake) {
      for (const key of ['flow_steps', 'entry_gi', 'entry_nogi', 'key_detail', 'entry_note']) {
        if (!(key in patch)) delete revisedSource.mat_briefing[key];
      }
    }
  }
  const revised = mergeWeek(revisedSource, { ...input, principle_videos: videos }, monthId, weekNumber);
  revised.ai_summary.principle_videos = videos;
  const revisedConcepts = Array.isArray(summary.concepts) ? summary.concepts : null;
  const revisedClips = Array.isArray(summary.concept_clips) ? summary.concept_clips : null;
  if (revisedConcepts || revisedClips) {
    const section = normalizeConceptSection({ ai_summary: { concepts: revisedConcepts || draft.ai_summary.concepts || [], concept_clips: revisedClips || draft.ai_summary.concept_clips || [] } }, { ...input, concept_clip_candidates: [...(input.concept_clip_candidates || []), ...(draft.ai_summary.concept_clips || [])] }, monthId, weekNumber);
    if (section.concepts.length) revised.ai_summary.concepts = section.concepts;
    if (section.clips.length) revised.ai_summary.concept_clips = section.clips;
  } else {
    if (Array.isArray(draft.ai_summary.concepts)) revised.ai_summary.concepts = structuredClone(draft.ai_summary.concepts);
    if (Array.isArray(draft.ai_summary.concept_clips)) revised.ai_summary.concept_clips = structuredClone(draft.ai_summary.concept_clips);
  }
  return revised;
}

function benchmarkWeek(weekNumber) {
  try {
    const dec = JSON.parse(readFileSync(resolve(ROOT, 'data/months/2026-12.json'), 'utf8'));
    const week = (dec.weeks || []).find((item) => Number(item.week_number) === Number(weekNumber));
    if (!week) return null;
    return {
      subtopic: week.subtopic,
      label: week.label,
      mat_briefing: week.mat_briefing,
      action_guide: week.action_guide,
      conditioning_program: week.conditioning_program,
      videos: (week.videos || []).map((video) => ({ role: video.role, title: video.title, timestamps: video.timestamps }))
    };
  } catch {
    return null;
  }
}

function mechanicalIssues(week, input = {}) {
  const issues = [];
  const steps = week.action_guide?.steps || [];
  steps.forEach((step, index) => {
    const text = String(step.text || '');
    if (!/상대가/.test(text) || !/→/.test(text)) issues.push((index + 1) + '단계 text에 "상대가 …하면 → …" 반응이 없습니다.');
    if (!/흔한 실수/.test(text) || !/고치기/.test(text)) issues.push((index + 1) + '단계 text에 "흔한 실수"와 "고치기"가 없습니다.');
  });
  const blob = JSON.stringify({
    briefing: week.mat_briefing,
    guide: week.action_guide,
    conditioning: week.conditioning_program
  });
  if (/(한다|된다|이다)[.。"]/.test(blob) || /해봐요/.test(blob)) issues.push('평서형 또는 어린 말투가 남아 있습니다. ~합니다/~하세요로 고치세요.');
  const main = week.videos?.[0];
  const inputHasChapters = false;
  if (main && isOnlyStart(main.timestamps) && inputHasChapters) issues.push('메인 영상 timestamps가 0:00뿐입니다.');
  const cond = JSON.stringify(week.conditioning_program || {});
  const topic = String(week.subtopic || '') + cond + String(week.action_guide?.reference_video_title || '');
  if (/레그\s*드래그|leg\s*drag/i.test(topic)) {
    if (!/고관절|힙/.test(cond)) issues.push('컨디셔닝에 레그 드래그용 고관절 가동성이 없습니다.');
    if (!/스프로울|당김|끌어/.test(cond)) issues.push('컨디셔닝에 스프로울·다리 당김 동작이 없습니다.');
    if (!/목|자세/.test(cond)) issues.push('컨디셔닝에 목·자세 유지 운동이 없습니다.');
  }
  const guideText = [week.action_guide?.start, ...(week.action_guide?.steps || []).map((st) => st.title + ' ' + st.text)].join(' ');
  const left = (guideText.match(/왼쪽으로|왼쪽 방향/g) || []).length;
  const right = (guideText.match(/오른쪽으로|오른쪽 방향/g) || []).length;
  if (left && right) issues.push('동작 방향이 왼쪽(' + left + '회)과 오른쪽(' + right + '회)으로 섞여 있습니다. 다리를 끈 쪽 하나로 맞추세요.');
  const lastStep = String((week.action_guide?.steps || []).at(-1)?.text || '') + ' ' + String((week.action_guide?.steps || []).at(-1)?.title || '');
  if ((week.action_guide?.steps || []).length && !/사이드/.test(lastStep)) issues.push('마지막 단계가 사이드 컨트롤 마무리인지 확인하세요.');
  if (/무릎 안쪽[^.]{0,30}(상체|몸)[^.]{0,12}(접|꺾)/.test(JSON.stringify(week))) issues.push('무릎 안쪽을 밀어 상체를 접는다는 설명이 있습니다. 무릎 안쪽 밀기는 다리가 서는 것을 막는 동작입니다.');
  issues.push(...validateCoachStyle(week).issues);
  issues.push(...validateBriefing(week).issues);
  issues.push(...validateMentalImage(week, ROOT).issues);
  issues.push(...validateNogiAdaptation(week, ROOT).issues);
  issues.push(...validatePracticeProgram(week).issues);
  issues.push(...validateExpertCoachDepth(week).issues);
  issues.push(...validateCoachBrief(week).issues);
  if (!week.nogi_adaptation?.grip_swaps?.length) issues.push('nogi_adaptation.grip_swaps가 없습니다.');
  const titles = [...(week.videos || []), ...(week.ai_summary?.principle_videos || []), ...(week.translated_sources || [])];
  const english = titles.filter((t) => !hasHangul(t.title_ko));
  if (english.length) issues.push('title_ko가 한국어가 아닌 항목 ' + english.length + '개: ' + english.map((t) => t.title).join(' / '));
  return issues;
}

async function critiqueUntilBetter(draft, ctx) {
  const benchmark = benchmarkWeek(ctx.weekNumber);
  let current = draft;
  const maxRounds = 3;
  for (let round = 1; round <= maxRounds; round += 1) {
    const issues = mechanicalIssues(current);
    if (isOnlyStart(current.videos?.[0]?.timestamps) && (ctx.mainEvidence.chapters || []).length >= 2) {
      issues.push('메인 영상 timestamps가 0:00뿐입니다. 실제 챕터 시간을 쓰세요.');
    }
    const prompt = `${ctx.monthId} ${ctx.weekNumber}주차 초안을 2026-12 같은 주차 수작업 기준과 비교해 채점하고, 12월보다 확실히 나을 때까지 고친 전체 주차를 돌려주세요.

반드시 JSON 객체만 출력합니다.
형식:
{
  "scores": {
    "draft_total": 0,
    "december_total": 0,
    "alignment": 0,
    "timestamps": 0,
    "reactions": 0,
    "mistakes": 0,
    "stage_fit": 0,
    "tone": 0,
    "conditioning": 0,
    "shorts": 0
  },
  "beats_december": false,
  "remaining_gaps": ["아직 12월보다 못한 점"],
  "week": { 생성 스키마와 같은 전체 주차 객체 }
}

채점 기준:
- 메인 영상 장면 순서와 브리핑·단계의 일치. 시작 자세, 그립, 순서가 메인 영상과 같아야 합니다.
- 메인 영상 챕터에 묶인 정확한 timestamps. 0:00만 있으면 낮게 줍니다.
- 각 단계 text 안의 "상대가 …하면 → …하세요."
- 각 단계 text 안의 "흔한 실수: … 고치기: …"
- 이번 주 단계(${stageForWeek(ctx.weekNumber).stage}: ${stageForWeek(ctx.weekNumber).focus})에 맞는 내용.
- 좌우·위아래 일관성, 역학 정확성.
- 중학생 코칭 수준의 ~합니다/~하세요.
- 실제 Shorts만, 브리핑과 맞는 것만. 없으면 빈 배열.
- 레그 드래그 동작에 맞춘 컨디셔닝: 고관절 가동성, 스프로울/다리 당김, 목·자세.
- 12월 기준보다 브리핑 깊이, 신체 위치, 가장 중요한 점이 더 구체적이어야 beats_december를 true로 합니다. 비슷하면 false입니다.

고칠 때 지킬 것:
- video_id, URL, 원문 URL은 초안에 있는 값만 사용합니다.
- shorts는 입력 briefing_shorts에 있는 실제 Shorts만 남깁니다.
- 멤버십 영상은 초안의 검증된 영상을 유지합니다. 학습자 멤버십 등급은 주짓수정직원입니다.
- week 객체는 생성 스키마와 같은 키를 모두 포함합니다. translated_sources 번역을 비우지 마세요.
- 단계 text에 반응과 실수 교정을 넣으세요. 화면에는 title과 text만 보입니다.

기계 점검에서 나온 문제:
${issues.length ? issues.map((item) => '- ' + item).join('\n') : '- 기계 점검 문제 없음'}

메인 영상 근거:
${JSON.stringify({
  video_id: ctx.input.videos?.[0]?.video_id,
  title: ctx.mainEvidence.title || ctx.input.videos?.[0]?.title,
  description: ctx.mainEvidence.description || ctx.input.videos?.[0]?.description_snippet || '',
  chapters: ctx.mainEvidence.chapters,
  transcript: ctx.mainEvidence.transcript ? ctx.mainEvidence.transcript.slice(0, 6000) : '(자막 없음)'
}, null, 2)}

12월 같은 주차 기준:
${JSON.stringify(benchmark, null, 2)}

현재 초안:
${JSON.stringify(current, null, 2)}

입력 쇼츠 후보:
${JSON.stringify(ctx.input.briefing_shorts || [], null, 2)}
`;
    try {
      const generated = await chat([
        { role: 'system', content: '당신은 주짓수 학습 노트의 엄격한 편집자입니다. 초안을 12월 수작업 기준보다 높게 고칩니다. JSON만 출력합니다. 내용을 새로 쓸 때는 메인 영상 근거 안에서만 합니다.' },
        { role: 'user', content: prompt }
      ]);
      const parsed = extractJSON(generated.content);
      const revisedSource = parsed.week && typeof parsed.week === 'object' ? parsed.week : parsed;
      const revised = mergeRevision(revisedSource, current, ctx.input, ctx.monthId, ctx.weekNumber);
      validateMerged(revised);
      const after = mechanicalIssues(revised);
      if (isOnlyStart(revised.videos?.[0]?.timestamps) && (ctx.mainEvidence.chapters || []).length >= 2) {
        after.push('메인 timestamps 0:00');
      }
      const beats = parsed.beats_december === true && after.length === 0;
      console.error(ctx.weekNumber + '주차 비평 ' + round + '회: beats_december=' + Boolean(parsed.beats_december) + ' · 초안 ' + (parsed.scores?.draft_total ?? '?') + ' / 12월 ' + (parsed.scores?.december_total ?? '?') + ' · 남은 기계 문제 ' + after.length);
      if (Array.isArray(parsed.remaining_gaps) && parsed.remaining_gaps.length) {
        console.error('남은 차이: ' + parsed.remaining_gaps.slice(0, 6).join(' | '));
      }
      current = revised;
      if (beats) {
        console.error(ctx.weekNumber + '주차 비평 통과: 12월보다 낫다고 판정');
        return current;
      }
    } catch (error) {
      console.error(ctx.weekNumber + '주차 비평 ' + round + '회 실패, 이전 초안을 유지합니다: ' + error.message);
    }
  }
  const leftover = mechanicalIssues(current);
  if (leftover.length) console.error(ctx.weekNumber + '주차 비평 종료 후 남은 기계 문제: ' + leftover.join(' | '));
  else console.error(ctx.weekNumber + '주차 비평 종료: 기계 점검은 통과했지만 모델이 12월 초과를 확정하지 않았습니다.');
  return current;
}



/** 코드가 이번 주 쇼츠 1개를 고릅니다: 검증된 실제 쇼츠 중 이전 주차에 쓰지 않은 첫 후보. */
function pickBriefingShort(input, month) {
  const used = new Set();
  for (const w of month.weeks || []) {
    if (Number(w.week_number) === Number(input.week_number)) continue;
    for (const sh of w.mat_briefing?.shorts || []) if (sh?.video_id) used.add(sh.video_id);
  }
  const candidates = (Array.isArray(input.briefing_shorts) ? input.briefing_shorts : []).filter((s) => s?.video_id && s.is_real_short !== false);
  return candidates.find((s) => !used.has(s.video_id)) || null;
}

/** 코드가 멤버십 과제를 고릅니다: selected_for_week 중 이전 주차에 쓰지 않은 영상, 없으면 첫 후보. */
function pickMembership(input, month) {
  const list = (Array.isArray(input.membership_candidates) ? input.membership_candidates : []).filter((m) => m?.url);
  if (!list.length) return null;
  const used = new Set();
  for (const w of month.weeks || []) {
    if (Number(w.week_number) === Number(input.week_number)) continue;
    const id = w.mat_briefing?.membership_assignment?.video_id;
    if (id) used.add(id);
  }
  const earlier = earlierMembershipUses(String(month.month_id || input.month_id || '9999-99'));
  // R24: 월 핵심 멤버십 영상은 주차별 과제·영상으로 다시 쓰지 않습니다.
  const coreId = month.technique?.membership_core_video?.video_id;
  if (coreId) used.add(coreId);
  const fresh = list.filter((m) => !(m.video_id && earlier.has(m.video_id)) && m.video_id !== coreId);
  if (fresh.length < list.length) console.error('이전 달에 쓴 멤버십 영상 ' + (list.length - fresh.length) + '개를 이번 주 과제에서 제외합니다.');
  if (!fresh.length) return null;
  const preferred = fresh.filter((m) => m.selected_for_week);
  const pool = preferred.length ? preferred : fresh;
  return pool.find((m) => !used.has(m.video_id)) || pool[0];
}

function assignBriefingShort(week, pick) {
  week.mat_briefing = week.mat_briefing || {};
  if (!pick) { delete week.mat_briefing.shorts; return week; }
  const cue = typeof week.mat_briefing.shorts_cue === 'string' ? week.mat_briefing.shorts_cue.trim() : '';
  delete week.mat_briefing.shorts_cue;
  week.mat_briefing.shorts = [{
    video_id: pick.video_id,
    title: pick.title,
    title_ko: hasHangul(pick.title_ko) ? pick.title_ko : (hasHangul(pick.title) ? pick.title : (pick.title_ko || pick.title)),
    channel: pick.channel,
    url: pick.url || ('https://www.youtube.com/shorts/' + pick.video_id),
    duration: pick.duration || '',
    is_membership: false,
    ...(cue ? { cue } : {})
  }];
  return week;
}

function assignMembership(week, pick) {
  if (!pick) return week;
  week.mat_briefing = week.mat_briefing || {};
  const focus = week.mat_briefing.membership_watch_focus || week.mat_briefing.membership_assignment?.watch_focus;
  delete week.mat_briefing.membership_watch_focus;
  week.mat_briefing.membership_assignment = {
    ...(pick.video_id ? { video_id: pick.video_id } : {}),
    title: pick.title,
    channel: pick.channel || '김관장박사장',
    url: pick.url,
    is_membership: true,
    exact_match: Boolean(pick.exact_match ?? false),
    watch_focus: typeof focus === 'string' && focus.trim() ? focus.trim() : '이번 주 동작의 시작 자세, 고정, 끝나는 포지션 순서를 집중해서 확인하세요.'
  };
  return week;
}

function hasHangul(value) {
  return /[가-힣]/.test(String(value || ''));
}

function ensureBriefingShort(week, input) {
  const candidates = Array.isArray(input.briefing_shorts) ? input.briefing_shorts.filter((item) => item?.video_id && item.is_real_short !== false) : [];
  if (!candidates.length) return week;
  const current = Array.isArray(week.mat_briefing?.shorts) ? week.mat_briefing.shorts : [];
  if (current.length) return week;
  const pick = candidates[0];
  week.mat_briefing = week.mat_briefing || {};
  week.mat_briefing.shorts = [{
    video_id: pick.video_id,
    title: pick.title,
    title_ko: hasHangul(pick.title) ? pick.title : (pick.title_ko || pick.title),
    channel: pick.channel,
    url: pick.url || ('https://www.youtube.com/shorts/' + pick.video_id),
    duration: pick.duration || '',
    is_membership: false
  }];
  console.error('브리핑 쇼츠가 비어 있어 검증된 실제 쇼츠를 연결했습니다: ' + pick.video_id + ' ' + pick.title);
  return week;
}

async function translateDisplayedTitles(week) {
  const targets = [];
  for (const video of week.videos || []) {
    if (!hasHangul(video.title_ko)) targets.push({ kind: 'video', id: video.video_id, title: video.title });
  }
  for (const video of week.ai_summary?.principle_videos || []) {
    if (!hasHangul(video.title_ko)) targets.push({ kind: 'principle', id: video.video_id, title: video.title });
  }
  for (const short of week.mat_briefing?.shorts || []) {
    if (!hasHangul(short.title_ko)) targets.push({ kind: 'short', id: short.video_id, title: short.title });
  }
  if (!targets.length) return week;
  try {
    const generated = await chat([
      { role: 'system', content: '주짓수 영상 제목을 자연스러운 한국어로 번역합니다. JSON만 출력합니다.' },
      { role: 'user', content: '다음 제목을 한국어 title_ko로 번역하세요. 영어 원제를 그대로 두지 마세요.\n' + JSON.stringify(targets) + '\n형식: {"titles":[{"id":"video_id","title_ko":"한국어 제목"}]}' }
    ]);
    const parsed = extractJSON(generated.content);
    const map = new Map((parsed.titles || []).filter((item) => item?.id && hasHangul(item.title_ko)).map((item) => [item.id, String(item.title_ko).trim()]));
    for (const video of week.videos || []) if (map.has(video.video_id)) video.title_ko = map.get(video.video_id);
    for (const video of week.ai_summary?.principle_videos || []) if (map.has(video.video_id)) video.title_ko = map.get(video.video_id);
    for (const short of week.mat_briefing?.shorts || []) if (map.has(short.video_id)) short.title_ko = map.get(short.video_id);
    const left = [];
    for (const video of [...(week.videos || []), ...(week.ai_summary?.principle_videos || []), ...(week.mat_briefing?.shorts || [])]) {
      if (!hasHangul(video.title_ko)) left.push(video.title);
    }
    if (left.length) console.error('한국어 제목이 아직 없는 영상: ' + left.join(' | '));
    else console.error('표시 영상 제목을 한국어로 맞췄습니다.');
  } catch (error) {
    console.error('제목 번역 경고: ' + error.message);
  }
  return week;
}

function numericScore(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}


function compactWeek(week) {
  return {
    week_number: week.week_number,
    label: week.label,
    subtopic: week.subtopic,
    mat_briefing: week.mat_briefing,
    action_guide: week.action_guide,
    conditioning_program: week.conditioning_program,
    videos: (week.videos || []).map((video) => ({
      role: video.role,
      video_id: video.video_id,
      title: video.title,
      title_ko: video.title_ko,
      duration: video.duration,
      timestamps: video.timestamps,
      reference_note: video.reference_note
    })),
    principle_videos: (week.ai_summary?.principle_videos || []).map((video) => ({
      video_id: video.video_id,
      title: video.title,
      title_ko: video.title_ko
    }))
  };
}

async function judgeWeek(week, ctx) {
  const benchmark = benchmarkWeek(ctx.weekNumber);
  const prompt = `${ctx.monthId} ${ctx.weekNumber}주차 학습 노트와 2026-12 같은 주차를 독립적으로 채점하세요. 초안을 고치지 말고 점수와 오류만 적으세요.

루브릭 각 항목 0~10, 합계 0~100으로 january_score와 december_score를 매기세요.
항목: 메인 영상 장면 일치, 챕터 타임스탬프 정확성, 단계별 상대 반응, 단계별 실수 교정, 주차 단계 적합성, 좌우·회전 방향 일관성, 역학 정확성, 존댓말, 컨디셔닝의 기술 특화성, 쇼츠와 한국어 제목.

errors에는 지금 심사하는 1월 초안의 오류만 적으세요. 12월 기준 자료의 단점은 errors에 넣지 마세요.
반드시 적을 오류:
- 좌우 또는 회전 방향이 한 주 안에서 모순되는 문장
- 역학이 틀린 주장. 예: 무릎 안쪽을 밀면 상체가 접힌다.
- 메인 영상과 다른 시작 자세·그립·순서
- 참고 영상이 다른 기술이나 콤비네이션인 경우
- 영어 제목이 그대로 표시되는 경우
- 챕터가 없는데 추정 시간을 정확한 시간처럼 쓴 경우

JSON만 출력:
{"january_score":0,"december_score":0,"errors":["구체적 오류"]}

메인 영상 근거:
${JSON.stringify({
  video_id: ctx.input.videos?.[0]?.video_id,
  title: ctx.mainEvidence.title || ctx.input.videos?.[0]?.title,
  duration: ctx.input.videos?.[0]?.duration,
  description: ctx.mainEvidence.description || '',
  chapters: ctx.mainEvidence.chapters || [],
  transcript: ctx.mainEvidence.transcript ? ctx.mainEvidence.transcript.slice(0, 4000) : '(자막 없음)'
}, null, 2)}

12월 기준:
${JSON.stringify(benchmark, null, 2)}

1월 초안:
${JSON.stringify(compactWeek(week), null, 2)}`;
  const generated = await chat([
    { role: 'system', content: '당신은 독립 심사위원입니다. 작성자가 아닙니다. 후하게 주지 말고, 오류가 있으면 errors에 구체적으로 적습니다. JSON만 출력합니다.' },
    { role: 'user', content: prompt }
  ]);
  const parsed = extractJSON(generated.content);
  const january = numericScore(parsed.january_score);
  const december = numericScore(parsed.december_score);
  const errors = Array.isArray(parsed.errors)
    ? parsed.errors.map((item) => String(item)).filter(Boolean).filter((item) => !/12월|2026-12|december/i.test(item))
    : [];
  return { january, december, errors };
}

async function reviseFromJudge(week, ctx, verdict) {
  const prompt = `아래 심사 오류를 모두 고친 전체 주차를 JSON으로 돌려주세요. video_id와 URL은 초안 값만 사용하세요.
 shorts는 입력 후보의 실제 Shorts만 사용하고, 후보가 있으면 브리핑과 맞는 쇼츠를 1개 넣으세요.
 표시 제목 title_ko는 한국어로 쓰세요.
 챕터가 없는 영상의 추정 시간 라벨에는 '대략'을 붙이세요.
 좌우 기준은 action_guide.start에 고정하고 모든 단계에서 같게 쓰세요.
 각 단계 text에 "상대가 …하면 → …하세요."와 "흔한 실수: … 고치기: …"를 유지하세요.
 멤버십 등급은 주짓수정직원입니다.

심사 결과: ${JSON.stringify(verdict, null, 2)}

메인 영상 근거:
${JSON.stringify({
  title: ctx.mainEvidence.title || ctx.input.videos?.[0]?.title,
  description: ctx.mainEvidence.description || '',
  chapters: ctx.mainEvidence.chapters || []
}, null, 2)}

쇼츠 후보:
${JSON.stringify(ctx.input.briefing_shorts || [], null, 2)}

현재 초안:
${JSON.stringify(compactWeek(week), null, 2)}

출력은 생성 스키마와 같은 전체 주차 객체이거나 {"week": 전체 주차 객체} 입니다.`;
  const generated = await chat([
    { role: 'system', content: '당신은 심사 오류를 고치는 편집자입니다. JSON만 출력합니다.' },
    { role: 'user', content: prompt }
  ]);
  const parsed = extractJSON(generated.content);
  const source = parsed.week && typeof parsed.week === 'object' ? parsed.week : parsed;
  if (!Array.isArray(source.translated_sources) || !source.translated_sources.length) {
    source.translated_sources = week.translated_sources;
  }
  if (!source.ai_summary) source.ai_summary = week.ai_summary;
  if (!source.practice_program) source.practice_program = week.practice_program;
  const revised = mergeRevision(source, week, ctx.input, ctx.monthId, ctx.weekNumber);
  validateMerged(revised);
  return revised;
}

async function judgeAndRevise(draft, ctx) {
  let current = draft;
  const margin = 3;
  const maxRevisions = 3;
  let revisions = 0;
  while (true) {
    let verdict;
    try {
      verdict = await judgeWeek(current, ctx);
    } catch (error) {
      console.error(ctx.weekNumber + '주차 독립 심사 실패: ' + error.message);
      return current;
    }
    const mechanical = mechanicalIssues(current);
    const errors = [...verdict.errors, ...mechanical];
    const january = verdict.january;
    const december = verdict.december;
    const passed = errors.length === 0 && january !== null && december !== null && january >= december + margin;
    console.error('JUDGE_SCORE week=' + ctx.weekNumber + ' january=' + january + ' december=' + december + ' margin=' + margin + ' errors=' + errors.length + ' passed=' + passed);
    if (errors.length) console.error('JUDGE_ERRORS week=' + ctx.weekNumber + ' ' + errors.slice(0, 8).join(' | '));
    if (passed) return current;
    if (revisions >= maxRevisions) {
      console.error(ctx.weekNumber + '주차 독립 심사 수정 한도에 도달했습니다.');
      return current;
    }
    revisions += 1;
    try {
      current = await reviseFromJudge(current, ctx, { ...verdict, errors });
      current = ensureBriefingShort(current, ctx.input);
      current = await translateDisplayedTitles(current);
      console.error(ctx.weekNumber + '주차 심사 반영 수정 ' + revisions + '회 완료');
    } catch (error) {
      console.error(ctx.weekNumber + '주차 심사 반영 수정 실패: ' + error.message);
      return current;
    }
  }
}

function validateMerged(week) {
  const problems = [];
  if (week.videos.length !== 4) problems.push('videos가 4개가 아닙니다.');
  if (week.ai_summary.core_principles.length !== 4) problems.push('core_principles가 4개가 아닙니다.');
  if (week.ai_summary.principle_videos.length !== week.ai_summary.core_principles.length) problems.push('principle_videos 개수가 core_principles와 다릅니다.');
  week.ai_summary.principle_videos.forEach((video, index) => {
    if (!video.video_id) problems.push(`principle_videos[${index}].video_id가 없습니다.`);
    if (!video.title_ko) problems.push(`principle_videos[${index}].title_ko가 없습니다.`);
    if (!isHTTPURL(video.url)) problems.push(`principle_videos[${index}].url이 유효하지 않습니다.`);
  });
  if (week.translated_sources.length !== 3) problems.push('translated_sources가 3개가 아닙니다.');
  week.videos.forEach((video, index) => {
    if (!video.video_id) problems.push(`videos[${index}].video_id가 없습니다.`);
    if (!video.title_ko) problems.push(`videos[${index}].title_ko가 없습니다.`);
    if (!video.reason) problems.push(`videos[${index}].reason이 없습니다.`);
    if (!Array.isArray(video.timestamps) || !video.timestamps.length) problems.push(`videos[${index}].timestamps가 없습니다.`);
  });
  week.translated_sources.forEach((source, index) => {
    if (!isHTTPURL(source.original_url)) problems.push(`translated_sources[${index}].original_url이 유효하지 않습니다.`);
    if (!Array.isArray(source.translation_ko) || !source.translation_ko.length) problems.push(`translated_sources[${index}].translation_ko가 없습니다.`);
    if (!Array.isArray(source.key_comments) || !source.key_comments.length) problems.push(`translated_sources[${index}].key_comments가 없습니다.`);
  });
  if (problems.length) throw new Error(`병합 결과 검증 실패:\n- ${problems.join('\n- ')}`);

  // 생성 품질 자가 점검: 실패로 처리하지 않고 경고만 남긴다.
  const untranslated = week.ai_summary.principle_videos.filter((video) => video.title_ko === video.title);
  if (untranslated.length) {
    console.warn(`경고: principle_videos ${untranslated.length}개가 번역되지 않았습니다 (title_ko === title): ${untranslated.map((video) => video.title).join(' / ')}`);
  }

  const tagKey = (video) => JSON.stringify(video.tags || []);
  if (week.videos.length > 1 && week.videos.every((video) => tagKey(video) === tagKey(week.videos[0]))) {
    console.warn(`경고: videos ${week.videos.length}개의 tags가 모두 동일합니다. 태그를 영상별로 구분하세요: ${tagKey(week.videos[0])}`);
  }

  const singleStampCount = week.videos.filter((video) => Array.isArray(video.timestamps) && video.timestamps.length === 1 && video.timestamps[0].time === '0:00').length;
  if (singleStampCount > 0) {
    console.warn(`경고: 타임스탬프가 0:00 하나뿐인 영상 ${singleStampCount}개 (전체 ${week.videos.length}개)`);
  }
}

async function main() {
  loadEnv();
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const monthId = typeof args.month === 'string' ? args.month : '';
  const weekNumber = Number(args.week);
  if (!/^\d{4}-\d{2}$/.test(monthId)) throw new Error('--month YYYY-MM 형식이 필요합니다. 예: --month 2026-12');
  if (!Number.isInteger(weekNumber) || weekNumber < 1 || weekNumber > 5) {
    throw new Error('--week는 1~5 사이의 정수여야 합니다.');
  }

  const inputPath = resolve(ROOT, String(args.input || `scripts/inputs/${monthId}-w${weekNumber}.json`));
  if (!existsSync(inputPath)) {
    await mkdir(dirname(inputPath), { recursive: true });
    await writeFile(inputPath, `${JSON.stringify(inputTemplate(monthId, weekNumber), null, 2)}\n`, 'utf8');
    throw new Error(`입력 파일이 없어 템플릿을 만들었습니다: ${inputPath}\n주간 추천 영상 4개, 핵심원리 영상 4개, 원문 3개를 채운 뒤 다시 실행하세요.`);
  }

  const input = JSON.parse(await readFile(inputPath, 'utf8'));
  validateInput(input, monthId, weekNumber);

  const monthPath = resolve(ROOT, String(args['month-file'] || `data/months/${monthId}.json`));
  if (!existsSync(monthPath)) throw new Error(`월간 JSON이 없습니다: ${monthPath}`);
  const month = JSON.parse(await readFile(monthPath, 'utf8'));
  const technique = month.technique || {};

  const profile = await readProfile();
  const giPreference = profile.gi_preference || 'Gi';
  const blockedArea = profile.blocked_area || '';
  const sparringStyle = profile.sparring_style || '';
  const profileSummary = {
    current_belt: profile.current_belt || '',
    current_stripes: Number(profile.current_stripes) || 0,
    gi_preference: giPreference,
    blocked_area: blockedArea,
    sparring_style: sparringStyle
  };
  const profileNotes = describeProfile(profile);
  const learning = await readLearningChannels();

  const previousWeeks = (month.weeks || [])
    .filter((item) => item.status === 'published' && Number(item.week_number) < weekNumber)
    .sort((a, b) => Number(a.week_number) - Number(b.week_number))
    .map((item) => ({
      week_number: item.week_number,
      subtopic: item.subtopic,
      core_principles: item.ai_summary?.core_principles || [],
      drills: (item.practice_program?.drills || []).map((drill) => drill.title)
    }));

  const isNoGiPref = /\bno[\s-]?gi\b|노기/i.test(giPreference);
  const isGiOnly = !isNoGiPref && (/gi/i.test(giPreference) || /도복/i.test(giPreference)) && !/병행|both/i.test(giPreference);
  const styleDomain = isGiOnly ? '도복 주짓수(Gi BJJ)' : (isNoGiPref ? '노기 주짓수(No-Gi BJJ)' : '주짓수(Gi & No-Gi BJJ)');

  const mainEvidence = await fetchVideoEvidence(input.videos?.[0]?.video_id, { captions: true });
  if (mainEvidence.chapters.length >= 2 && input.videos?.[0]) {
    input.videos[0].timestamps = mainEvidence.chapters.map((c) => ({ time: c.time, label: c.label }));
  }
  const verifiedShorts = [];
  for (const short of (Array.isArray(input.briefing_shorts) ? input.briefing_shorts : [])) {
    if (short?.video_id && await isRealShort(short.video_id)) verifiedShorts.push(short);
    else if (short?.video_id) console.error('쇼츠 제외 (실제 Shorts 아님): ' + short.video_id);
  }
  input.briefing_shorts = verifiedShorts;

  const promptInput = {
    month_id: monthId,
    technique,
    profile: profileSummary,
    learning_channels: learningPromptContext(learning),
    previous_weeks: previousWeeks,
    week: {
      week_number: weekNumber,
      label: input.label,
      date_range: input.date_range,
      subtopic: input.subtopic,
      tags: input.tags
    },
    videos: input.videos.map((video) => ({
      video_id: video.video_id,
      title: video.title,
      channel: video.channel,
      language: video.language,
      duration: video.duration,
      url: video.url,
      timestamps: video.timestamps,
      ...(video.description_snippet ? { description_snippet: video.description_snippet } : {}),
      tags: video.tags
    })),
    briefing_shorts: Array.isArray(input.briefing_shorts) ? input.briefing_shorts : [],
    membership_context: Array.isArray(input.membership_context) ? input.membership_context : (input.membership_candidates || []).slice(0, 20).map((item) => ({ title: item.title, video_id: item.video_id || '' })),
    main_video_evidence: {
      video_id: input.videos?.[0]?.video_id,
      title: mainEvidence.title || input.videos?.[0]?.title,
      description: mainEvidence.description || input.videos?.[0]?.description_snippet || '',
      chapters: mainEvidence.chapters,
      transcript: mainEvidence.transcript ? mainEvidence.transcript.slice(0, 7000) : '(자막을 가져오지 못했습니다. 제목·설명·챕터만 근거로 사용하세요.)'
    },
    membership_candidates: Array.isArray(input.membership_candidates) ? input.membership_candidates : [],
    principle_videos: input.principle_videos.map((video, index) => ({
      principle_index: index + 1,
      video_id: video.video_id,
      title: video.title,
      title_ko: video.title_ko,
      channel: video.channel,
      url: video.url,
      start: video.start,
      ...(Array.isArray(video.timestamps) && video.timestamps.length ? { timestamps: video.timestamps } : {}),
      ...(video.description_snippet ? { description_snippet: video.description_snippet } : {}),
      tags: video.tags
    })),
    sources: input.sources.map((source) => ({
      source: source.source,
      source_type: source.source_type,
      author: source.author,
      title: source.title,
      original_url: source.original_url,
      language: source.language,
      published: source.published,
      tags: source.tags,
      original_text: String(source.original_text).slice(0, 7000)
    }))
  };

  // 코드가 쇼츠와 멤버십 과제를 고릅니다. 모델은 글만 씁니다.
  const chosenShort = pickBriefingShort(input, month);
  input.briefing_shorts = chosenShort ? [chosenShort] : [];
  const chosenMembership = pickMembership(input, month);
  if (chosenMembership) {
    input.membership_candidates = (input.membership_candidates || []).map((m) => ({ ...m, selected_for_week: m.url === chosenMembership.url }));
    if (!input.membership_candidates.some((m) => m.url === chosenMembership.url)) {
      input.membership_candidates.push({ ...chosenMembership, selected_for_week: true });
    }
  }

  // 메인·참고·멤버십 영상의 자막을 모아 초안과 심사 프롬프트에 넣습니다.
  const referenceIds = (input.videos || []).slice(1).map((v) => v.video_id).filter(Boolean);
  const membershipId = chosenMembership?.video_id || (String(chosenMembership?.url || '').match(/[?&]v=([\w-]{11})/) || [])[1] || null;
  let transcripts;
  try {
    transcripts = await collectWeekTranscriptsPreferCommitted({ mainId: input.videos?.[0]?.video_id, referenceIds, membershipId });
  } catch (error) {
    console.error('[자막] 수집 중 오류, 자막 없이 계속합니다: ' + error.message);
    transcripts = { main: { available: false, note: error.message }, references: [], membership: null, main_missing: true };
  }
  const captionStatus = {
    main: transcripts.main?.available ? transcripts.main.method : 'none',
    references: (transcripts.references || []).map((t) => t.video_id + ':' + (t.available ? t.method : 'none')),
    membership: transcripts.membership ? transcripts.membership.method : 'none',
    main_missing: Boolean(transcripts.main_missing)
  };
  console.error('[자막] ' + weekNumber + '주차 결과: ' + JSON.stringify(captionStatus));

  const evidence = {
    video_id: input.videos?.[0]?.video_id,
    title: mainEvidence.title || input.videos?.[0]?.title,
    duration: input.videos?.[0]?.duration,
    description: String(mainEvidence.description || input.videos?.[0]?.description_snippet || '').slice(0, 1500),
    chapters: mainEvidence.chapters,
    transcript: transcripts.main?.available
      ? transcripts.main.transcript
      : (mainEvidence.transcript ? mainEvidence.transcript.slice(0, 6000) : '(메인 영상 자막 없음. 제목·설명·챕터만 근거로 쓰고, 장면 시간을 지어내지 마세요.)'),
    transcript_method: transcripts.main?.available ? transcripts.main.method : (mainEvidence.transcript ? 'watch-page-captions' : 'none'),
    caption_warning: (transcripts.main?.available || mainEvidence.transcript) ? undefined : '이 주차는 메인 영상 자막 없이 작성됩니다. 최종 검토에서 자막을 따로 확인해야 합니다.',
    reference_transcripts: (transcripts.references || []).map((t) => ({ video_id: t.video_id, available: t.available, method: t.method, transcript: t.available ? t.transcript : '(자막 없음)' })),
    principle_transcripts: (input.principle_videos || []).map((v) => {
      const file = resolve(ROOT, 'data', 'transcripts', String(v.video_id || '') + '.txt');
      const text = v.video_id && existsSync(file) ? readFileSync(file, 'utf8') : '';
      return { video_id: v.video_id, available: Boolean(text), transcript: text ? text.slice(0, 3500) : '(자막 없음 — 제목만으로 내용을 판단하지 마세요.)' };
    }),
    concept_clip_transcripts: (input.concept_clip_candidates || []).map((v) => {
      const file = resolve(ROOT, 'data', 'transcripts', String(v.video_id || '') + '.txt');
      const text = v.video_id && existsSync(file) ? readFileSync(file, 'utf8') : '';
      return { video_id: v.video_id, title: v.title, channel: v.channel, is_short: Boolean(v.is_short), available: Boolean(text), transcript: text ? text.slice(0, 8000) : '(자막 없음 — 개념 클립으로 쓰지 마세요.)' };
    }),
    month_concept_clip_ids_used: [...monthConceptClipIds(monthId, weekNumber)],
    briefing_short_transcript: chosenShort?.video_id ? (() => {
      const file = resolve(ROOT, 'data', 'transcripts', String(chosenShort.video_id) + '.txt');
      const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
      return { video_id: chosenShort.video_id, title: chosenShort.title, channel: chosenShort.channel, url: chosenShort.url, available: Boolean(text), transcript: text || '(자막 없음)', notes: loadTranscriptNotes(chosenShort.video_id, ROOT) };
    })() : null,
    nogi_video_transcript: input.nogi_video?.video_id ? (() => {
      const file = resolve(ROOT, 'data', 'transcripts', String(input.nogi_video.video_id) + '.txt');
      const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
      return { video_id: input.nogi_video.video_id, title: input.nogi_video.title, channel: input.nogi_video.channel, url: input.nogi_video.url, available: Boolean(text), transcript: text ? text.slice(0, 20000) : '(자막 없음)', notes: loadTranscriptNotes(input.nogi_video.video_id, ROOT) };
    })() : null,
    video_notes: [...(input.videos || []), ...(input.concept_clip_candidates || []), ...(chosenShort ? [chosenShort] : []), ...(input.nogi_video ? [input.nogi_video] : [])]
      .map((v) => v?.video_id ? loadTranscriptNotes(v.video_id, ROOT) : null)
      .filter(Boolean),
    membership_transcript: transcripts.membership ? { video_id: transcripts.membership.video_id, available: transcripts.membership.available, method: transcripts.membership.method, transcript: transcripts.membership.available ? transcripts.membership.transcript : '(' + (transcripts.membership.note || '자막 없음') + ')' } : null
  };
  const draftInput = {
    week: { week_number: weekNumber, subtopic: input.subtopic, tags: input.tags },
    videos: promptInput.videos.map((v) => ({ video_id: v.video_id, title: v.title, channel: v.channel, duration: v.duration, timestamps: v.timestamps, description_snippet: String(v.description_snippet || '').slice(0, 500) })),
    principle_videos: promptInput.principle_videos.map((v) => ({ principle_index: v.principle_index, video_id: v.video_id, title: v.title, channel: v.channel })),
    briefing_short: chosenShort ? { video_id: chosenShort.video_id, title: chosenShort.title, description_snippet: String(chosenShort.description_snippet || '').slice(0, 300) } : null,
    membership_assignment: chosenMembership ? { video_id: chosenMembership.video_id, title: chosenMembership.title } : null,
    sources: promptInput.sources.map((src) => ({ ...src, original_text: String(src.original_text || '').slice(0, 5000) }))
  };
  const draftMessages = buildDraftMessages({
    monthId, weekNumber, technique, profileNotes,
    input: draftInput, previousWeeks, evidence
  });

  if (args['prompt-preview']) {
    const chars = draftMessages.reduce((n, m) => n + m.content.length, 0);
    const previewWeek = month.weeks.find((item) => Number(item.week_number) === weekNumber && item.ai_summary);
    const previewDraft = previewWeek || {
      week_number: weekNumber,
      subtopic: input.subtopic,
      ai_summary: {
        core_principles: input.principle_videos.map((_, index) => '핵심 원리 ' + (index + 1)),
        principle_videos: input.principle_videos
      }
    };
    const judgeReviseMessages = buildJudgeReviseMessages({
      monthId, weekNumber, draft: previewDraft, issues: [], evidence, benchmark: goldExample(weekNumber)
    });
    process.stdout.write(JSON.stringify({ model: process.env.OPENCODE_GO_MODEL || DEFAULT_MODEL, prompt_chars: chars, estimated_prompt_tokens: Math.round(chars / 2.2), messages: draftMessages, judge_revise_messages: judgeReviseMessages }, null, 2) + '\n');
    return;
  }

  const calls = { selection: 0, draft: 0, judge: 0, judge_revise: 0, prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, elapsed_ms: 0 };
  const ask = async (messages, kind = null) => {
    const started = Date.now();
    let res;
    if (args['mock-response']) {
      const mock = JSON.parse(await readFile(resolve(ROOT, String(args['mock-response'])), 'utf8'));
      const key = calls.draft === 0 ? 'draft' : 'judge_revise';
      if (key === 'draft') calls.draft += 1; else calls.judge_revise += 1;
      const payload = mock[key];
      if (!payload) throw new Error('모의 응답에 ' + key + '가 없습니다.');
      res = { content: JSON.stringify(payload), model: 'mock', usage: null, elapsedMs: Date.now() - started };
    } else {
      const role = kind || (calls.draft === 0 ? 'draft' : 'judge_revise');
      calls[role] = (calls[role] || 0) + 1;
      res = await chat(messages);
    }
    if (res.usage) {
      calls.prompt_tokens += Number(res.usage.prompt_tokens || 0);
      calls.completion_tokens += Number(res.usage.completion_tokens || 0);
      calls.total_tokens += Number(res.usage.total_tokens || 0);
    }
    calls.elapsed_ms += Number(res.elapsedMs || (Date.now() - started));
    return res;
  };

  const finish = (w) => {
    w = assignBriefingShort(w, chosenShort);
    w = assignMembership(w, chosenMembership);
    return w;
  };
  const allowedPrincipleIds = new Set([...(input.videos || []), ...(input.principle_videos || [])].map((v) => v?.video_id).filter(Boolean));
  const check = (w) => {
    const issues = mechanicalIssues(w, input);
    const principleResults = validatePrincipleCards(w, ROOT, { radius: 20, allowedIds: allowedPrincipleIds });
    issues.push(...principleIssueLines(principleResults));
    w.__principleResults = principleResults;
    const conceptCheck = validateConceptSection(w, ROOT, { radius: 20, monthClipIds: monthConceptClipIds(monthId, weekNumber) });
    issues.push(...conceptCheck.issues.map((issue) => '핵심 원리 개념: ' + issue));
    return issues;
  };

  // 0) Flash 영상 선정 적합성 검사 1회 (모의 응답이 아닐 때만)
  let flashSelectionCheck = null;
  if (!args['mock-response']) {
    try {
      const selRes = await ask(buildSelectionCheckMessages({ monthId, weekNumber, technique: month.technique, subtopic: input.subtopic, evidence }), 'selection');
      flashSelectionCheck = extractJSON(selRes.content);
      evidence.flash_selection_check = flashSelectionCheck;
      console.error(weekNumber + '주차 Flash 영상 선정 검사: ' + JSON.stringify(flashSelectionCheck).slice(0, 300));
    } catch (error) {
      console.error(weekNumber + '주차 Flash 영상 선정 검사 경고: ' + error.message);
    }
  }

  // 1) 초안 1회.
  let week;
  const generatedDraft = await ask(draftMessages, 'draft');
  const model = generatedDraft.model;
  week = finish(mergeWeek(extractJSON(generatedDraft.content), input, monthId, weekNumber));
  validateMerged(week);

  // 라운드별 별도 Flash Judge 채점 + 코드 검사 → 실패 시 수정 (수정 최대 4라운드, 모두 통과하면 조기 종료).
  let issues = check(week);
  let lastJudge = null;
  for (let round = 1; round <= 4; round += 1) {
    let judgeCritique = [];
    if (!args['mock-response']) {
      try {
        const jRes = await ask(buildFlashJudgeMessages({ monthId, weekNumber, draft: week, codeIssues: issues, evidence }), 'judge');
        lastJudge = extractJSON(jRes.content);
        if (lastJudge && lastJudge.pass === false && Array.isArray(lastJudge.critique)) {
          judgeCritique = lastJudge.critique.map((c) => String(c).trim()).filter(Boolean);
        }
        console.error(weekNumber + '주차 Flash Judge ' + round + '라운드: pass=' + Boolean(lastJudge?.pass) + ', failing=' + JSON.stringify(lastJudge?.failing_ids || []));
      } catch (error) {
        console.error(weekNumber + '주차 Flash Judge 경고: ' + error.message);
      }
    }
    const combined = [...issues, ...judgeCritique];
    if (!combined.length) {
      console.error(weekNumber + '주차 코드 검사 + Flash Judge 모두 통과 (수정 종료)');
      break;
    }
    console.error(weekNumber + '주차 문제 ' + combined.length + '개 (코드 ' + issues.length + ' + Judge ' + judgeCritique.length + ') → 수정 ' + round + '/4회');
    try {
      const generated = await ask(buildJudgeReviseMessages({ monthId, weekNumber, draft: week, issues: combined, evidence, benchmark: goldExample(weekNumber) }), 'judge_revise');
      const parsed = extractJSON(generated.content);
      const revisedSource = parsed.week && typeof parsed.week === 'object' ? parsed.week : parsed;
      const revised = finish(mergeRevision(revisedSource, week, input, monthId, weekNumber));
      validateMerged(revised);
      const after = check(revised);
      if (after.length <= issues.length) week = revised;
      issues = check(week);
    } catch (error) {
      console.error(weekNumber + '주차 심사·수정 ' + round + '회 실패, 이전 결과를 유지합니다: ' + error.message);
      break;
    }
  }
  if (issues.length) console.error(weekNumber + '주차 남은 문제(최종 수정 단계에서 확인): ' + issues.join(' | '));
  // 마지막 수정 뒤의 결과를 한 번 더 채점해, 저장된 Judge 결과가 최종본을 반영하게 합니다.
  if (!args['mock-response'] && calls.judge_revise > 0 && calls.judge >= 4) {
    try {
      const jRes = await ask(buildFlashJudgeMessages({ monthId, weekNumber, draft: week, codeIssues: issues, evidence }), 'judge');
      lastJudge = extractJSON(jRes.content);
      console.error(weekNumber + '주차 Flash Judge 최종 채점: pass=' + Boolean(lastJudge?.pass) + ', failing=' + JSON.stringify(lastJudge?.failing_ids || []));
    } catch (error) {
      console.error(weekNumber + '주차 Flash Judge 최종 채점 경고: ' + error.message);
    }
  }
  // 초안·수정이 고른 원리 카드를 자막 창으로 검사합니다. 수정 뒤에도 실패하면 메인 영상의 원리 시간으로 돌리고 검토 표시를 남깁니다.
  let principleResults = validatePrincipleCards(week, ROOT, { radius: 20, allowedIds: allowedPrincipleIds });
  const principleFallback = principleResults.some((row) => !row.ok)
    ? fallbackPrincipleCardsToMain(week, ROOT, principleResults, input)
    : [];
  if (principleFallback.length) {
    principleResults = validatePrincipleCards(week, ROOT, { radius: 20, allowedIds: allowedPrincipleIds });
    console.error(weekNumber + '주차 원리 카드 메인 영상 대체: ' + JSON.stringify(principleFallback));
  }
  delete week.__principleResults;
  // 개념 클립이 수정 뒤에도 실패하면 실패한 클립을 빼고, 남은 클립이 2개 미만이면 검토 표시만 남깁니다.
  let conceptCheck = validateConceptSection(week, ROOT, { radius: 20, monthClipIds: monthConceptClipIds(monthId, weekNumber) });
  const conceptFallback = [];
  if (!conceptCheck.ok && Array.isArray(week.ai_summary?.concept_clips)) {
    const bad = new Set(conceptCheck.clips.filter((row) => !row.ok).map((row) => row.video_id));
    const kept = week.ai_summary.concept_clips.filter((clip) => !bad.has(clip.video_id));
    if (bad.size && kept.length >= 2) {
      conceptFallback.push(...week.ai_summary.concept_clips.filter((clip) => bad.has(clip.video_id)).map((clip) => ({ video_id: clip.video_id, start: clip.start, reason: '자막 검사 실패로 제외' })));
      week.ai_summary.concept_clips = kept;
      conceptCheck = validateConceptSection(week, ROOT, { radius: 20, monthClipIds: monthConceptClipIds(monthId, weekNumber) });
    }
  }
  if (!conceptCheck.ok) console.error(weekNumber + '주차 핵심 원리 개념 검토 필요: ' + conceptCheck.issues.join(' | '));
  const briefingCheck = validateBriefing(week);
  if (!briefingCheck.ok) console.error('::warning::' + weekNumber + '주차 한 줄 목표·매트 브리핑 검토 필요: ' + briefingCheck.issues.join(' | '));
  const selectionNotes = reviewWeekSelection(week, ROOT, [week.subtopic, input.subtopic].filter(Boolean).join(' '));

  week.caption_review = {
    main_captions: !captionStatus.main_missing || Boolean(mainEvidence.transcript),
    main_method: evidence.transcript_method,
    references: captionStatus.references,
    membership: captionStatus.membership,
    note: (!captionStatus.main_missing || mainEvidence.transcript) ? '메인 영상 자막을 초안에 사용했습니다.' : '메인 영상 자막 없음 — 최종 검토에서 자막·장면을 직접 확인하세요.',
    principle_validation: principleResults,
    principle_fallback: principleFallback,
    concept_validation: conceptCheck,
    concept_fallback: conceptFallback,
    briefing_validation: briefingCheck,
    requirement_failures: (() => {
      const grouped = groupIssuesByRequirement(check(week));
      // Flash Judge가 최종본에서 탈락시킨 요구사항도 같은 기록에 남깁니다.
      if (lastJudge && lastJudge.pass === false) {
        for (const id of Array.isArray(lastJudge.failing_ids) ? lastJudge.failing_ids : []) {
          const key = String(id);
          if (!grouped[key]) grouped[key] = [];
          const notes = (Array.isArray(lastJudge.critique) ? lastJudge.critique : []).map(String).filter((c) => c.includes(key));
          grouped[key].push(...(notes.length ? notes : ['Flash Judge 탈락: ' + key]).map((c) => (grouped[key].includes(c) ? null : c)).filter(Boolean));
        }
      }
      return grouped;
    })(),
    flash_selection_check: flashSelectionCheck,
    flash_judge: lastJudge,
    generation_stats: {
      model,
      selection_calls: calls.selection,
      draft_calls: calls.draft,
      judge_calls: calls.judge,
      revise_calls: calls.judge_revise,
      total_calls: calls.selection + calls.draft + calls.judge + calls.judge_revise,
      prompt_tokens: calls.prompt_tokens,
      completion_tokens: calls.completion_tokens,
      total_tokens: calls.total_tokens,
      elapsed_sec: Math.round(calls.elapsed_ms / 1000)
    },
    content_selection: selectionNotes
  };
  if (!week.caption_review.main_captions) console.error('::warning::' + weekNumber + '주차 초안은 메인 영상 자막 없이 작성되었습니다.');
  console.error(weekNumber + '주차 Flash 호출: 선정검사 ' + calls.selection + ' · 초안 ' + calls.draft + ' · Judge ' + calls.judge + ' · 수정 ' + calls.judge_revise + ' (총 ' + (calls.selection + calls.draft + calls.judge + calls.judge_revise) + '회) · 토큰 ' + calls.total_tokens + ' (입력 ' + calls.prompt_tokens + ' / 출력 ' + calls.completion_tokens + ') · 시간 ' + Math.round(calls.elapsed_ms / 1000) + '초');

  if (args['dry-run']) {
    process.stdout.write(`${JSON.stringify(week, null, 2)}\n`);
    return;
  }

  const existingIndex = month.weeks.findIndex((item) => Number(item.week_number) === weekNumber);
  if (existingIndex >= 0) month.weeks[existingIndex] = week;
  else month.weeks.push(week);
  month.weeks.sort((a, b) => Number(a.week_number) - Number(b.week_number));
  month.updated_at = new Date().toISOString();

  await writeFile(monthPath, `${JSON.stringify(month, null, 2)}\n`, 'utf8');
  console.log(`병합 완료: ${monthPath} (${weekNumber}주차)`);
  console.log(`모델: ${model}`);
  console.log(`주간 영상 ${week.videos.length}개 · 핵심원리 영상 ${week.ai_summary.principle_videos.length}개 · 번역 소스 ${week.translated_sources.length}개 · 드릴 ${week.practice_program.drills.length}개`);
  console.log('다음 단계: node scripts/validate-data.mjs');
}

main().catch((error) => {
  console.error(`\n생성 실패: ${error.message}`);
  if (/OPENCODE_GO_API_KEY/.test(error.message)) {
    console.error('힌트: cp .env.example .env 후 OPENCODE_GO_API_KEY와 OPENCODE_GO_MODEL을 채우세요.');
  }
  process.exitCode = 1;
});

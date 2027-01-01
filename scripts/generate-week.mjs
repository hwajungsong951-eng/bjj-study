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
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { requestCurriculum } from './opencode-chat.mjs';
import { readLearningChannels, learningPromptContext, learningPromptRules } from './learning-channels.mjs';
import { fetchVideoEvidence, isRealShort } from './youtube-evidence.mjs';
import { teachingStyleRules, actionGuideSchema, matBriefingSchema, conditioningProgramSchema, stageForWeek } from './teaching-style.mjs';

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
  if (!summary && !swaps.length) return null;
  return { summary, grip_swaps: swaps, tips: strings(value.tips).slice(0, 3) };
}

function normalizeBriefing(value, inputShorts = [], inputMembership = []) {
  if (!value || typeof value !== 'object') return null;
  const out = {};
  ['goal', 'mental_picture', 'entry_gi', 'entry_nogi', 'key_detail', 'sparring_cue'].forEach((key) => {
    if (typeof value[key] === 'string' && value[key].trim()) out[key] = value[key].trim();
  });
  const flowSteps = strings(value.flow_steps).slice(0, 4);
  if (flowSteps.length) out.flow_steps = flowSteps;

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

function normalizeActionGuide(value) {
  const clean = (item) => typeof item === 'string' ? item.trim() : '';
  const guide = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const steps = (Array.isArray(guide.steps) ? guide.steps : [])
    .map((item) => ({ title: clean(item?.title), text: clean(item?.text) }))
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
      timestamps: preferChapterTimestamps(generated.timestamps, video.timestamps),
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
    const translation = strings(generated.translation_ko);
    if (!translation.length) {
      throw new Error(`sources[${index}]의 translation_ko가 비어 있습니다. 모델 응답을 확인해 주세요.`);
    }
    const comments = Array.isArray(generated.key_comments)
      ? generated.key_comments
        .filter((item) => item && typeof item.text === 'string' && item.text.trim())
        .map((item) => ({
          label: typeof item.label === 'string' ? item.label.trim() : '핵심',
          text: item.text.trim()
        }))
      : [];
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

  const aiPrinciples = Array.isArray(result.principle_videos) ? result.principle_videos : [];
  const corePrinciples = strings(summary.core_principles);
  const principleVideos = (input.principle_videos || []).map((video, index) => {
    const generated = aiPrinciples.find((item) => Number(item?.principle_index) === index + 1) || aiPrinciples[index] || {};
    const generatedStart = Number(generated.start);
    const start = Number.isFinite(generatedStart) && generatedStart >= 0
      ? Math.floor(generatedStart)
      : (Number(video.start) || 0);
    return {
      id: video.id || `principle-${monthId}-w${weekNumber}-${index + 1}`,
      video_id: video.video_id,
      title: video.title || video.title_ko,
      title_ko: typeof generated.title_ko === 'string' && generated.title_ko.trim()
        ? generated.title_ko.trim()
        : (video.title_ko || video.title),
      channel: video.channel,
      url: video.url,
      start,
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

  const drills = Array.isArray(program.drills)
    ? program.drills
      .filter((item) => item && item.title && item.detail)
      .map((item, index) => ({
        id: item.id || `w${weekNumber}-drill-${index + 1}`,
        title: String(item.title),
        detail: String(item.detail)
      }))
    : [];
  if (drills.length < 3) {
    throw new Error('practice_program.drills는 최소 3개가 필요합니다.');
  }
  if (!program.sparring_mission || !String(program.sparring_mission).trim()) {
    throw new Error('practice_program.sparring_mission이 필요합니다.');
  }

  const tags = strings(result.tags).length ? strings(result.tags) : (input.tags || []);
  const keyGrips = strings(summary.key_grips).slice(0, 4);
  const nogiAdaptation = normalizeNogiAdaptation(summary.nogi_adaptation || result.nogi_adaptation);
  const matBriefing = normalizeBriefing(result.mat_briefing, input.briefing_shorts, input.membership_candidates);
  const actionGuide = normalizeActionGuide(result.action_guide);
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
    action_guide: actionGuide,
    ai_summary: {
      core_principles: corePrinciples,
      ...(keyGrips.length ? { key_grips: keyGrips } : {}),
      principle_videos: principleVideos,
      common_mistakes: commonMistakes,
      transition_links: transitions
    },
    ...(nogiAdaptation ? { nogi_adaptation: nogiAdaptation } : {}),
    ...(matBriefing ? { mat_briefing: matBriefing } : {}),
    ...(conditioningProgram ? { conditioning_program: conditioningProgram } : {}),
    practice_program: {
      id: program.id || `${monthId}-w${weekNumber}-program`,
      title: program.title || `${weekNumber}주차 연습 루틴`,
      duration_min: Number(program.duration_min) || 12,
      drills,
      sparring_mission: String(program.sparring_mission).trim()
    },
    videos,
    translated_sources: sources
  };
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

function mechanicalIssues(week) {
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
      const revised = mergeWeek(revisedSource, ctx.input, ctx.monthId, ctx.weekNumber);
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
  const revised = mergeWeek(source, ctx.input, ctx.monthId, ctx.weekNumber);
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

  const system = `당신은 ${styleDomain} 학습 사이트의 한국어 수석 에디터이자 커리큘럼 설계자입니다.
주어진 월간 기술, 이전 주차 누적 내용(previous_weeks), 이번 주차 주제, 4개 유튜브 영상 메타데이터(챕터/설명 포함), 3개 해외 원문을 바탕으로 1주차 수작업 노트 이상 수준의 한국어 학습 노트를 만듭니다.

규칙:
- 반드시 JSON 객체만 출력합니다. 설명, 마크다운, 코드 펜스는 쓰지 않습니다.
- 원문에 없는 내용을 사실처럼 추가하지 않습니다. 번역은 주어진 original_text 범위 안에서 유료 강의 홍보·쿠폰·작성자 광고 문구를 걷어내고 순수 기술·전략 내용만 충실히 번역합니다.
- BJJ 기술 용어는 자연스러운 한국어로 풀고 필요하면 영어 원어를 괄호로 병기합니다.
${teachingStyleRules}
- action_guide는 필수입니다. 시작 자세, 5~7개의 동작 단계, 상대 반응 3~4개, 가장 중요한 이유 1~2개를 작성하세요.
- 학습자 프로필 — ${profileNotes}. 이 수준·복장·성향에 맞춰 난이도, 그립 용어, 예시, 스파링 미션을 조정합니다.${isGiOnly ? ' 도복(Gi) 기준이므로 노기 전용 표현(예: 카라 타이) 대신 깃(칼라)·소매·바지·라펠 그립을 중심으로 설명합니다.' : (!isNoGiPref ? ' 학습자는 도복(Gi)과 노기(No-Gi)를 병행합니다. 도복 그립(깃·소매·바지·라펠)을 기본으로 설명하되, 같은 원리를 노기에서 언더훅·칼라 타이·손목 컨트롤·헤드 포지션으로 옮기는 방법을 nogi_adaptation에 반드시 작성합니다.' : '')}
- previous_weeks에 이미 다룬 기본 원리와 드릴을 반복하지 말고, 이번 주차 subtopic에 특화된 심화·대응·적용 관점으로 진전시킵니다.
- 유튜브 video_id나 URL을 새로 만들지 않습니다. 입력에 있는 값만 사용합니다.
- core_principles는 정확히 4개로 작성하고, principle_videos 입력 1~4번과 같은 개념 순서로 맞춥니다.
${learningPromptRules(learning)}
${learningPromptRules(learning) ? '- 학습 채널 활용 제안은 videos의 reason 또는 practice_program의 drills detail에 포함하세요.' : ''}

출력 스키마:
{
  "subtopic": "주차 부제목",
  "tags": ["태그 3~6개"],
  "action_guide": ${JSON.stringify(actionGuideSchema, null, 2)},
  "ai_summary": {
    "core_principles": ["핵심 원리 4개 — 쉬운 말로 구체적인 신체 동작과 그 동작이 중요한 이유를 설명"],
    "key_grips": ["주요 그립 3~4개 — '그립명 — 잡는 위치와 역할' 형식"],
    "common_mistakes": ["흔한 실수 4개 — 구체적 실수 동작과 그로 인해 당하는 결과"],
    "transition_links": [
      {"from": "상대 반응/상황 (IF)", "to": "내 대응 기술/포지션 (THEN)", "note": "1. 내 첫 동작\n2. 다음 동작\n3. 마무리\n이유: 왜 통하는지 쉬운 설명"}
    ],
    "nogi_adaptation": {
      "summary": "노기에서 같은 원리를 어떻게 구현하는지 1~2문장",
      "grip_swaps": [{"gi": "도복 그립", "nogi": "대응하는 노기 컨트롤 — 역할"}],
      "tips": ["노기 주의점 1~2개"]
    }
  },
  "mat_briefing": ${JSON.stringify(matBriefingSchema, null, 2)},
  "conditioning_program": ${JSON.stringify(conditioningProgramSchema, null, 2)},
  "principle_videos": [
    {
      "principle_index": 1,
      "title_ko": "핵심 동작이 드러나는 간결한 한국어 제목 (영어 원제 복붙·전화번호·광고 문구 금지)",
      "start": 0,
      "tags": ["영상 고유 태그 2~4개"]
    }
  ],
  "practice_program": {
    "id": "영문-케밥-id",
    "title": "연습 프로그램 제목 (예: 니 실드 붕괴 12분 루틴)",
    "duration_min": 12,
    "drills": [
      {"id": "drill-id", "title": "드릴명 · N분", "detail": "1. 시작 자세\n2. 손과 발의 움직임\n3. 마무리\n세트·횟수와 역할 교대\n확인: 몸으로 느껴야 할 점과 성공 기준"}
    ],
    "sparring_mission": "측정 가능한 횟수 목표(예: 5라운드 중 3회 이상)와 기록 기준을 포함한 1~2문장"
  },
  "videos": [
    {
      "video_id": "입력과 동일 (1번 영상은 메인 기준 영상, 2~4번은 참고 영상)",
      "role": "main 또는 reference",
      "reference_note": "참고 영상(2~4번)만 작성: 메인 영상에 어떤 보충 디테일·다른 각도·노기 변형을 더하는지 1줄",
      "title_ko": "자연스러운 한국어 제목",
      "reason": "영상에서 구체적으로 살펴볼 손·발·몸의 동작과 이번 주차 주제와의 연결 1~2문장",
      "timestamps": [{"time": "0:00", "label": "한국어 구간 설명"}],
      "tags": ["이 영상만의 고유 태그 2~4개 (주차 태그 단순 복붙 금지)"]
    }
  ],
  "translated_sources": [
    {
      "original_url": "입력과 동일",
      "title_ko": "자연스러운 한국어 제목",
      "original_excerpt": "원문 핵심 영어 1~2문장 발췌",
      "translation_ko": ["문단 1", "문단 2", "문단 3"],
      "key_comments": [{"label": "짧은 라벨(핵심/그립/각도/대응/주의 등)", "text": "쉬운 말로 쓴 구체적인 연습 동작 또는 상대 반응별 대응"}],
      "tags": ["이 원문만의 고유 태그 2~4개"]
    }
  ]
}

videos는 정확히 4개, principle_videos는 입력과 같은 4개, translated_sources는 정확히 3개, drills는 정확히 3개를 출력하세요.`;

  const user = `다음 입력으로 ${monthId} ${weekNumber}주차 학습 노트를 만들어 주세요.

${JSON.stringify(promptInput, null, 2)}

품질 체크리스트 (1주차 수작업 수준 이상 기준):
1. previous_weeks와 겹치는 일반론 반복을 피하고, 이번 주차 subtopic("${input.subtopic}")의 핵심 쟁점을 core_principles 4개와 drills 3개 중심에 두세요.
2. core_principles 4개는 principle_videos 1~4번과 1:1로 순서와 주제가 일치해야 합니다.
3. principle_videos의 title_ko는 반드시 간결한 한국어로 번역하세요(영어 원제 그대로 복사 금지). 입력 timestamps에 핵심 동작 시작 구간이 있으면 start(초 단위 정수)로 지정하세요.
4. ai_summary.key_grips는 이번 주 기술에 실제로 쓰는 핵심 그립 3~4개를 "그립명 — 잡는 위치와 역할" 형식으로 작성하세요.
5. practice_program은 총 12분 내외, 드릴 3개(제목에 " · N분" 표기, 합계 duration_min 일치), 측정 가능한 스파링 미션 1개로 구성하세요.
6. videos의 timestamps는 입력에 추출된 타임스탬프가 2개 이상이면 핵심 2~5개 구간을 선별해 한국어로 다듬되 시간 값은 유지하세요.
7. videos, principle_videos, translated_sources의 tags는 각 항목의 실제 내용에 맞게 서로 다른 고유 태그 2~4개를 부여하세요.
8. translated_sources의 translation_ko는 광고/홍보 문구를 제외하고 원문의 기술적 핵심을 3~5문단으로 충실하게 번역하며, key_comments는 2~4개로 정리하세요.
9. 메인 기준 영상은 videos[0]입니다. main_video_evidence의 제목·설명·챕터·자막을 장면 순서대로 따라가세요. 브리핑 flow_steps, mental_picture, action_guide.start와 steps는 그 메인 영상의 시작 자세, 그립, 동작 순서를 그대로 따라야 합니다. 다른 주차나 일반적인 순서를 재사용하지 마세요. 챕터가 있으면 각 브리핑 단계에 해당 챕터 시간(예: 0:21)을 적으세요.
10. 이번 주 단계: ${stageForWeek(weekNumber).stage} — ${stageForWeek(weekNumber).focus}. 메인 영상이 보여주는 내용 안에서 이 단계에 맞게 쓰세요. 영상에 없는 장면을 지어내지 마세요.
11. 좌우와 위/아래는 한 주 안에서 하나로 고정하세요. action_guide.start에 기준 방향을 밝히고, 모든 단계에서 같은 손·발·무릎·회전 방향을 쓰세요. 역학이 틀린 문장을 쓰지 마세요.
12. 화면에는 단계의 title과 text만 보입니다. 각 step.text 안에 반드시 두 문장을 넣으세요. (1) "상대가 …하면 → …하세요." 형태의 반응. (2) "흔한 실수: … 고치기: …" 형태의 가장 흔한 실수 하나와 교정.
13. 모든 한국어 설명은 '~합니다 / ~하세요' 존댓말로 끝내세요. '~한다 / ~된다' 평서형으로 끝내지 마세요.
14. mat_briefing.shorts는 briefing_shorts 후보 중에서 이번 주 브리핑 장면과 실제로 맞는 실제 Shorts를 고르세요. 후보가 있으면 가장 가까운 쇼츠를 1개 넣으세요. 후보가 전혀 없을 때만 빈 배열로 두세요. 이전 주차 쇼츠를 반복하지 마세요.
15. conditioning_program은 이번 달 기술의 실제 움직임에 맞추세요. 레그 드래그라면 고관절 가동성, 스프로울하며 다리를 끌어당기는 당김, 목·자세 유지를 워밍업과 근력에 각각 구체적으로 넣고 세트·횟수와 기술 동작과의 연결을 쓰세요.
16. 김관장박사장 멤버십 등급은 주짓수정직원입니다. 주짓수정직원 등급 전용 영상도 시청할 수 있으므로 등급 때문에 제외하지 마세요.
17. 품질 기준은 2026-12 수작업 주차입니다. 그보다 더 구체적이어야 합니다.`;

  let week;
  let model;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const generated = await chat([
      { role: 'system', content: system },
      { role: 'user', content: user }
    ]);
    model = generated.model;
    try {
      const result = extractJSON(generated.content);
      week = mergeWeek(result, input, monthId, weekNumber);
      validateMerged(week);
      const missing = [];
      if (!week.mat_briefing?.mental_picture) missing.push('mat_briefing.mental_picture');
      if (!week.action_guide?.steps?.length) missing.push('action_guide.steps');
      if (!week.conditioning_program?.warmup?.length || !week.conditioning_program?.strength?.length) missing.push('conditioning_program');
      if (!week.nogi_adaptation) missing.push('nogi_adaptation');
      const preferredMembership = (input.membership_candidates || []).filter((m) => m.selected_for_week);
      if (preferredMembership.length && !preferredMembership.some((m) => m.url === week.mat_briefing?.membership_assignment?.url)) {
        missing.push('mat_briefing.membership_assignment (selected_for_week 영상 사용)');
      }
      if (missing.length) throw new Error('필수 학습 내용이 없습니다: ' + missing.join(', '));
      break;
    } catch (error) {
      if (attempt === 2) throw error;
      console.error(weekNumber + '주차 생성 결과 검증 실패, 다시 생성합니다: ' + error.message);
    }
  }

  week = ensureBriefingShort(week, input);
  week = await translateDisplayedTitles(week);
  week = await judgeAndRevise(week, {
    input, monthId, weekNumber, technique, mainEvidence
  });
  week = ensureBriefingShort(week, input);
  week = await translateDisplayedTitles(week);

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

#!/usr/bin/env node
/**
 * Generate all 4 weeks (1주차 베이직 · 2주차 디테일 · 3주차 심화 · 4주차 연습 및 롤링)
 * of a target month (default: next month in Asia/Seoul) in one coherent batch.
 *
 * If the target month file does not exist yet, the month skeleton (technique
 * selection, 4 planned weeks, self test, 김관장박사장 membership core video) is
 * created first with the OpenCode Go model, and data/months/index.json is updated.
 *
 * Designed to run on the 30th of every month (and Feb 28 for February).
 * Default OpenCode Go model: deepseek-v4.1-flash
 *
 * The run fails (exit 1) when the target month does not end with 4 published
 * weeks, so a scheduled run can never report success without new content.
 *
 * Usage:
 *   node scripts/generate-month.mjs                         # auto-selects next month (Asia/Seoul)
 *   node scripts/generate-month.mjs --month 2027-01         # explicit target month
 *   node scripts/generate-month.mjs --month 2027-01 --force # regenerate published weeks too
 *   node scripts/generate-month.mjs --dry-run               # show the plan only
 */

import fs from 'node:fs/promises';
import fsSync, { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { normalizeLearningChannels } from './learning-channels.mjs';
import { requestCurriculum } from './opencode-chat.mjs';
import { curriculumStages, MONTH_SKELETON_SYSTEM } from './prompts.mjs';
import { teachingStyleRules } from './teaching-style.mjs';
import { earlierMembershipUses, membershipTitleScore, techniqueTerms } from './membership-history.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_MODEL = 'deepseek-v4.1-flash';
const SESSION_ID = process.env.OPENCODE_GO_SESSION_ID || `bjj-month-${process.pid}-${Date.now()}`;
const INDEX_PATH = path.join(ROOT, 'data', 'months', 'index.json');

function loadEnv() {
  const envPath = path.join(ROOT, '.env');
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
  const args = { month: null, force: false, dryRun: false, skeletonOnly: false, promptPreview: false, phase: 'all', week: null };
  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--month') args.month = argv[++i];
    else if (token === '--force') args.force = true;
    else if (token === '--dry-run') args.dryRun = true;
    else if (token === '--skeleton-only') args.skeletonOnly = true;
    else if (token === '--prompt-preview') args.promptPreview = true;
    else if (token === '--phase') args.phase = argv[++i];
    else if (token === '--week') args.week = argv[++i];
  }
  return args;
}

function seoulToday() {
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
  const [year, month] = formatted.split('-').map(Number);
  return { year, month, ym: `${year}-${String(month).padStart(2, '0')}` };
}

function getNextSeoulMonth() {
  const { year, month } = seoulToday();
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}`;
}

function runNode(scriptRel, scriptArgs) {
  execFileSync(process.execPath, [path.join(ROOT, scriptRel), ...scriptArgs], {
    cwd: ROOT,
    stdio: 'inherit',
    env: {
      ...process.env,
      OPENCODE_GO_MODEL: process.env.OPENCODE_GO_MODEL || DEFAULT_MODEL
    }
  });
}

async function readJSON(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

async function writeJSON(file, data) {
  await fs.writeFile(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function extractJSON(raw) {
  let text = String(raw).trim();
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error(`JSON 객체를 찾지 못했습니다. 응답 앞부분: ${text.slice(0, 240)}`);
  return JSON.parse(text.slice(start, end + 1));
}

async function chat(messages) {
  return requestCurriculum({ messages, sessionId: SESSION_ID, userAgent: 'bjj-study-monthly-generator/1.0' });
}

function decodeText(value) {
  return String(value || '').normalize('NFC').trim();
}

async function fetchText(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; bjj-study-discovery/1.0)', 'Accept-Language': 'ko-KR,ko;q=0.9' },
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  return response.text();
}

/** List videos of a public membership playlist page (titles are visible without membership). */
async function listPlaylistVideos(playlist) {
  const html = await fetchText(playlist.url);
  const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/s);
  if (!match) return [];
  const data = JSON.parse(match[1]);
  const out = [];
  const seen = new Set();
  (function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (node.playlistVideoRenderer?.videoId) {
      const v = node.playlistVideoRenderer;
      const title = decodeText(v.title?.runs?.map((r) => r.text).join('') || v.title?.simpleText);
      if (!seen.has(v.videoId)) { seen.add(v.videoId); out.push({ video_id: v.videoId, title }); }
    }
    if (node.lockupViewModel?.contentId) {
      const l = node.lockupViewModel;
      const title = decodeText(l.metadata?.lockupMetadataViewModel?.title?.content);
      if (!seen.has(l.contentId)) { seen.add(l.contentId); out.push({ video_id: l.contentId, title }); }
    }
    for (const key of Object.keys(node)) walk(node[key]);
  })(data);
  return out
    .filter((v) => v.title && !/내용없음/.test(v.title))
    .map((v) => ({ ...v, playlist_title: playlist.title, playlist_url: playlist.url }));
}

async function collectMembershipVideos() {
  const configPath = path.join(ROOT, 'data', 'config.json');
  if (!existsSync(configPath)) return [];
  const config = await readJSON(configPath);
  const learning = normalizeLearningChannels(config.learning_channels);
  const out = [];
  for (const channel of learning.paid_memberships.filter((c) => c.subscribed !== false)) {
    for (const playlist of channel.membership_playlists || []) {
      try {
        const videos = await listPlaylistVideos(playlist);
        out.push(...videos.map((v) => ({ ...v, channel: channel.name })));
      } catch (error) {
        console.error(`멤버십 재생목록 조회 경고 (${playlist.title}): ${error.message}`);
      }
    }
  }
  return out;
}

async function verifyVideo(videoId) {
  const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) return null;
  const data = await response.json();
  return data?.title ? { title: decodeText(data.title), channel: decodeText(data.author_name) } : null;
}

function weekDateRange(monthId, weekNumber) {
  const [year, month] = monthId.split('-').map(Number);
  const mm = String(month).padStart(2, '0');
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const ranges = [[1, 7], [8, 14], [15, 21], [22, lastDay]];
  const [start, end] = ranges[weekNumber - 1];
  return `${mm}.${String(start).padStart(2, '0')} – ${mm}.${String(end).padStart(2, '0')}`;
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

async function previousMonths(index, targetMonth) {
  const out = [];
  for (const entry of index.months || []) {
    if (!entry?.file || entry.id >= targetMonth) continue;
    const file = path.join(ROOT, entry.file);
    if (!existsSync(file)) continue;
    const data = await readJSON(file);
    out.push({
      month_id: data.month_id,
      technique: {
        name_ko: data.technique?.name_ko,
        name_en: data.technique?.name_en,
        category: data.technique?.category,
        monthly_goal: data.technique?.monthly_goal,
        key_concepts: data.technique?.key_concepts
      },
      weeks: (data.weeks || []).map((w) => ({ week_number: w.week_number, stage: w.curriculum_stage, subtopic: w.subtopic }))
    });
  }
  return out.sort((a, b) => String(a.month_id).localeCompare(String(b.month_id)));
}


/** data/roadmaps/*.json 에서 대상 월 항목을 찾습니다. 없으면 null (모델이 기술을 고르는 기존 방식). */
function roadmapSubtopic(roadmap, week) {
  const hit = (roadmap?.weeks || []).find((w) => Number(w.week) === Number(week));
  return hit && nonEmpty(hit.subtopic) ? hit.subtopic.trim() : '';
}

async function loadRoadmapEntry(targetMonth) {
  const dir = path.join(ROOT, 'data', 'roadmaps');
  if (!existsSync(dir)) return null;
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.json') && !f.startsWith('local-') && !f.startsWith('next-quarter')).sort();
  for (const file of files) {
    let data;
    try { data = await readJSON(path.join(dir, file)); } catch { continue; }
    const months = Array.isArray(data?.months) ? data.months : [];
    const hit = months.find((m) => m && m.month === targetMonth && nonEmpty(m.name_en) && nonEmpty(m.name_ko));
    if (hit) return { ...hit, roadmap_file: 'data/roadmaps/' + file, roadmap_title: data.title || '' };
  }
  return null;
}

async function createMonthSkeleton(targetMonth, index, options = {}) {

  const config = existsSync(path.join(ROOT, 'data', 'config.json')) ? await readJSON(path.join(ROOT, 'data', 'config.json')) : {};
  const profile = config.profile || {};
  const previous = await previousMonths(index, targetMonth);
  const roadmap = await loadRoadmapEntry(targetMonth);
  if (roadmap) console.error('로드맵 적용: ' + roadmap.roadmap_file + ' · ' + targetMonth + ' · ' + roadmap.name_ko + ' (' + roadmap.name_en + ')');
  const membershipVideos = await collectMembershipVideos();
  console.error(`멤버십 재생목록 영상 후보 ${membershipVideos.length}개 확인`);

  const system = `${MONTH_SKELETON_SYSTEM}

` + `당신은 도복(Gi)과 노기(No-Gi)를 함께 다루는 주짓수 월간 커리큘럼 설계자입니다.
학습자가 한 달 동안 연습할 기술 1개를 고르고, 4주 커리큘럼의 뼈대와 월말 셀프 테스트를 만듭니다.

규칙:
- 반드시 JSON 객체만 출력합니다. 설명, 마크다운, 코드 펜스는 쓰지 않습니다.
- 이전 달 기술(previous_months) 다음에 이어지는 논리적인 기술을 고르세요. 이미 다룬 기술과 같은 기술을 다시 고르지 마세요. 선택 이유(selection_rationale)에 이전 달 기술과의 연결을 구체적으로 쓰세요.
- 학습자 수준·복장·막히는 부분(profile)에 맞추세요.
- 도복(Gi)과 노기(No-Gi) 모두에서 연습할 수 있는 하나의 기술만 고르세요. 학습자의 주 가드는 하프가드이며, 하프가드에서 클로즈드 가드·싱글 레그 X·Z가드·X가드로 이어지는 연결을 중심으로 합니다.
- name_ko에는 영문을 섞지 않은 짧은 한국어 기술명을, name_en에는 짧고 널리 쓰이는 영어 기술명을 쓰세요(예: Leg Drag). 두 이름 모두 영상 검색에 사용됩니다.
- 각 weeks 항목의 membership_video_ids에는 membership_candidates 중 그 주 주제와 실제로 관련된 회원 전용 영상의 video_id를 0~2개 넣으세요. 없으면 빈 배열로 두세요.
${teachingStyleRules}
- weeks는 정확히 4개이며 week_number 1~4, 순서는 1주차 베이직 / 2주차 디테일 / 3주차 심화 / 4주차 연습 및 롤링입니다.
- membership_core_video_id는 membership_candidates 목록에 있는 video_id 중에서만 고르세요. 이번 달 기술의 핵심 원리를 다루는 회원 전용 강의가 있으면 그 영상을 고르고 exact_match를 true로, 가까운 강의뿐이면 false로 쓰세요. 관련된 강의가 전혀 없으면 null로 두세요. 목록에 없는 ID를 만들지 마세요.

출력 스키마:
{
  "technique": {
    "name_ko": "한국어 기술명",
    "name_en": "English technique name (검색에 쓰이므로 널리 쓰이는 영어 기술명)",
    "category": "예: 가드 패스",
    "target_level": "예: Blue 0 · Gi/No-Gi",
    "selection_rationale": "선택 이유 3~5문장",
    "monthly_goal": "한 달 목표 1~2문장, 측정 가능한 기준 포함",
    "key_concepts": ["핵심 개념 4개 — 구체적인 신체 동작과 이유"],
    "nogi_note": "노기에서 같은 원리를 구현하는 방법 1~2문장"
  },
  "weeks": [
    {"week_number": 1, "subtopic": "이번 주 세부 주제", "tags": ["태그 4~5개"], "planned_focus": ["이번 주 학습 초점 2~3개"], "membership_video_ids": ["후보 목록의 video_id"]}
  ],
  "self_test": {
    "title": "블루벨트 통과 기준 · M월 기술명",
    "criteria": [{"id": "영문-케밥-id", "mode": "gi 또는 nogi 또는 both", "text": "측정 가능한 통과 기준"}]
  },
  "membership_core_video_id": "후보 목록의 video_id 또는 null",
  "membership_exact_match": true,
  "membership_why": "이 회원 전용 강의가 이번 달 기술의 어떤 원리를 보여주는지 1~2문장"
}`;

  const roadmapRule = roadmap ? [
'',
'로드맵 고정 규칙 (roadmap 항목이 있으면 아래가 우선합니다):',
'- 이번 달 기술은 roadmap.name_ko / roadmap.name_en / roadmap.category로 이미 정해져 있습니다. 다른 기술을 고르지 말고 그대로 쓰세요.',
'- weeks의 각 subtopic은 roadmap.weeks의 같은 주차 subtopic을 그대로 쓰세요.',
'- selection_rationale은 roadmap.why_now를 바탕으로, 이전 달과의 연결이 드러나게 쓰세요.',
'- key_concepts는 roadmap.key_concepts의 내용을 바탕으로 구체적인 동작과 이유로 다듬고, nogi_note는 roadmap.nogi_note를 바탕으로 쓰세요.',
'- 학습자는 블루벨트 0그랄이며 도복과 노기를 병행합니다.'].join(String.fromCharCode(10)) : '';

  const user = JSON.stringify({
    target_month: targetMonth,
    ...(roadmap ? { roadmap: {
      name_ko: roadmap.name_ko,
      name_en: roadmap.name_en,
      category: roadmap.category,
      why_now: roadmap.why_now,
      key_concepts: roadmap.key_concepts,
      gi_note: roadmap.gi_note,
      nogi_note: roadmap.nogi_note,
      weeks: roadmap.weeks,
      search_terms: roadmap.search_terms || []
    } } : {}),
    profile: {
      current_belt: profile.current_belt,
      current_stripes: profile.current_stripes,
      gi_preference: profile.gi_preference,
      focus_area: profile.focus_area,
      blocked_area: profile.latest_diagnostic?.blocked_area,
      sparring_style: profile.sparring_style,
      notes: profile.latest_diagnostic?.notes
    },
    curriculum_stages: curriculumStages,
    previous_months: previous,
    membership_candidates: membershipVideos.map((v) => ({ video_id: v.video_id, title: v.title, playlist: v.playlist_title }))
  });

  const skeletonMessages = [
    { role: 'system', content: system + '\n' + roadmapRule },
    { role: 'user', content: `다음 정보로 ${targetMonth} 월간 커리큘럼 뼈대를 만들어 주세요.\n\n${user}` }
  ];
  if (options.previewOnly) return { messages: skeletonMessages, roadmap };
  const { content, model } = await chat(skeletonMessages);
  const result = extractJSON(content);
  const t = result.technique || {};
  for (const key of ['name_ko', 'name_en', 'category', 'target_level', 'selection_rationale', 'monthly_goal']) {
    if (!nonEmpty(t[key])) throw new Error(`월간 뼈대 technique.${key}가 비어 있습니다.`);
  }
  const keyConcepts = (Array.isArray(t.key_concepts) ? t.key_concepts : []).filter(nonEmpty).map((s) => s.trim());
  if (keyConcepts.length < 3) throw new Error('월간 뼈대 key_concepts가 3개 미만입니다.');
  const weeksIn = Array.isArray(result.weeks) ? result.weeks : [];
  if (weeksIn.length !== 4) throw new Error(`월간 뼈대 weeks는 4개여야 합니다. (${weeksIn.length}개)`);

  if (roadmap) {
    // 기술명·분류는 로드맵 값으로 고정합니다. 모델이 다른 이름을 써도 덮어씁니다.
    if (nonEmpty(t.name_en) && t.name_en.trim().toLowerCase() !== roadmap.name_en.toLowerCase()) {
      console.error('모델이 쓴 기술명 "' + t.name_en + '" 대신 로드맵 기술명 "' + roadmap.name_en + '"을 사용합니다.');
    }
    t.name_ko = roadmap.name_ko;
    t.name_en = roadmap.name_en;
    if (nonEmpty(roadmap.category)) t.category = roadmap.category;
  }

  const technique = {
    name_ko: t.name_ko.trim(),
    name_en: t.name_en.trim(),
    category: t.category.trim(),
    target_level: t.target_level.trim(),
    selection_rationale: t.selection_rationale.trim(),
    monthly_goal: t.monthly_goal.trim(),
    key_concepts: keyConcepts,
    ...(nonEmpty(t.nogi_note) ? { nogi_note: t.nogi_note.trim() } : {}),
    ...(roadmap ? {
      roadmap: {
        file: roadmap.roadmap_file,
        month: roadmap.month,
        why_now: roadmap.why_now || '',
        search_terms: Array.isArray(roadmap.search_terms) ? roadmap.search_terms : [],
        match_terms: Array.isArray(roadmap.match_terms) ? roadmap.match_terms : []
      }
    } : {})
  };

  let chosenId = nonEmpty(result.membership_core_video_id) ? result.membership_core_video_id.trim() : null;
  let chosen = chosenId ? membershipVideos.find((v) => v.video_id === chosenId) : null;
  if (chosenId && !chosen) console.error('멤버십 핵심 영상 후보에 없는 ID라 제외합니다: ' + chosenId);
  const earlierMembers = earlierMembershipUses(targetMonth);
  const memberTerms = techniqueTerms(technique, roadmap?.weeks || []);
  const unusedMembers = membershipVideos.filter((v) => !earlierMembers.has(v.video_id));
  const bestUnusedMember = (terms, exclude = new Set()) => unusedMembers
    .filter((v) => !exclude.has(v.video_id))
    .map((v) => ({ v, score: membershipTitleScore(v.title, terms) }))
    .sort((a, b) => b.score - a.score)[0] || null;
  if (chosen && earlierMembers.has(chosen.video_id)) {
    const alt = bestUnusedMember(memberTerms);
    console.error('멤버십 핵심 영상 ' + chosen.video_id + ' 은 이전 달(' + earlierMembers.get(chosen.video_id).join(', ') + ')에 사용되어 제외합니다.');
    if (alt && alt.score > 0) {
      chosen = alt.v;
      chosenId = alt.v.video_id;
      result.membership_exact_match = true;
      result.membership_why = '이전 달에 쓰지 않은 회원 전용 강의 중 제목이 이번 달 기술과 가장 잘 맞는 영상입니다: ' + alt.v.title;
      console.error('대체 멤버십 핵심 영상: ' + alt.v.video_id + ' ' + alt.v.title);
    } else {
      chosen = null;
      chosenId = null;
      console.error('이전 달에 쓰지 않았고 제목이 맞는 멤버십 영상이 없어 월 핵심 멤버십 영상을 비웁니다.');
    }
  }

  if (chosen) {
    const verified = await verifyVideo(chosen.video_id);
    if (verified) {
      const related = [];
      const config2 = await readJSON(path.join(ROOT, 'data', 'config.json'));
      for (const ch of normalizeLearningChannels(config2.learning_channels).paid_memberships) {
        for (const pl of ch.membership_playlists || []) {
          if (/패스|탑|pass|top/i.test(pl.title) && pl.url !== chosen.playlist_url) related.push({ title: pl.title, url: pl.url });
        }
      }
      technique.membership_core_video = {
        video_id: chosen.video_id,
        title: verified.title,
        title_ko: `${verified.title.replace(/^\[[^\]]*\]\s*/, '')} (${chosen.channel} 회원 전용)`,
        channel: chosen.channel,
        url: `https://www.youtube.com/watch?v=${chosen.video_id}`,
        playlist_title: chosen.playlist_title,
        playlist_url: chosen.playlist_url,
        is_membership: true,
        exact_match: result.membership_exact_match !== false,
        membership_note: `가입한 ${chosen.channel} 유료 멤버십 전용 핵심 원리 강의입니다. 멤버십 계정이 로그인된 YouTube 앱·웹에서 열어 시청하세요.`,
        why: nonEmpty(result.membership_why) ? result.membership_why.trim() : `${technique.name_ko}의 핵심 원리를 다루는 회원 전용 강의입니다.`,
        related_playlists: [{ title: chosen.playlist_title, url: chosen.playlist_url }, ...related].slice(0, 3)
      };
    } else {
      console.error(`멤버십 핵심 영상 oEmbed 확인 실패라 제외합니다: ${chosen.video_id}`);
    }
  }

  const weeks = await Promise.all(curriculumStages.map(async (stage, i) => {
    const w = weeksIn.find((item) => Number(item?.week_number) === stage.week) || weeksIn[i] || {};
    const tags = (Array.isArray(w.tags) ? w.tags : []).filter(nonEmpty).map((s) => s.trim());
    const focus = (Array.isArray(w.planned_focus) ? w.planned_focus : []).filter(nonEmpty).map((s) => s.trim());
    const weekMembership = [];
    const wantedIds = (Array.isArray(w.membership_video_ids) ? w.membership_video_ids : []).slice(0, 2);
    const keptIds = [];
    for (const id of wantedIds) {
      if (earlierMembers.has(id)) {
        console.error(stage.week + '주차 멤버십 후보 ' + id + ' 은 이전 달(' + earlierMembers.get(id).join(', ') + ')에 사용되어 제외합니다.');
        continue;
      }
      keptIds.push(id);
    }
    if (!keptIds.length && wantedIds.length) {
      const taken = new Set([chosenId].filter(Boolean));
      const alt = bestUnusedMember([...memberTerms, ...(nonEmpty(w.subtopic) ? [w.subtopic] : []), roadmapSubtopic(roadmap, stage.week)].filter(Boolean), taken);
      if (alt && alt.score > 0) {
        keptIds.push(alt.v.video_id);
        console.error(stage.week + '주차 대체 멤버십 후보: ' + alt.v.video_id + ' ' + alt.v.title);
      }
    }
    for (const id of keptIds) {
      const candidate = membershipVideos.find((v) => v.video_id === id);
      if (!candidate || weekMembership.some((v) => v.video_id === id)) continue;
      const verified = await verifyVideo(id);
      if (!verified) continue;
      weekMembership.push({
        video_id: id,
        title: verified.title,
        channel: candidate.channel,
        url: 'https://www.youtube.com/watch?v=' + id,
        playlist_title: candidate.playlist_title,
        playlist_url: candidate.playlist_url,
        is_membership: true,
        exact_match: true
      });
    }
    return {
      week_number: stage.week,
      curriculum_stage: stage.stage,
      label: stage.label,
      date_range: weekDateRange(targetMonth, stage.week),
      subtopic: roadmapSubtopic(roadmap, stage.week) || (nonEmpty(w.subtopic) ? w.subtopic.trim() : `${technique.name_ko} ${stage.focus}`),
      status: 'planned',
      tags: tags.length ? tags : [stage.stage, technique.category],
      planned_focus: focus.length ? focus : [stage.focus],
      membership_candidates: weekMembership
    };
  }));

  const criteria = (Array.isArray(result.self_test?.criteria) ? result.self_test.criteria : [])
    .filter((c) => nonEmpty(c?.text))
    .map((c, i) => ({
      id: nonEmpty(c.id) ? c.id.trim() : `criterion-${i + 1}`,
      mode: ['gi', 'nogi', 'both'].includes(c.mode) ? c.mode : 'both',
      text: c.text.trim()
    }));

  if (!criteria.length) throw new Error('월간 뼈대 self_test.criteria가 비어 있습니다.');

  const month = {
    month_id: targetMonth,
    updated_at: new Date().toISOString(),
    technique,
    weeks,
    ...(criteria.length ? {
      self_test: {
        title: nonEmpty(result.self_test?.title) ? result.self_test.title.trim() : `월말 셀프 테스트 · ${technique.name_ko}`,
        criteria
      }
    } : {})
  };
  console.log(`월간 뼈대 생성: ${targetMonth} · ${technique.name_ko} (${technique.name_en}) · 모델 ${model}`);
  return month;
}

function indexEntry(month) {
  const [year, m] = month.month_id.split('-').map(Number);
  return {
    id: month.month_id,
    label: `${year}년 ${m}월`,
    technique_ko: month.technique.name_ko,
    technique_en: month.technique.name_en,
    category: month.technique.category,
    level_tag: month.technique.target_level,
    file: `data/months/${month.month_id}.json`
  };
}

/** Keep index.json in sync: register the month and default to the current Seoul month when it exists. */
async function syncIndex(targetMonth) {
  const index = await readJSON(INDEX_PATH);
  const before = JSON.stringify(index);
  const file = path.join(ROOT, 'data', 'months', `${targetMonth}.json`);
  if (existsSync(file) && !(index.months || []).some((m) => m.id === targetMonth)) {
    index.months.push(indexEntry(await readJSON(file)));
    index.months.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  }
  const entry = (index.months || []).find((m) => m.id === targetMonth);
  if (entry && existsSync(file)) {
    const fresh = indexEntry(await readJSON(file));
    Object.assign(entry, fresh);
  }
  const current = seoulToday().ym;
  if ((index.months || []).some((m) => m.id === current)) index.default_month = current;
  if (JSON.stringify(index) !== before) {
    await writeJSON(INDEX_PATH, index);
    console.log(`index.json 갱신: ${index.months.map((m) => m.id).join(', ')} · default_month=${index.default_month}`);
  }
}

function publishedCount(month) {
  return (month.weeks || []).filter((w) => w.status === 'published').length;
}

/** 주차마다 저장하고 올립니다. 중간에 멈춰도 다음 실행은 공개된 주차를 건너뛰고 이어갑니다.
 *  다른 주차 실행이 동시에 같은 월 JSON을 올려도, 원격 최신본 위에 이번 주차만 다시 얹어 서로의 결과를 지우지 않습니다. */
const pushedWeeks = [];
function snapshotGenerated(monthId) {
  const dir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'bjj-week-snap-'));
  fsSync.mkdirSync(path.join(dir, 'data', 'months'), { recursive: true });
  fsSync.copyFileSync(path.join(ROOT, 'data', 'months', monthId + '.json'), path.join(dir, 'data', 'months', monthId + '.json'));
  const inputs = path.join(ROOT, 'data', 'inputs', monthId);
  if (existsSync(inputs)) fsSync.cpSync(inputs, path.join(dir, 'data', 'inputs', monthId), { recursive: true });
  return dir;
}
function commitWeek(monthId, weekNumber) {
  if (process.env.BJJ_COMMIT_EACH_WEEK !== '1') {
    console.log(weekNumber + '주차 저장됨 (주차별 커밋은 BJJ_COMMIT_EACH_WEEK=1일 때 실행)');
    return;
  }
  const git = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const snapshot = snapshotGenerated(monthId);
  pushedWeeks.push(String(weekNumber));
  try {
    try { git(['config', 'user.name']); } catch { git(['config', 'user.name', 'github-actions[bot]']); git(['config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com']); }
    const branch = process.env.GITHUB_REF_NAME || git(['rev-parse', '--abbrev-ref', 'HEAD']).trim();
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      git(['fetch', '-q', 'origin', branch]);
      // 원격 최신본 위에 이번 실행이 지금까지 만든 주차만 다시 얹습니다.
      execFileSync(process.execPath, ['scripts/merge-week-into-remote.mjs', '--month', monthId, '--week', pushedWeeks.join(','), '--snapshot', snapshot], { cwd: ROOT, stdio: 'inherit' });
      git(['add', 'data/months/' + monthId + '.json', 'data/months/index.json', 'data/inputs/' + monthId]);
      if (git(['diff', '--cached', '--name-only']).trim()) git(['commit', '-q', '-m', 'Generate ' + monthId + ' week ' + weekNumber]);
      try {
        git(['push', 'origin', 'HEAD:' + branch]);
        console.log(weekNumber + '주차 커밋·푸시 완료' + (attempt > 1 ? ' (재시도 ' + attempt + '회째)' : ''));
        return;
      } catch (error) {
        console.error(weekNumber + '주차 푸시 재시도 ' + attempt + ': ' + String(error.stderr || error.message).slice(0, 200));
        execFileSync('sleep', [String(3 * attempt)]);
      }
    }
    console.error(weekNumber + '주차 커밋 경고: 여러 번 시도했지만 푸시하지 못했습니다.');
  } catch (error) {
    console.error(weekNumber + '주차 커밋 경고: ' + error.message);
  }
}

async function main() {
  loadEnv();
  const args = parseArgs(process.argv);
  const targetMonth = args.month || getNextSeoulMonth();
  if (!/^\d{4}-\d{2}$/.test(targetMonth)) {
    throw new Error(`--month는 YYYY-MM 형식이어야 합니다: ${targetMonth}`);
  }

  if (args.promptPreview) {
    const index = await readJSON(INDEX_PATH);
    const preview = await createMonthSkeleton(targetMonth, index, { previewOnly: true });
    const chars = preview.messages.reduce((n, m) => n + m.content.length, 0);
    process.stdout.write(JSON.stringify({
      target_month: targetMonth,
      roadmap_applied: Boolean(preview.roadmap),
      roadmap_technique: preview.roadmap ? { name_ko: preview.roadmap.name_ko, name_en: preview.roadmap.name_en, weeks: preview.roadmap.weeks } : null,
      prompt_chars: chars,
      messages: preview.messages
    }, null, 2) + String.fromCharCode(10));
    return;
  }

  const monthPath = path.join(ROOT, 'data', 'months', `${targetMonth}.json`);
  let monthData = existsSync(monthPath) ? await readJSON(monthPath) : null;

  if (!monthData) {
    console.log(`대상 월 파일(data/months/${targetMonth}.json)이 없습니다. OpenCode Go 모델로 월간 뼈대(기술 선정·4주 계획)를 먼저 만듭니다.`);
    if (args.dryRun) {
      console.log(`[dry-run] ${targetMonth} 뼈대 생성 → 1~4주차 탐색·생성 → index.json 등록`);
      return;
    }
    const index = await readJSON(INDEX_PATH);
    monthData = await createMonthSkeleton(targetMonth, index);
    await writeJSON(monthPath, monthData);
    await syncIndex(targetMonth);
  }

  if (args.skeletonOnly) {
    await syncIndex(targetMonth);
    console.log(targetMonth + ' 월간 뼈대만 준비했습니다 (주차 생성 없음). 기술: ' + monthData.technique?.name_ko);
    return;
  }

  const phase = String(args.phase || 'all');
  if (!['all', 'select', 'draft'].includes(phase)) throw new Error('--phase는 select, draft, all 중 하나여야 합니다: ' + phase);
  const onlyWeek = args.week ? Number(args.week) : null;
  const targetWeeks = (monthData.weeks || []).filter((w) => (args.force || w.status === 'planned') && (!onlyWeek || Number(w.week_number) === onlyWeek));
  const committedInput = (wNum) => path.join(ROOT, 'data', 'inputs', targetMonth, 'week-' + wNum + '.json');

  if (phase === 'select') {
    console.log('=== ' + targetMonth + ' Phase A: 월간 뼈대와 주차별 영상 선정만 저장합니다 (초안 생성 없음) ===');
    for (const week of targetWeeks) {
      const wNum = String(week.week_number);
      const dest = committedInput(wNum);
      if (existsSync(dest) && !args.force) {
        console.log(wNum + '주차 선정 파일이 이미 있어 유지합니다: data/inputs/' + targetMonth + '/week-' + wNum + '.json');
        continue;
      }
      const inputRel = 'scripts/inputs/' + targetMonth + '-w' + wNum + '.json';
      console.log('\n--- [' + targetMonth + ' ' + wNum + '주차] 영상·원문 탐색 ---');
      if (args.dryRun) continue;
      runNode('scripts/discover-week-input.mjs', ['--month', targetMonth, '--week', wNum, '--output', inputRel, ...(args.force ? ['--force'] : [])]);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.copyFile(path.join(ROOT, inputRel), dest);
      console.log(wNum + '주차 선정 저장: data/inputs/' + targetMonth + '/week-' + wNum + '.json');
      commitWeek(targetMonth, wNum);
    }
    if (!args.dryRun) await syncIndex(targetMonth);
    console.log('Phase A 완료: ' + targetMonth + ' · 기술 ' + monthData.technique?.name_ko + ' · 다음 단계는 박스에서 자막을 받은 뒤 Phase B(초안)입니다.');
    return;
  }

  if (phase === 'draft') {
    console.log('=== ' + targetMonth + ' Phase B: 저장된 선정과 커밋된 자막으로 초안을 만듭니다 ===');
  }
  if (!targetWeeks.length) {
    console.log(`${targetMonth}은 생성할 예정 주차가 없습니다. (--force로 재생성 가능)`);
  } else {
    console.log(`=== ${targetMonth} 월간 4주 일괄 생성 시작 (멤버십 핵심 원리 · 브리핑 쇼츠 · 머릿속 그림 포함) — (모델: ${process.env.OPENCODE_GO_MODEL || DEFAULT_MODEL} · 대상: ${targetWeeks.map((w) => w.week_number + '주차').join(', ')}) ===`);
    for (const week of targetWeeks) {
      const wNum = String(week.week_number);
      const inputRel = `scripts/inputs/${targetMonth}-w${wNum}.json`;
      console.log(`\n--- [${targetMonth} ${wNum}주차] 영상·원문 탐색 ---`);
      if (args.dryRun) {
        console.log(`[dry-run] discover-week-input.mjs --month ${targetMonth} --week ${wNum} --output ${inputRel}`);
        console.log(`[dry-run] generate-week.mjs --month ${targetMonth} --week ${wNum}`);
        continue;
      }
      const saved = committedInput(wNum);
      if (phase === 'draft' && existsSync(saved)) {
        await fs.mkdir(path.dirname(path.join(ROOT, inputRel)), { recursive: true });
        await fs.copyFile(saved, path.join(ROOT, inputRel));
        console.log(wNum + '주차 Phase A 선정 파일을 사용합니다: data/inputs/' + targetMonth + '/week-' + wNum + '.json');
      } else {
        if (phase === 'draft') console.log(wNum + '주차 선정 파일이 없어 지금 탐색합니다.');
        runNode('scripts/discover-week-input.mjs', ['--month', targetMonth, '--week', wNum, '--output', inputRel, ...(args.force ? ['--force'] : [])]);
      }
      console.log('--- [' + targetMonth + ' ' + wNum + '주차] 학습 노트·브리핑·근력 루틴 생성 ---');
      runNode('scripts/generate-week.mjs', ['--month', targetMonth, '--week', wNum, '--input', inputRel]);
      commitWeek(targetMonth, wNum);
    }
  }

  if (args.dryRun) return;

  await syncIndex(targetMonth);
  console.log('\n=== 전체 데이터 검증 실행 ===');
  runNode('scripts/validate-data.mjs', []);

  const finalMonth = await readJSON(monthPath);
  const published = publishedCount(finalMonth);
  const total = (finalMonth.weeks || []).length;
  if (onlyWeek && args.phase === 'draft') {
    const mine = (finalMonth.weeks || []).find((w) => Number(w.week_number) === onlyWeek);
    if (!mine || mine.status !== 'published') throw new Error(targetMonth + ' ' + onlyWeek + '주차 생성이 완료되지 않았습니다.');
    console.log('\n완료: ' + targetMonth + ' ' + onlyWeek + '주차 생성 완료 (공개 ' + published + '주 / 전체 ' + total + '주) · 기술: ' + finalMonth.technique?.name_ko);
    return;
  }
  if (total < 4 || published < 4) {
    throw new Error(`${targetMonth} 생성이 완료되지 않았습니다: 공개 ${published}주 / 전체 ${total}주 (4주 공개 필요)`);
  }
  console.log(`\n완료: ${targetMonth} 월간 일괄 생성 완료 — 공개 ${published}주 · 기술: ${finalMonth.technique?.name_ko}`);
}

main().catch((error) => {
  console.error('월간 일괄 생성 실패:', error.message);
  process.exit(1);
});

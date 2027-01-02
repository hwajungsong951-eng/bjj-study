// 영상 자막·설명으로 이번 주 기술 디테일이 실제로 나오는지 확인합니다.
// 제목만 맞는 영상은 내용 일치로 보지 않습니다.
import fs from 'node:fs';
import path from 'node:path';

const CONCEPTS = [
  ['shin', /정강이/, /\bshins?\b/i],
  ['toe', /발가락/, /\btoes?\b/i],
  ['heel', /뒤꿈치/, /\bheels?\b/i],
  ['knee_shield', /니\s*쉴드|무릎\s*쉴드|니쉴드/, /knee[\s-]*shield|\bshield\b/i],
  ['windshield', /윈드실드|와이퍼/, /windshield|wiper/i],
  ['hip', /골반|엉덩이/, /\bhips?\b/i],
  ['underhook', /언더훅/, /under[\s-]*hook/i],
  ['elbow', /팔꿈치/, /\belbows?\b/i],
  ['chest', /가슴/, /\bchest\b/i],
  ['side_control', /사이드\s*컨트롤/, /side control/i],
  ['calf', /종아리/, /\bcalf|\bcalves\b/i],
  ['armpit', /겨드랑이/, /armpit/i],
  ['outside', /바깥/, /outside|to the side|off to the side/i],
  ['weight', /체중/, /\bweight\b|weighting|waiting my heel/i],
  ['flatten', /눕히|평평|납작/, /flatten|flat on|back is flat/i],
  ['seated', /앉은|앉아/, /seated|sitting/i],
  ['pants', /바지|주머니/, /\bpants?\b|pocket/i],
  ['reverse_grip', /거꾸로/, /reverse|upside down/i],
  ['north_south', /노스사우스/, /north[\s-]*south/i],
  ['back_take', /백을|백 테이크|등을 돌리|백으로/, /\bback\b/i],
  ['mount', /마운트/, /\bmount\b/i],
  ['head', /머리/, /\bhead\b/i],
  ['knee', /무릎/, /\bknees?\b/i],
  ['thigh', /허벅지|무릎\s*안쪽/, /\bthighs?\b|inside of his knees/i],
  ['pin', /고정/, /\bpins?\b|\bpinned\b|stuck|anchor/i],
  ['foot', /발을|발이|발로|발은/, /\bfoot\b|\bfeet\b/i],
  ['frame', /프레임/, /\bframes?\b|framing/i],
  ['grip', /그립/, /\bgrips?\b/i],
  ['step', /스텝|비켜/, /\bstep/i],
  ['smash', /스매[쉬시]/, /smash/i],
  ['drag', /레그\s*드래그|드래그/, /leg drag|\bdrag/i],
  ['half_guard', /하프\s*가드/, /half guard/i],
  ['hook', /훅/, /\bhooks?\b/i],
  ['shoulder', /어깨/, /shoulder/i],
  ['collar', /깃|칼라/, /collar|lapel/i],
  ['gooseneck', /구스넥/, /goose\s*neck|gooseneck/i]
];

const GENERIC = new Set(['smash', 'drag', 'grip', 'knee', 'foot']);

export function conceptsIn(text) {
  const value = String(text || '');
  return CONCEPTS.filter(([, ko, en]) => ko.test(value) || en.test(value)).map(([id]) => id);
}

export function parseTranscript(text) {
  const lines = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const m = raw.match(/^\[(\d{1,2}):(\d{2})(?::(\d{2}))?\]\s*(.*)$/);
    if (!m) continue;
    const seconds = m[3] != null
      ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])
      : Number(m[1]) * 60 + Number(m[2]);
    lines.push({ seconds, text: m[4] });
  }
  return lines;
}

export function readTranscriptFile(root, videoId) {
  const file = path.join(root, 'data', 'transcripts', videoId + '.txt');
  if (!fs.existsSync(file)) return null;
  const lines = parseTranscript(fs.readFileSync(file, 'utf8'));
  return lines.length ? lines : null;
}

function lineConcepts(line) {
  return new Set(conceptsIn(line.text));
}

// 원리 하나에 대해 자막에서 그 디테일이 나오는 시작 시간을 찾습니다.
export function findPrincipleMoment(principleText, lines) {
  const wanted = conceptsIn(principleText);
  const specific = wanted.filter((id) => !GENERIC.has(id));
  const need = specific.length ? specific : wanted;
  if (!need.length || !lines?.length) return { ok: false, score: 0, start: 0, matched: [] };
  let best = { ok: false, score: 0, start: 0, matched: [] };
  for (let i = 0; i < lines.length; i += 1) {
    const window = [lines[i], lines[i + 1]].filter(Boolean);
    const found = new Set();
    for (const line of window) for (const id of lineConcepts(line)) found.add(id);
    const matched = need.filter((id) => found.has(id));
    const score = matched.length / need.length;
    if (score > best.score) best = { ok: false, score, start: lines[i].seconds, matched };
  }
  const specificHits = best.matched.filter((id) => !GENERIC.has(id)).length;
  best.ok = best.score >= 0.5 && (specific.length === 0 ? best.matched.length >= 1 : specificHits >= 1);
  return best;
}

export function coverageOf(requiredText, lines) {
  const wanted = conceptsIn(requiredText);
  if (!wanted.length || !lines?.length) return { score: 0, matched: [], wanted };
  const found = new Set();
  for (const line of lines) for (const id of lineConcepts(line)) found.add(id);
  const matched = wanted.filter((id) => found.has(id));
  return { score: matched.length / wanted.length, matched, wanted };
}

function descriptionText(video) {
  return [video?.description_snippet, ...(video?.timestamps || []).map((t) => t.label)].filter(Boolean).join(' ');
}

// Phase A: 설명·챕터로 이번 주 부제목 디테일 포함 여부를 점수화합니다. 제목은 점수에 넣지 않습니다.
export function descriptionCoverage(video, requiredText) {
  const desc = descriptionText(video);
  if (!desc.trim()) return { score: 0, hasDescription: false, matched: [] };
  const cov = coverageOf(requiredText, [{ seconds: 0, text: desc }]);
  return { score: cov.score, hasDescription: true, matched: cov.matched };
}

function metaFrom(video) {
  return {
    video_id: video.video_id,
    title: video.title || video.title_ko || '',
    title_ko: video.title_ko || video.title || '',
    channel: video.channel || '',
    url: video.url || ('https://www.youtube.com/watch?v=' + video.video_id),
    ...(video.is_membership ? { is_membership: true } : {})
  };
}

export function alignPrincipleCards(week, root) {
  const summary = week?.ai_summary;
  if (!summary || !Array.isArray(summary.core_principles) || !Array.isArray(summary.principle_videos)) return [];
  const main = (week.videos || []).find((v) => v.role === 'main' || v.is_primary) || week.videos?.[0];
  const pool = [];
  const seen = new Set();
  const add = (video, role) => {
    if (!video?.video_id || seen.has(video.video_id) || video.is_membership) return;
    seen.add(video.video_id);
    pool.push({ video, role, lines: readTranscriptFile(root, video.video_id) });
  };
  add(main, 'main');
  for (const video of week.videos || []) add(video, 'reference');
  for (const video of summary.principle_videos) add(video, 'principle');

  const notes = [];
  summary.principle_videos = summary.principle_videos.map((card, index) => {
    const principle = summary.core_principles[index] || '';
    const current = pool.find((item) => item.video === card || item.video.video_id === card.video_id);
    const currentMoment = current?.lines ? findPrincipleMoment(principle, current.lines) : null;
    let chosen = null;
    if (currentMoment?.ok && !card.is_membership) {
      chosen = { item: current, moment: currentMoment, action: 'kept' };
    } else {
      const ranked = pool
        .filter((item) => item.lines)
        .map((item) => ({ item, moment: findPrincipleMoment(principle, item.lines) }))
        .filter((row) => row.moment.ok)
        .sort((a, b) => (b.moment.score - a.moment.score) || ((a.item.role === 'main' ? 0 : 1) - (b.item.role === 'main' ? 0 : 1)));
      const ref = ranked.find((row) => row.item.role !== 'main') || ranked[0];
      if (ref && ref.item.role !== 'main' && ref.moment.score >= 0.5) chosen = { ...ref, action: 'swapped' };
      else {
        const mainItem = pool.find((item) => item.role === 'main');
        const mainMoment = mainItem?.lines ? findPrincipleMoment(principle, mainItem.lines) : null;
        if (mainItem && mainMoment?.ok) chosen = { item: mainItem, moment: mainMoment, action: 'main' };
        else if (mainItem) chosen = { item: mainItem, moment: { start: 0, score: mainMoment?.score || 0 }, action: 'main-review', review: true };
      }
    }
    if (!chosen) {
      notes.push({ index: index + 1, action: 'review', reason: '자막으로 원리를 확인하지 못했습니다.' });
      return { ...card, transcript_review: true };
    }
    const src = chosen.item.video;
    const next = {
      ...card,
      ...metaFrom(src),
      id: card.id,
      start: Math.max(0, Math.floor(chosen.moment.start || 0)),
      tags: card.tags,
      shows_ko: chosen.review
        ? '자막으로 이 원리가 나오는 장면을 확인하지 못했습니다. 메인 영상에서 직접 확인하세요.'
        : '이 영상 자막에서 이 원리의 동작을 설명하는 장면입니다.',
      content_match: chosen.action,
      ...(chosen.review || !current?.lines ? { transcript_review: Boolean(chosen.review || !current?.lines) } : {})
    };
    if (!next.transcript_review) delete next.transcript_review;
    notes.push({ index: index + 1, action: chosen.action, video_id: next.video_id, start: next.start, score: Number((chosen.moment.score || 0).toFixed(2)) });
    return next;
  });
  return notes;
}

export function reviewWeekSelection(week, root, requiredText) {
  const report = [];
  const videos = [
    ...(week.videos || []).map((v) => ({ video: v, role: v.role === 'main' || v.is_primary ? 'main' : 'reference' })),
    ...(week.ai_summary?.principle_videos || []).map((v) => ({ video: v, role: 'principle' })),
    ...(week.mat_briefing?.shorts || []).map((v) => ({ video: v, role: 'short' }))
  ];
  const seen = new Set();
  for (const { video, role } of videos) {
    const key = role + ':' + video.video_id;
    if (!video?.video_id || seen.has(key)) continue;
    seen.add(key);
    const lines = video.is_membership ? null : readTranscriptFile(root, video.video_id);
    if (!lines) {
      video.transcript_review = true;
      report.push({ role, video_id: video.video_id, status: 'no-transcript', note: '자막 없음 — 제목만 믿지 말고 검토' });
      continue;
    }
    const cov = coverageOf(requiredText || week.subtopic || '', lines);
    const status = role === 'main'
      ? (cov.score >= 0.5 ? 'covers-most' : 'weak-main')
      : (cov.score >= 0.34 ? 'covers-detail' : 'title-only-risk');
    if (status === 'weak-main' || status === 'title-only-risk') video.transcript_review = true;
    report.push({ role, video_id: video.video_id, status, score: Number(cov.score.toFixed(2)), matched: cov.matched });
  }
  return report;
}

const EXTRA_DIRS = String(process.env.BJJ_TRANSCRIPT_DIRS || '').split(':').filter(Boolean);

export function loadTranscriptLines(root, videoId) {
  const direct = readTranscriptFile(root, videoId);
  if (direct) return direct;
  for (const dir of EXTRA_DIRS) {
    const file = path.join(dir, videoId + '.txt');
    if (!fs.existsSync(file)) continue;
    const lines = parseTranscript(fs.readFileSync(file, 'utf8'));
    if (lines.length) return lines;
  }
  return null;
}

function stampToSeconds(stamp) {
  const parts = String(stamp).split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return null;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return null;
}

export function principleTimeSeconds(principleText) {
  const m = String(principleText || '').match(/(?:\d{1,2}:)?\d{1,2}:[0-5]\d/);
  return m ? stampToSeconds(m[0]) : null;
}

function windowText(lines, start, radius) {
  const from = Math.max(0, start - radius);
  const to = start + radius;
  // 자막 줄은 약 20초 묶음입니다. 줄 시작이 창 안에 있거나, 창 시작 직전 줄이 창과 겹치면 포함합니다.
  const picked = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const next = lines[i + 1] ? lines[i + 1].seconds : line.seconds + 20;
    if (next > from && line.seconds <= to) picked.push(line.text);
  }
  return picked.join(' ');
}

function termHits(principleText, text) {
  const wanted = conceptsIn(principleText);
  const specific = wanted.filter((id) => !GENERIC.has(id));
  const need = specific.length ? specific : wanted;
  const found = new Set(conceptsIn(text));
  const matched = need.filter((id) => found.has(id));
  return { need, matched, score: need.length ? matched.length / need.length : 0 };
}

// 원리 카드마다 start 앞뒤 radius초 자막에 그 원리의 핵심 용어가 있는지 검사합니다.
export function validatePrincipleCards(week, root, { radius = 20, allowedIds = null } = {}) {
  const summary = week?.ai_summary || {};
  const principles = summary.core_principles || [];
  const cards = summary.principle_videos || [];
  const main = (week.videos || []).find((v) => v.role === 'main' || v.is_primary) || week.videos?.[0];
  const results = [];
  principles.forEach((principle, index) => {
    const card = cards[index] || {};
    const id = String(card.video_id || '');
    const start = Number(card.start);
    const base = { index: index + 1, video_id: id, start: Number.isFinite(start) ? start : null };
    if (!id) { results.push({ ...base, ok: false, reason: '원리 영상 ID가 없습니다.' }); return; }
    if (allowedIds && !allowedIds.has(id)) {
      results.push({ ...base, ok: false, reason: '후보(메인·참고·원리 영상)에 없는 video_id입니다.' });
      return;
    }
    if (!Number.isFinite(start) || start < 0) { results.push({ ...base, ok: false, reason: 'start가 0 이상의 초가 아닙니다.' }); return; }
    if (card.is_membership) {
      results.push({ ...base, ok: false, reason: '회원 전용 영상은 자막이 없어 원리 일치를 확인할 수 없습니다.' });
      return;
    }
    const lines = loadTranscriptLines(root, id);
    if (!lines) { results.push({ ...base, ok: false, reason: '자막이 없어 제목만으로 원리 일치를 믿을 수 없습니다.' }); return; }
    const text = windowText(lines, start, radius);
    const hits = termHits(principle, text);
    const specificMatched = hits.matched.filter((id) => !GENERIC.has(id)).length;
    const ok = hits.need.length > 0 && (hits.score >= 0.5 || (specificMatched >= 1 && hits.score >= 0.25));
    results.push({
      ...base,
      ok,
      score: Number(hits.score.toFixed(2)),
      matched: hits.matched,
      needed: hits.need,
      is_main: Boolean(main && id === main.video_id),
      reason: ok ? '자막 창에서 원리 용어 확인' : ('start 앞뒤 ' + radius + '초 자막에 원리 핵심 용어가 부족합니다. 필요한 용어: ' + hits.need.join(', ') + ' / 확인된 용어: ' + (hits.matched.join(', ') || '없음'))
    });
  });
  return results;
}

export function principleIssueLines(results) {
  return results.filter((r) => !r.ok).map((r) =>
    '원리 ' + r.index + ' 카드(' + (r.video_id || '없음') + ', start ' + (r.start ?? '없음') + '): ' + r.reason + ' 이 원리가 자막에 나오는 후보 영상과 그 시작 초로 바꾸세요. 어느 후보도 보여 주지 않으면 메인 영상의 해당 시간으로 두세요.'
  );
}

function candidateMeta(week, input, videoId) {
  const lists = [
    week.videos || [],
    week.ai_summary?.principle_videos || [],
    input?.videos || [],
    input?.principle_videos || []
  ];
  for (const list of lists) {
    const found = list.find((v) => v && v.video_id === videoId);
    if (found) return found;
  }
  return null;
}

export function fallbackPrincipleCardsToMain(week, root, results, input = {}) {
  const main = (week.videos || []).find((v) => v.role === 'main' || v.is_primary) || week.videos?.[0];
  const flags = [];
  if (!main?.video_id) return flags;
  const mainLines = loadTranscriptLines(root, main.video_id);
  for (const row of results.filter((r) => !r.ok)) {
    const index = row.index - 1;
    const card = week.ai_summary.principle_videos[index];
    const principle = week.ai_summary.core_principles[index] || '';
    let start = principleTimeSeconds(principle);
    if (start == null && mainLines) {
      const moment = findPrincipleMoment(principle, mainLines);
      start = moment.ok ? moment.start : 0;
    }
    if (start == null) start = 0;
    const meta = candidateMeta(week, input, main.video_id) || main;
    week.ai_summary.principle_videos[index] = {
      ...card,
      video_id: main.video_id,
      title: meta.title || card.title,
      title_ko: meta.title_ko || meta.title || card.title_ko,
      channel: meta.channel || card.channel,
      url: meta.url || ('https://www.youtube.com/watch?v=' + main.video_id),
      start: Math.max(0, Math.floor(start)),
      shows_ko: '자막 대조를 통과하지 못해 메인 영상의 해당 장면으로 돌렸습니다. 장면을 직접 확인하세요.',
      transcript_review: true
    };
    delete week.ai_summary.principle_videos[index].is_membership;
    flags.push({ index: row.index, from: row.video_id, to: main.video_id, start: Math.max(0, Math.floor(start)), reason: row.reason });
  }
  return flags;
}

// 핵심 원리(개념)와 주차 공용 개념 클립을 검사합니다.
function conceptWindowText(lines, start, radius) {
  const from = Math.max(0, start - radius);
  const to = start + radius;
  const picked = [];
  for (let i = 0; i < lines.length; i += 1) {
    const next = lines[i + 1] ? lines[i + 1].seconds : lines[i].seconds + 20;
    if (next > from && lines[i].seconds <= to) picked.push(lines[i].text);
  }
  return picked.join(' ').toLowerCase();
}

export function validateConceptSection(week, root, { radius = 20, monthClipIds = null } = {}) {
  const summary = week?.ai_summary || {};
  const issues = [];
  const concepts = Array.isArray(summary.concepts) ? summary.concepts : [];
  const clips = Array.isArray(summary.concept_clips) ? summary.concept_clips : [];
  const main = (week.videos || []).find((v) => v.role === 'main' || v.is_primary) || week.videos?.[0];
  if (concepts.length < 1 || concepts.length > 3) issues.push('핵심 원리 개념은 1~3개여야 합니다. 지금 ' + concepts.length + '개입니다.');
  concepts.forEach((c, i) => {
    for (const key of ['title', 'explanation', 'feel_check', 'misunderstanding']) {
      if (typeof c?.[key] !== 'string' || !c[key].trim()) issues.push('개념 ' + (i + 1) + '에 ' + key + '가 없습니다.');
    }
    if (!Array.isArray(c?.steps) || !c.steps.length) issues.push('개념 ' + (i + 1) + '에 연결되는 단계 번호가 없습니다.');
  });
  if (clips.length < 2 || clips.length > 3) issues.push('핵심 원리 클립은 주차마다 2~3개여야 합니다. 지금 ' + clips.length + '개입니다.');
  const clipResults = [];
  let outsideMain = 0;
  clips.forEach((clip, i) => {
    const id = String(clip?.video_id || '');
    const start = Number(clip?.start);
    const row = { index: i + 1, video_id: id, start };
    const fail = (reason) => { clipResults.push({ ...row, ok: false, reason }); issues.push('개념 클립 ' + (i + 1) + '(' + (id || '없음') + ', start ' + (Number.isFinite(start) ? start : '없음') + '): ' + reason); };
    if (!id) return fail('video_id가 없습니다.');
    if (monthClipIds && monthClipIds.has(id)) return fail('같은 달의 다른 주차에서 이미 쓴 클립입니다.');
    if (!Number.isFinite(start) || start < 0) return fail('start가 0 이상의 초가 아닙니다.');
    if (!Array.isArray(clip.concepts) || !clip.concepts.length || clip.concepts.some((n) => !(Number(n) >= 1 && Number(n) <= concepts.length))) return fail('어느 개념을 보여 주는지(concepts)가 없거나 범위를 벗어납니다.');
    if (typeof clip.note_ko !== 'string' || !clip.note_ko.trim()) return fail('어떤 개념을 보여 주는지 적은 한 줄 설명이 없습니다.');
    if (clip.is_short && !String(clip.url || '').includes('/shorts/')) return fail('쇼츠 URL이 /shorts/ 형식이 아닙니다.');
    if (clip.is_membership) return fail('회원 전용 영상은 자막이 없어 개념 클립의 유일한 근거가 될 수 없습니다.');
    const lines = loadTranscriptLines(root, id);
    if (!lines) return fail('자막이 없어 개념을 설명하는지 확인할 수 없습니다.');
    const text = conceptWindowText(lines, start, radius);
    const terms = (Array.isArray(clip.key_terms) && clip.key_terms.length
      ? clip.key_terms
      : clip.concepts.flatMap((n) => concepts[Number(n) - 1]?.key_terms || [])).map((t) => String(t).toLowerCase());
    const hit = terms.filter((t) => text.includes(t));
    const ok = terms.length > 0 && (hit.length >= 2 || hit.length / terms.length >= 0.5);
    if (main && id !== main.video_id) outsideMain += 1;
    if (!ok) return fail('start 앞뒤 ' + radius + '초 자막에 개념 핵심 용어가 부족합니다. 필요한 용어: ' + terms.join(', ') + ' / 확인된 용어: ' + (hit.join(', ') || '없음'));
    clipResults.push({ ...row, ok: true, matched: hit });
  });
  if (clips.length && outsideMain < 1) issues.push('개념 클립 중 메인 영상이 아닌 클립이 최소 1개 있어야 합니다.');
  return { ok: issues.length === 0, issues, clips: clipResults };
}

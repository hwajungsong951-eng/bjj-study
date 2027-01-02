// 이번 주 한 줄 목표, 1분 매트 브리핑, 머릿속 이미지, 노기 전용 영상, 코치형 단계/연습 프로그램 검사기.
import { loadTranscriptLines } from './content-match.mjs';

export const BRIEFING_LIMITS = {
  goal: 50,
  body_cue: 45,
  avoid_mistake: 45,
  sparring_cue: 65,
  mental_picture: 50,
  entry_note: 55
};
const OPTIONAL = new Set(['entry_note']);
export const BRIEFING_TOTAL_LIMIT = 300;

export function isCompactBriefing(briefing) {
  return Boolean(briefing && (briefing.body_cue !== undefined || briefing.avoid_mistake !== undefined || briefing.entry_note !== undefined));
}

function compact(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\(\s*\d+(?::\d+)+(?:\s*[–~-]\s*\d+(?::\d+)+)?\s*\)/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

function grams(text, n) {
  const out = [];
  for (let i = 0; i + n <= text.length; i += 1) out.push(text.slice(i, i + n));
  return out;
}

export function textOverlap(text, referenceTexts, { ratioLimit = 0.5, comboRatio = 0.3, comboLongest = 10, longestLimit = 14 } = {}) {
  const source = compact(text);
  if (!source) return { ratio: 0, longest: 0, longestText: '', duplicate: false };
  const refs = (Array.isArray(referenceTexts) ? referenceTexts : []).map((t) => compact(t)).filter(Boolean);
  const own = grams(source, 4);
  const pool = new Set();
  for (const r of refs) for (const g of grams(r, 4)) pool.add(g);
  const matched = own.filter((g) => pool.has(g)).length;
  const ratio = own.length ? matched / own.length : 0;

  let longest = 0;
  let longestText = '';
  for (const target of refs) {
    let prev = new Array(target.length + 1).fill(0);
    for (let i = 1; i <= source.length; i += 1) {
      const cur = new Array(target.length + 1).fill(0);
      for (let j = 1; j <= target.length; j += 1) {
        if (source[i - 1] === target[j - 1]) {
          cur[j] = prev[j - 1] + 1;
          if (cur[j] > longest) {
            longest = cur[j];
            longestText = source.slice(i - cur[j], i);
          }
        }
      }
      prev = cur;
    }
  }
  const duplicate = ratio >= ratioLimit || (ratio >= comboRatio && longest >= comboLongest) || longest >= longestLimit || refs.includes(source);
  return { ratio, longest, longestText, duplicate };
}

export function briefingOverlap(text, steps) {
  const stepParts = (Array.isArray(steps) ? steps : []).flatMap((s) => [s?.title || '', s?.text || '']);
  return textOverlap(text, stepParts);
}

const TIMESTAMP_RE = /(?:^|[^\d:#])((?:\d{1,2}:)?\d{1,2}:[0-5]\d)(?![\d:])/g;
const TIMESTAMP_RANGE_RE = /\(\s*\d{1,2}:[0-5]\d\s*[–~-]\s*\d{1,2}:[0-5]\d\s*\)/;

function countTimestamps(text) {
  return [...String(text || '').matchAll(TIMESTAMP_RE)].length;
}

export function validateCoachStyle(week) {
  const issues = [];
  const steps = Array.isArray(week?.action_guide?.steps) ? week.action_guide.steps : [];
  steps.forEach((step, idx) => {
    const label = (idx + 1) + '단계';
    const title = String(step?.title || '');
    const text = String(step?.text || '');
    if (TIMESTAMP_RANGE_RE.test(title + ' ' + text)) {
      issues.push('[R03] ' + label + '에 구간 타임스탬프 표기(예: 0:06–0:21)가 있습니다. 인라인 타임스탬프 나열을 빼고 필요할 때만 video_cue 1개로 두세요.');
    }
    const tsCount = countTimestamps(title) + countTimestamps(text);
    const hasCue = Boolean(step?.video_cue && typeof step.video_cue === 'object' && step.video_cue.time);
    if (tsCount + (hasCue ? 1 : 0) > 1) {
      issues.push('[R03] ' + label + '에 영상 시간 포인터가 ' + (tsCount + (hasCue ? 1 : 0)) + '개입니다. 단계당 최대 1개(video_cue)만 쓰세요.');
    }
    if (hasCue && !/^\d{1,2}:[0-5]\d(?::[0-5]\d)?$/.test(String(step.video_cue.time).trim())) {
      issues.push('[R03] ' + label + ' video_cue.time 형식이 M:SS가 아닙니다: ' + step.video_cue.time);
    }
  });
  return { ok: issues.length === 0, issues };
}

export function validateBriefing(week) {
  const b = week?.mat_briefing || {};
  const issues = [];
  let total = 0;
  for (const [key, limit] of Object.entries(BRIEFING_LIMITS)) {
    const value = b[key];
    if ((value === undefined || value === null || value === '') && OPTIONAL.has(key)) continue;
    if (typeof value !== 'string' || !value.trim()) {
      issues.push('[' + (key === 'goal' ? 'R06' : 'R07') + '] mat_briefing.' + key + '가 없습니다.');
      continue;
    }
    const text = value.trim();
    const length = [...text].length;
    total += length;
    const req = key === 'goal' ? 'R06' : 'R07';
    if (length > limit) issues.push('[' + req + '] mat_briefing.' + key + '가 ' + length + '자입니다. ' + limit + '자 이하로 줄이세요.');
    if (/[\r\n]/.test(text)) issues.push('[' + req + '] mat_briefing.' + key + '는 한 줄로 쓰세요.');
    if (/→|->|^\s*[①②③④⑤⑥]|\d+\s*단계/.test(text)) issues.push('[' + req + '] mat_briefing.' + key + '에 동작 순서를 쓰지 마세요.');
    const overlap = briefingOverlap(text, week?.action_guide?.steps);
    if (overlap.duplicate) {
      issues.push('[R11] mat_briefing.' + key + '가 단계별 실행 가이드와 겹칩니다(4글자 일치 ' + Math.round(overlap.ratio * 100) + '%, 연속 ' + overlap.longest + '자: ' + overlap.longestText + ').');
    }
  }
  if (total > BRIEFING_TOTAL_LIMIT) issues.push('[R07] mat_briefing 전체가 ' + total + '자입니다. 30초 안에 읽도록 ' + BRIEFING_TOTAL_LIMIT + '자 이하로 줄이세요.');
  if (Array.isArray(b.flow_steps) && b.flow_steps.length) issues.push('[R07] mat_briefing.flow_steps는 쓰지 마세요.');
  for (const key of ['entry_gi', 'entry_nogi', 'key_detail']) {
    if (b[key]) issues.push('[R07] mat_briefing.' + key + '는 새 브리핑에서 쓰지 마세요.');
  }
  const goal = typeof b.goal === 'string' ? b.goal.trim() : '';
  if (goal) {
    const sentences = goal.split(/[.!?。！？]+\s+|[.!?。！？]+$/).map((s) => s.trim()).filter(Boolean);
    if (sentences.length > 1) issues.push('[R06] mat_briefing.goal은 정확히 한 문장이어야 합니다.');
    if (!/\d/.test(goal)) issues.push('[R06] mat_briefing.goal에 성공을 셀 수 있는 숫자를 넣으세요.');
  }
  if (typeof b.sparring_cue === 'string' && b.sparring_cue.trim() && !/\d/.test(b.sparring_cue)) {
    issues.push('[R07] mat_briefing.sparring_cue에 스파링 미션의 숫자를 넣으세요.');
  }
  return { ok: issues.length === 0, issues };
}

export function validateMentalImage(week, root) {
  const issues = [];
  const b = week?.mat_briefing || {};
  const mi = b.mental_image;
  const shorts = Array.isArray(b.shorts) ? b.shorts : [];
  if (!shorts.length || !shorts[0]?.video_id) {
    issues.push('[R08] mat_briefing.shorts에 검증된 /shorts/ 영상이 없습니다.');
  } else {
    const sh = shorts[0];
    if (!String(sh.url || '').includes('/shorts/')) issues.push('[R14] 브리핑 쇼츠 URL이 /shorts/ 형식이 아닙니다.');
    if (root) {
      const lines = loadTranscriptLines(root, sh.video_id);
      if (!lines || !lines.length) issues.push('[R08] 브리핑 쇼츠(' + sh.video_id + ') 자막이 없어 머릿속 이미지 근거를 확인할 수 없습니다.');
    }
  }
  if (!mi || typeof mi !== 'object' || Array.isArray(mi)) {
    issues.push('[R08] mat_briefing.mental_image가 없습니다.');
    return { ok: false, issues };
  }
  for (const key of ['short_explains', 'hold_picture', 'watch_points']) {
    const val = typeof mi[key] === 'string' ? mi[key].trim() : '';
    if (!val) {
      issues.push('[R08] mat_briefing.mental_image.' + key + '가 없습니다.');
      continue;
    }
    const ov = briefingOverlap(val, week?.action_guide?.steps);
    if (ov.duplicate) {
      issues.push('[R11] mental_image.' + key + '가 단계별 실행 가이드와 겹칩니다(4글자 일치 ' + Math.round(ov.ratio * 100) + '%, 연속 ' + ov.longest + '자: ' + ov.longestText + ').');
    }
  }
  return { ok: issues.length === 0, issues };
}

export function validateNogiAdaptation(week, root) {
  const issues = [];
  const nogi = week?.nogi_adaptation;
  const main = (week?.videos || []).find((v) => v.role === 'main' || v.is_primary) || week?.videos?.[0];
  if (!nogi || typeof nogi !== 'object' || Array.isArray(nogi)) {
    issues.push('[R09] nogi_adaptation이 없습니다.');
    return { ok: false, issues };
  }
  if (nogi.no_video_available === true) {
    if (typeof nogi.summary !== 'string' || !nogi.summary.trim()) {
      issues.push('[R09] 노기 전용 영상이 없을 때는 summary에 그 이유를 솔직히 적어야 합니다.');
    }
    return { ok: issues.length === 0, issues };
  }
  const vid = nogi.video;
  if (!vid || typeof vid !== 'object' || !vid.video_id) {
    issues.push('[R09] nogi_adaptation.video에 별도의 검증된 노기 영상이 없습니다.');
  } else {
    if (main && vid.video_id === main.video_id) {
      issues.push('[R09] nogi_adaptation.video가 메인 영상(' + main.video_id + ')과 같습니다. 다른 노기 전용 영상을 써야 합니다.');
    }
    const start = Number(vid.start);
    if (!Number.isFinite(start) || start < 0) {
      issues.push('[R09] nogi_adaptation.video.start는 0 이상의 정수(초)여야 합니다.');
    } else if (root) {
      const lines = loadTranscriptLines(root, vid.video_id);
      if (!lines || !lines.length) {
        issues.push('[R09] 노기 영상(' + vid.video_id + ') 자막이 없어 근거를 확인할 수 없습니다.');
      } else {
        const from = Math.max(0, start - 30);
        const to = start + 30;
        const win = lines.filter((l, i) => {
          const next = lines[i + 1] ? lines[i + 1].seconds : l.seconds + 20;
          return next > from && l.seconds <= to;
        }).map((l) => l.text).join(' ').trim();
        if (win.length < 25) {
          issues.push('[R09] 노기 영상(' + vid.video_id + ') start ' + start + '초 앞뒤 30초 자막이 비어 있습니다.');
        }
      }
    }
  }
  for (const key of ['summary', 'reaction_changes', 'stays_same']) {
    if (typeof nogi[key] !== 'string' || !nogi[key].trim()) {
      issues.push('[R09] nogi_adaptation.' + key + '가 없습니다.');
    }
  }
  if (!Array.isArray(nogi.grip_swaps) || !nogi.grip_swaps.length) {
    issues.push('[R09] nogi_adaptation.grip_swaps가 비어 있습니다.');
  }
  const giRefs = [
    ...(week?.action_guide?.steps || []).flatMap((s) => [s?.title || '', s?.text || '']),
    ...(week?.ai_summary?.key_grips || [])
  ];
  for (const [label, text] of [
    ['summary', nogi.summary],
    ['reaction_changes', nogi.reaction_changes],
    ['stays_same', nogi.stays_same]
  ]) {
    if (!text) continue;
    const ov = textOverlap(text, giRefs, { ratioLimit: 0.45, comboRatio: 0.3, comboLongest: 10, longestLimit: 14 });
    if (ov.duplicate) {
      issues.push('[R11] nogi_adaptation.' + label + '가 도복 단계/그립 설명과 겹칩니다(4글자 일치 ' + Math.round(ov.ratio * 100) + '%, 연속 ' + ov.longest + '자: ' + ov.longestText + ').');
    }
  }
  return { ok: issues.length === 0, issues };
}

export function validatePracticeProgram(week) {
  const issues = [];
  const p = week?.practice_program;
  if (!p || typeof p !== 'object' || Array.isArray(p)) {
    issues.push('[R10] practice_program이 없습니다.');
    return { ok: false, issues };
  }
  const stepRefs = (week?.action_guide?.steps || []).flatMap((s) => [s?.title || '', s?.text || '']);
  const drills = Array.isArray(p.isolated_drills) ? p.isolated_drills : [];
  if (drills.length < 2 || drills.length > 4) {
    issues.push('[R10] practice_program.isolated_drills는 2~4개여야 합니다. 지금 ' + drills.length + '개입니다.');
  }
  drills.forEach((d, i) => {
    const at = '분리 드릴 ' + (i + 1);
    for (const k of ['title', 'setup', 'reps', 'resistance', 'feel_cue']) {
      if (typeof d?.[k] !== 'string' || !d[k].trim()) issues.push('[R10] ' + at + '에 ' + k + '가 없습니다.');
    }
    const blob = [d?.setup, d?.feel_cue].filter(Boolean).join(' ');
    if (countTimestamps(blob) > 1) issues.push('[R10] ' + at + '에 타임스탬프가 너무 많습니다. 영상 포인터는 source_video 1개만 쓰세요.');
    const ov = textOverlap(blob, stepRefs, { ratioLimit: 0.45, comboRatio: 0.3, comboLongest: 10, longestLimit: 15 });
    if (ov.duplicate) issues.push('[R11] ' + at + '이 단계별 실행 가이드 문구를 반복합니다(연속 ' + ov.longest + '자: ' + ov.longestText + '). 단계는 번호로만 참조하세요.');
  });

  const sp = p.situational_sparring;
  if (!sp || typeof sp !== 'object') {
    issues.push('[R10] practice_program.situational_sparring이 없습니다.');
  } else {
    for (const k of ['start_position', 'goal', 'top_win', 'bottom_win', 'rounds']) {
      if (typeof sp[k] !== 'string' || !sp[k].trim()) issues.push('[R10] situational_sparring.' + k + '가 없습니다.');
    }
  }

  const ts = Array.isArray(p.troubleshooting) ? p.troubleshooting : [];
  if (ts.length < 2 || ts.length > 4) {
    issues.push('[R10] practice_program.troubleshooting은 2~4개여야 합니다. 지금 ' + ts.length + '개입니다.');
  }
  ts.forEach((item, i) => {
    const at = '실전 문제 해결 ' + (i + 1);
    for (const k of ['issue', 'instructor_warning', 'top_player_habit', 'counter_and_fix']) {
      if (typeof item?.[k] !== 'string' || !item[k].trim()) issues.push('[R10] ' + at + '에 ' + k + '가 없습니다.');
    }
    const blob = [item?.instructor_warning, item?.top_player_habit, item?.counter_and_fix].filter(Boolean).join(' ');
    if (countTimestamps(blob) > 0) issues.push('[R10] ' + at + '에 인라인 타임스탬프를 넣지 마세요.');
    const ov = textOverlap(blob, stepRefs, { ratioLimit: 0.45, comboRatio: 0.3, comboLongest: 10, longestLimit: 15 });
    if (ov.duplicate) issues.push('[R11] ' + at + '이 단계별 실행 가이드 문구를 반복합니다(연속 ' + ov.longest + '자: ' + ov.longestText + ').');
  });

  if (typeof p.progression !== 'string' || !p.progression.trim()) issues.push('[R10] practice_program.progression이 없습니다.');
  if (typeof p.self_check !== 'string' || !p.self_check.trim()) issues.push('[R10] practice_program.self_check가 없습니다.');
  return { ok: issues.length === 0, issues };
}

const VAGUE_PATTERNS = [
  /자세를\s*잘\s*유지/,
  /중심을\s*잘\s*잡/,
  /정확하게\s*수행/,
  /자연스럽게\s*연결/,
  /열심히\s*연습/,
  /집중해서\s*연습/,
  /균형을\s*잘\s*유지/
];
const REASON_RE = /때문|그래야|안\s*그러면|이유|무게|체중|각도|지렛대|프레임|공간|균형|중심|힘이|못하|막아|열리|닫히|돌아가|실려|실리|버티|무너/;

export function validateExpertCoachDepth(week) {
  const issues = [];
  const checkVague = (label, text) => {
    const s = String(text || '');
    for (const rx of VAGUE_PATTERNS) {
      if (rx.test(s)) issues.push('[R18] ' + label + '에 방법·이유 없는 막연한 표현("' + s.match(rx)[0] + '")이 있습니다. 구체적 신체 위치와 이유를 쓰세요.');
    }
  };
  const steps = Array.isArray(week?.action_guide?.steps) ? week.action_guide.steps : [];
  steps.forEach((step, i) => {
    const text = String(step?.text || '');
    checkVague((i + 1) + '단계', text);
    if (text && !REASON_RE.test(text)) {
      issues.push('[R18] ' + (i + 1) + '단계에 왜 이 동작이 통하는지(역학·체중·각도·프레임·이유) 설명이 빠졌습니다.');
    }
  });
  for (const [i, c] of (week?.ai_summary?.concepts || []).entries()) {
    checkVague('개념 ' + (i + 1), [c?.explanation, c?.feel_check, c?.misunderstanding].join(' '));
  }
  if (week?.mat_briefing?.mental_image) {
    const mi = week.mat_briefing.mental_image;
    checkVague('머릿속 이미지', [mi.short_explains, mi.hold_picture, mi.watch_points].join(' '));
  }
  if (week?.nogi_adaptation) {
    const n = week.nogi_adaptation;
    checkVague('노기 적용', [n.summary, n.reaction_changes, n.stays_same, ...(n.tips || [])].join(' '));
  }
  if (week?.practice_program) {
    const p = week.practice_program;
    checkVague('연습 프로그램', [
      p.progression, p.self_check,
      ...(p.isolated_drills || []).map((d) => [d.setup, d.feel_cue].join(' ')),
      ...(p.troubleshooting || []).map((t) => [t.instructor_warning, t.top_player_habit, t.counter_and_fix].join(' '))
    ].join(' '));
  }
  return { ok: issues.length === 0, issues };
}

export function validateCoachBrief(week) {
  const issues = [];
  const cb = week?.coach_brief;
  const reactions = Array.isArray(week?.action_guide?.reactions) ? week.action_guide.reactions : [];
  if (reactions.length < 3) {
    issues.push('[R20] action_guide.reactions(상대 반응 분기)는 매주 최소 3~5개여야 합니다. 지금 ' + reactions.length + '개입니다.');
  }
  reactions.forEach((r, i) => {
    if (!r?.if || !r?.then || !r?.why) {
      issues.push('[R20] 상대 반응 분기 ' + (i + 1) + '에 상황(if)·대응(then)·이유(why)가 모두 있어야 합니다.');
    }
  });
  if (!cb || typeof cb !== 'object' || Array.isArray(cb)) {
    issues.push('[R19] coach_brief(언제·왜, 기초와 기본, 수준 맞춤)가 없습니다.');
    return { ok: false, issues };
  }
  const ww = cb.when_and_why;
  if (!ww || typeof ww !== 'object') {
    issues.push('[R19] coach_brief.when_and_why가 없습니다.');
  } else {
    for (const k of ['situation', 'trigger', 'why_choose_over_alternatives']) {
      if (typeof ww[k] !== 'string' || !ww[k].trim()) issues.push('[R19] coach_brief.when_and_why.' + k + '가 없습니다.');
    }
  }
  const fund = Array.isArray(cb.fundamentals) ? cb.fundamentals : [];
  if (fund.length < 2) {
    issues.push('[R21] coach_brief.fundamentals(기초와 기본)는 최소 2개 이상 있어야 합니다.');
  } else {
    fund.forEach((f, i) => {
      for (const k of ['skill', 'why_needed', 'check', 'build']) {
        if (typeof f?.[k] !== 'string' || !f[k].trim()) issues.push('[R21] 기초와 기본 ' + (i + 1) + '에 ' + k + '가 없습니다.');
      }
    });
  }
  const lg = cb.level_guide;
  if (!lg || typeof lg !== 'object') {
    issues.push('[R22] coach_brief.level_guide(블루벨트 0그랄·하프가드 수준 맞춤)가 없습니다.');
  } else {
    for (const k of ['half_guard_link', 'master_now', 'postpone']) {
      if (typeof lg[k] !== 'string' || !lg[k].trim()) issues.push('[R22] coach_brief.level_guide.' + k + '가 없습니다.');
    }
  }
  return { ok: issues.length === 0, issues };
}

export function groupIssuesByRequirement(issues) {
  const byReq = {};
  for (const issue of issues) {
    const m = String(issue).match(/^\[(R\d{2})\]\s*/);
    const id = m ? m[1] : 'R01';
    if (!byReq[id]) byReq[id] = [];
    byReq[id].push(issue);
  }
  return byReq;
}

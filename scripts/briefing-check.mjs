// 이번 주 한 줄 목표와 1분 매트 브리핑: 길이, 형식, 단계별 실행 가이드와의 중복을 검사합니다.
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
  return String(text || '').toLowerCase().replace(/\(\s*\d+(?::\d+)+(?:\s*[–~-]\s*\d+(?::\d+)+)?\s*\)/g, '').replace(/[^\p{L}\p{N}]/gu, '');
}

function grams(text, n) {
  const out = [];
  for (let i = 0; i + n <= text.length; i += 1) out.push(text.slice(i, i + n));
  return out;
}

export function briefingOverlap(text, steps) {
  const source = compact(text);
  const targets = (Array.isArray(steps) ? steps : []).map((s) => compact((s?.title || '') + '|' + (s?.text || '')));
  const own = grams(source, 4);
  const pool = new Set();
  for (const s of Array.isArray(steps) ? steps : []) {
    for (const part of [s?.title || '', s?.text || '']) for (const g of grams(compact(part), 4)) pool.add(g);
  }
  const matched = own.filter((g) => pool.has(g)).length;
  const ratio = own.length ? matched / own.length : 0;

  // 공백을 뺀 글자가 연속으로 얼마나 길게 같은지 확인합니다.
  let longest = 0;
  let longestText = '';
  const stepTargets = (Array.isArray(steps) ? steps : []).flatMap((s) => [compact(s?.title), compact(s?.text)]);
  for (const target of stepTargets) {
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
  return { ratio, longest, longestText, duplicate: ratio >= 0.5 || (ratio >= 0.3 && longest >= 10) || longest >= 14 || targets.includes(source) && source.length > 0 };
}

export function validateBriefing(week) {
  const b = week?.mat_briefing || {};
  const issues = [];
  let total = 0;
  for (const [key, limit] of Object.entries(BRIEFING_LIMITS)) {
    const value = b[key];
    if ((value === undefined || value === null || value === '') && OPTIONAL.has(key)) continue;
    if (typeof value !== 'string' || !value.trim()) {
      issues.push('mat_briefing.' + key + '가 없습니다.');
      continue;
    }
    const text = value.trim();
    const length = [...text].length;
    total += length;
    if (length > limit) issues.push('mat_briefing.' + key + '가 ' + length + '자입니다. ' + limit + '자 이하로 줄이세요.');
    if (/[\r\n]/.test(text)) issues.push('mat_briefing.' + key + '는 한 줄로 쓰세요.');
    if (/→|->|^\s*[①②③④⑤⑥]|\d+\s*단계/.test(text)) issues.push('mat_briefing.' + key + '에 동작 순서를 쓰지 마세요.');
    const overlap = briefingOverlap(text, week?.action_guide?.steps);
    if (overlap.duplicate) {
      issues.push('mat_briefing.' + key + '가 단계별 실행 가이드와 겹칩니다(4글자 조각 일치 ' + Math.round(overlap.ratio * 100) + '%, 연속 일치 ' + overlap.longest + '자: ' + overlap.longestText + '). 같은 뜻을 다른 말로 짧게 쓰세요.');
    }
  }
  if (total > BRIEFING_TOTAL_LIMIT) issues.push('mat_briefing 전체가 ' + total + '자입니다. 30초 안에 읽을 수 있게 ' + BRIEFING_TOTAL_LIMIT + '자 이하로 줄이세요.');
  if (Array.isArray(b.flow_steps) && b.flow_steps.length) issues.push('mat_briefing.flow_steps는 단계별 실행 가이드와 겹치므로 쓰지 마세요.');
  for (const key of ['entry_gi', 'entry_nogi', 'key_detail']) {
    if (b[key]) issues.push('mat_briefing.' + key + '는 새 브리핑에서 쓰지 마세요. 단계에 없는 도복·노기 차이만 entry_note 한 줄로 쓰세요.');
  }
  const goal = typeof b.goal === 'string' ? b.goal.trim() : '';
  if (goal) {
    const sentences = goal.split(/[.!?。！？]+\s+|[.!?。！？]+$/).map((s) => s.trim()).filter(Boolean);
    if (sentences.length > 1) issues.push('mat_briefing.goal은 정확히 한 문장이어야 합니다.');
    if (!/\d/.test(goal)) issues.push('mat_briefing.goal에 성공을 셀 수 있는 횟수나 시간 등 숫자를 넣으세요.');
  }
  if (typeof b.sparring_cue === 'string' && b.sparring_cue.trim() && !/\d/.test(b.sparring_cue)) {
    issues.push('mat_briefing.sparring_cue에 스파링 미션의 횟수나 시간을 숫자로 넣으세요.');
  }
  return { ok: issues.length === 0, issues };
}

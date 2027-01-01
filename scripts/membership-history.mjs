import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function addId(map, id, monthId, where) {
  if (!id || typeof id !== 'string') return;
  if (!map.has(id)) map.set(id, []);
  map.get(id).push(monthId + ' ' + where);
}

/** 대상 월보다 이전 달에서 쓴 회원 전용 영상 ID → 사용 위치 */
export function earlierMembershipUses(targetMonth) {
  const dir = path.join(ROOT, 'data', 'months');
  const map = new Map();
  if (!fs.existsSync(dir)) return map;
  for (const file of fs.readdirSync(dir)) {
    const m = file.match(/^(\d{4}-\d{2})\.json$/);
    if (!m || m[1] >= targetMonth) continue;
    let data;
    try { data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')); } catch { continue; }
    const monthId = m[1];
    addId(map, data.technique?.membership_core_video?.video_id, monthId, '월 핵심');
    for (const week of data.weeks || []) {
      const label = week.week_number + '주차';
      for (const v of week.membership_candidates || []) if (v?.is_membership !== false) addId(map, v?.video_id, monthId, label + ' 후보');
      for (const v of week.ai_summary?.principle_videos || []) if (v?.is_membership) addId(map, v.video_id, monthId, label + ' 원리');
      for (const v of week.videos || []) if (v?.is_membership) addId(map, v.video_id, monthId, label + ' 영상');
      addId(map, week.mat_briefing?.membership_assignment?.video_id, monthId, label + ' 시청 과제');
    }
  }
  return map;
}

function norm(text) {
  return String(text || '').toLowerCase().replace(/\s+/g, '');
}

/** 제목이 이번 달 기술·로드맵 세부 주제와 얼마나 맞는지 점수화합니다. */
export function membershipTitleScore(title, terms) {
  const t = norm(title);
  let score = 0;
  for (const term of terms || []) {
    const n = norm(term);
    if (n.length >= 2 && t.includes(n)) score += Math.min(6, n.length);
  }
  return score;
}

export function techniqueTerms(technique, roadmapWeeks = []) {
  const terms = [];
  const push = (v) => { if (typeof v === 'string' && v.trim()) terms.push(v.trim()); };
  push(technique?.name_ko);
  push(technique?.name_en);
  for (const v of technique?.roadmap?.match_terms || []) push(v);
  for (const v of technique?.roadmap?.search_terms || []) push(v);
  for (const w of roadmapWeeks || []) push(w?.subtopic);
  // 한글 기술명은 공백을 없앤 형태도 비교합니다.
  if (technique?.name_ko) terms.push(String(technique.name_ko).replace(/\s+/g, ''));
  return [...new Set(terms)];
}

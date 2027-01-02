// 월간·주간 생성 프롬프트 모음 (DeepSeek Flash 기준).
// 영상·쇼츠·타임스탬프·멤버십 과제 선택은 코드가 하고, 모델은 글만 씁니다.
// 호출 수: 주차마다 초안 1회 + (코드 검사에서 문제가 있을 때만) 심사·수정 1회.

import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const curriculumStages = [
  { week: 1, stage: '베이직', label: '1주차 · 베이직', focus: '기술 전체 흐름: 시작 자세 → 핵심 경로 → 사이드 컨트롤 마무리' },
  { week: 2, stage: '디테일', label: '2주차 · 디테일', focus: '성공률을 가르는 그립, 무릎·다리 고정, 발 위치, 압박 디테일' },
  { week: 3, stage: '심화', label: '3주차 · 심화', focus: '상대의 주요 방어(니 쉴드·프레임 등)를 이 기술로 넘어가는 방법과 전환' },
  { week: 4, stage: '연습 및 롤링', label: '4주차 · 연습 및 롤링', focus: '드릴, 상대 반응별 문제 해결, 노기 통합, 저항 있는 스파링 적용' }
];

export function stageForWeek(weekNumber) {
  return curriculumStages.find((s) => s.week === Number(weekNumber)) || curriculumStages[3];
}

const REQUIREMENTS_MD = (() => {
  try { return readFileSync(resolve(ROOT, 'docs', 'REQUIREMENTS.md'), 'utf8'); } catch { return ''; }
})();

export const MISSION_LINE = '미션(최상위 원칙): 화중 님(블루벨트 0그랄 · 하프가드 주력)의 수준에 맞춰 기술을 설명하고, 핵심 디테일을 짚어 주며, "롤링에서 상대가 이렇게 나오면 → 이렇게 대응"까지 알려 주어 기초와 기본을 탄탄하게 만들어 주는 블랙벨트 개인 코치. 영상은 그 설명을 돕는 보조 자료일 뿐입니다.';

export const SYSTEM_ROLE = `${MISSION_LINE}
당신은 깊은 생체역학·실전 지식을 갖춘 블랙벨트 주짓수 코치이며, 블루벨트 0그랄(하프가드 주력, 월·수·금 오전 10:00 1시간 30분 수업, 도복·노기 병행)인 화중 님을 중학생에게 가르치듯 명쾌하고 쉽게 1:1 지도합니다.
전문가 수준의 깊이(왜 통하는지: 생체역학·지렛대·베이스·체중 배분·프레임·각도·그립·타이밍, 상대의 전형적 반응과 카운터, 블루벨트 흔한 실수와 실패 이유, 하프가드 게임 연계, 도복·노기 그립 차이)를 담되, 쉬운 말·짧은 문장·한 번에 한 개념·구체적 신체 단서로 풀어 쓰세요.
"자세를 잘 유지하세요", "중심을 잘 잡으세요" 같은 막연한 문장은 절대 쓰지 말고 반드시 어떻게·왜 그렇게 하는지 적으세요.
영상을 시간순으로 번역·요약하지 말고, 코치처럼 기술을 이해시켜 주세요. 영상은 그 이해를 돕는 근거이자 보조 자료입니다.
JSON 객체 하나만 출력합니다. 설명, 마크다운, 코드 펜스는 쓰지 않습니다.
입력으로 받은 영상·원문·챕터·자막에 있는 내용만 근거로 씁니다. 영상 ID, URL, 장면, 시간을 지어내지 않습니다.`;

export const MECHANICS_RULES = `역학 규칙:
1. 좌우는 한 주 안에서 하나로 고정합니다. action_guide.start에 "어느 손으로 상대 어느 다리를 잡아 내 어느 쪽으로 끄는지"를 밝히고, 모든 단계에서 같은 손·발·방향을 씁니다.
2. 다리를 끌어 넘긴 쪽과 내가 넘어가는 쪽은 같은 쪽입니다. 방향이 서로 반대가 되면 오류입니다.
3. 패스의 끝은 사이드 컨트롤입니다. 마운트와 섞지 않습니다.
4. 무릎 안쪽을 미는 동작은 상대 다리가 다시 서는 것을 막는 동작입니다. "무릎 안쪽을 밀어 상체를 접는다/꺾는다"라고 쓰지 않습니다. 상체는 가슴 압박, 벨트·깃, 어깨·머리 컨트롤로 눕힙니다.
5. 메인 영상의 자막 순서를 따릅니다. 자막이 없으면 챕터·설명에 적힌 순서만 쓰고, 장면 시간을 지어내지 않습니다.

자막 규칙:
6. 브리핑과 단계는 메인 영상 자막(transcript)에 실제로 나오는 동작·그립·순서만 따릅니다. 참고 영상 자막은 보충 설명에만 쓰고, 메인 영상의 순서를 참고 영상으로 바꾸지 않습니다.
7. 단계별 실행 가이드(action_guide.steps) 본문과 제목에는 (0:06–0:21) 같은 인라인 타임스탬프 나열을 쓰지 않습니다. 꼭 영상을 보면 이해가 쉬워지는 단계에만 video_cue: { time: 'M:SS', label: '이 장면에서 볼 포인트' }를 단계당 최대 1개 둡니다. 시간은 반드시 자막 줄 앞의 [분:초] 중에서만 고릅니다.
8. 자막이 "(메인 영상 자막 없음...)"이면 시간을 쓰지 말고 "대략"이라고 적습니다.
10. 영상은 제목이 아니라 자막·설명에 이번 주 디테일(부제목, 그립, 각도, 체중, 상대 반응, 마무리)이 실제로 나올 때만 근거로 씁니다. 초안과 심사는 그 자막에 나온 디테일만 인용합니다. 원리 영상 카드는 그 원리가 자막에 나오는 장면에서 시작하고, 자막이 없는 영상은 제목을 믿지 말고 검토 대상으로 둡니다.
9. 자막은 영어 자동자막이거나 받아쓰기라서 오타가 있을 수 있습니다. 뜻이 분명한 기술 용어로 읽되, 자막에 없는 동작을 추가하지 않습니다.`;

export const WRITING_RULES = `원리 영상 연결 규칙:
11. core_principles 4개를 쓴 뒤, 각 원리마다 principle_videos에 video_id, start(초, 정수), shows_ko(그 장면에서 보이는 내용 한 줄)를 씁니다. 순서는 원리 1~4와 같습니다.
12. video_id는 메인 영상, 참고 영상, 원리 영상 후보의 자막에 있는 ID만 씁니다. start는 그 영상 자막 줄의 [분:초]를 초로 바꾼 값입니다. 자막에 없는 시간은 쓰지 않습니다.
13. 그 원리가 실제로 설명되는 후보를 고르고, 그 설명이 시작되는 자막 시간을 start로 적습니다. 제목만 보고 고르지 않습니다.
14. 후보 자막 어디에도 그 원리가 없으면 메인 영상 video_id와, 원리 글에 적힌 메인 영상 시간 또는 메인 자막에서 그 내용이 시작되는 시간을 start로 씁니다.
15. shows_ko는 고른 영상의 그 자막 구간에 실제로 나오는 내용만 한국어 한 줄로 씁니다.

핵심 원리(개념) 규칙:
16. ai_summary.concepts에 이번 주 기술이 왜 통하는지 설명하는 개념을 1~3개 씁니다. 단계 순서나 단계별 실행 가이드, flow_steps를 다시 쓰지 않습니다. 개수는 정확히 이해하는 데 필요한 만큼만 쓰고, 적고 깊게 씁니다.
17. 각 개념은 title(개념을 한 문장으로), explanation(원리·역학·개념을 구체적으로 설명하는 존댓말), feel_check(매트에서 어떻게 느껴지는지 확인하는 한 줄), misunderstanding(흔한 오해 한 줄), steps(연결되는 이번 주 단계 번호만, 단계 내용은 반복하지 않음), key_terms(자막에서 찾을 영어 핵심 용어)를 가집니다.
18. 주차 단계에 맞춥니다. 1주차 베이직은 기술의 핵심 개념, 2주차 디테일은 더 세밀한 역학, 3주차 심화는 상대의 대응이 왜 통하고 어떤 개념이 그것을 이기는지, 4주차 연습 및 롤링은 언제 무엇을 고를지 판단하는 개념입니다. 같은 달의 이전 주차 개념을 반복하지 않습니다.
19. ai_summary.concept_clips는 개념마다가 아니라 그 주 핵심 원리 전체에 대해 2~3개입니다. 이 클립들이 함께 개념들을 설명해야 합니다. 각 클립은 video_id, start(초, 정수, 그 영상 자막 줄의 시간), concepts(보여 주는 개념 번호 배열), note_ko(어느 개념을 보여 주는지 적은 한 줄), key_terms(그 구간 자막에 실제로 나오는 용어)를 가집니다.
20. 개념 클립은 concept_clip_candidates, 메인 영상, 참고 영상, 원리 영상 후보 중에서 고르고, 자막이 있는 영상만 씁니다. start 앞뒤 20초 자막에 해당 개념이 실제로 설명되어야 합니다. 가능하면 쇼츠나 짧은 설명 영상을 우선하고, 메인 영상이 아닌 클립을 최소 1개 넣습니다. month_concept_clip_ids_used에 있는 ID는 같은 달 다른 주차에서 이미 썼으므로 쓰지 않습니다. 회원 전용 영상은 쓰지 않습니다.

작성 규칙:
- 중학생에게 설명하듯 쉽고 정확한 존댓말(~합니다/~하세요)로 씁니다. ~한다/~된다/~해요 말투는 쓰지 않습니다.
- action_guide.steps는 5~6개입니다. 각 step.text 안에 두 가지를 반드시 넣습니다: "상대가 …하면 → …하세요." 그리고 "흔한 실수: … 고치기: …".
- 이번 주 한 줄 목표(mat_briefing.goal): 기술 설명이 아니라 이번 주에 달성할 측정 가능한 결과를 정확히 한 문장, 50자 이하로 씁니다. 횟수나 시간을 숫자로 넣습니다. 예: "스파링에서 상대 두 다리를 한쪽으로 모아 뒤꿈치로 고정하기, 한 판에 1번 이상". 1주차는 기본 성공, 2주차는 디테일 성공, 3주차는 상대 대응을 뚫는 성공, 4주차는 실전 롤링에서의 성공 비율로 점차 높입니다.
- 1분 매트 브리핑은 도장 문 앞에서 30초 안에 읽을 수 있게 씁니다. 각 항목은 한 줄입니다.
  - body_cue: 오늘 기억할 몸의 느낌 1개, 45자 이하. 예: "뒤꿈치가 무거워야 합니다."
  - avoid_mistake: 피할 실수 1개, 45자 이하.
  - sparring_cue: 오늘 스파링 미션 1개, 횟수나 시간을 숫자로 넣어 65자 이하.
  - mental_picture: 핵심 장면을 한 장의 그림처럼 떠올리게 하는 한 줄, 50자 이하. 동작 순서를 쓰지 않습니다.
  - entry_note: 선택 항목. 단계별 실행 가이드와 노기 적응에 없는 도복·노기 차이가 있을 때만 55자 이하의 한 줄로 쓰고, 없으면 생략합니다.
  - flow_steps, entry_gi, entry_nogi, key_detail은 쓰지 않습니다. 동작 순서는 action_guide.steps에만 씁니다.
  - goal과 브리핑의 모든 항목은 action_guide.steps의 문구를 복사하지 말고, 단계 및 ai_summary.concepts와 내용이 어긋나지 않게 씁니다. 예전 예시의 브리핑 형식은 따르지 않습니다.
- 각 단계는 무엇을 하는지, 상대가 어떻게 반응하면 어떻게 대응하는지, 그 단계에서 가장 중요한 점을 구체적으로 씁니다.
- conditioning_program은 이번 달 기술의 움직임에 맞춘 몸풀기와 근력운동을 세트·횟수·목적과 함께 씁니다.
- nogi_adaptation은 도복 그립을 노기에서 무엇으로 바꾸는지 씁니다.
- 모든 영상·원문 제목의 title_ko는 자연스러운 한국어로 씁니다. 영어 원제를 그대로 두지 않습니다.
- 번역은 원문에 있는 기술 내용만 옮기고 광고 문구는 뺍니다.`;

export const RUBRIC = `심사 기준 (하나라도 어기면 고칩니다):
1. 단계가 메인 영상 자막의 동작·순서와 맞고, 적힌 시간이 자막에 실제로 있는 시간인가. 브리핑과 한 줄 목표는 단계 문구를 반복하지 않으면서 단계·핵심 원리와 일치하는가.
2. 좌우·방향이 처음부터 끝까지 일관되고, 마무리가 사이드 컨트롤인가.
3. 모든 단계에 상대 반응과 대응, 흔한 실수와 고치는 법이 있는가.
4. 이번 주 단계(베이직/디테일/심화/연습 및 롤링)에 맞는가.
5. 존댓말인가, title_ko가 모두 한국어인가.
6. 12월 기준 예시보다 구체적인가.`;

export const OUTPUT_SCHEMA = {
  subtopic: '주차 부제목',
  tags: ['태그 3~6개'],
  coach_brief: {
    when_and_why: {
      situation: '롤링의 어떤 상황에서 이 기술이 나오는지',
      trigger: '이 기술을 시작해야 하는 구체적 신호(상대 자세·거리·무게)',
      why_choose_over_alternatives: '다른 패스/공격 대신 이 기술을 고르는 이유'
    },
    fundamentals: [{
      skill: '이 기술이 의존하는 기본기(자세·베이스·프레임·힙 무브먼트·그립·압박 중 하나, 2~4개)',
      why_needed: '이 기본기가 없으면 기술이 왜 무너지는지',
      check: '내가 이 기본기를 갖추었는지 매트에서 확인하는 법',
      build: '이 기초를 탄탄하게 다지는 구체적 연습법'
    }],
    level_guide: {
      half_guard_link: '블루벨트 0그랄 · 하프가드 주력 게임과 이 기술이 어떻게 연결되는지',
      master_now: '지금 단계에서 반드시 몸에 익혀야 할 핵심',
      postpone: '지금 욕심내지 말고 나중에 미뤄도 되는 고급 변형/디테일'
    }
  },
  action_guide: {
    reference_video_title: '메인 영상 제목 (채널명)',
    start: '시작 자세와 좌우 기준',
    steps: [{ title: '1단계 · 짧은 제목(타임스탬프 넣지 않음)', text: '무엇을 왜 하는지 코치 설명. 상대가 …하면 → …하세요. 흔한 실수: … 고치기: …', video_cue: { time: 'M:SS (선택, 꼭 필요한 단계에만 1개)', label: '이 장면을 보세요 안내 한 줄' } }],
    reactions: [{ if: '롤링에서 상대가 이렇게 나오면 (최소 3~5개: 전형적 방어·카운터·실패 시 대처 포함)', then: '→ 이렇게 대응 (구체적 신체 위치·순서)', why: '생체역학적 이유' }],
    most_important: ['핵심 1~2개']
  },
  ai_summary: {
    core_principles: ['핵심 원리 4개'],
    key_grips: ['그립명 — 잡는 위치와 역할 (3~4개)'],
    common_mistakes: ['흔한 실수 4개'],
    transition_links: [{ from: '상황', to: '대응', note: '순서와 이유' }]
  },
  nogi_adaptation: {
    video: { video_id: '입력의 nogi_video.video_id (메인 영상과 달라야 함)', start: 0, title_ko: '노기 영상 한국어 제목' },
    summary: '별도 노기 영상 자막을 바탕으로 도복과 무엇이 달라지는지 1~2문장 (적합한 노기 영상이 없으면 no_video_available: true로 솔직히 적음)',
    grip_swaps: [{ gi: '도복 그립', nogi: '노기 대체 컨트롤(언더훅·손목·정강이·발목 등)' }],
    reaction_changes: '노기에서 상대 반응이 어떻게 달라지는지(미끄러움, 다리 얽기 위협, 스크램블 등)',
    stays_same: '도복과 노기에서 변하지 않는 핵심 역학 1문장',
    tips: ['노기 적용 팁 1~2개']
  },
  mat_briefing: {
    goal: '이번 주차 단계에서 달성할 측정 가능한 결과, 숫자가 있는 한 문장 (50자 이하)',
    body_cue: '오늘 기억할 몸의 느낌 1개 (45자 이하)',
    avoid_mistake: '피할 실수 1개 (45자 이하)',
    sparring_cue: '숫자가 있는 오늘 스파링 미션 1개 (65자 이하)',
    mental_picture: '핵심 장면 한 장, 순서 없이 한 줄 (50자 이하)',
    entry_note: '선택: 단계에 없는 도복·노기 차이만 한 줄 (없으면 생략, 55자 이하)',
    mental_image: {
      short_explains: '브리핑 쇼츠 자막을 바탕으로 이 쇼츠가 무엇을 보여 주는지 1~2문장',
      hold_picture: '드릴과 롤링 중 머릿속에 담을 그림과 왜 그 그림이 중요한지 1~2문장',
      watch_points: '이 쇼츠에서 눈여겨볼 신체 위치·체중 방향·상대 골반 움직임 1~2문장'
    },
    shorts_cue: '입력의 쇼츠에서 볼 장면 한 줄 (쇼츠가 없으면 빈 문자열)',
    membership_watch_focus: '멤버십 과제 영상에서 집중해서 볼 점 한 줄'
  },
  conditioning_program: {
    title: '제목',
    warmup: [{ name: '동작', prescription: '세트·횟수', purpose: '기술과의 연결' }],
    strength: [{ name: '운동', prescription: '세트·횟수·휴식', purpose: '기술과의 연결' }],
    recovery_tip: '회복 한 줄'
  },
  practice_program: {
    title: '주간 코치 연습 프로그램 제목',
    duration_min: 20,
    isolated_drills: [{
      title: '분리 드릴 이름(영상에서 나온 핵심 디테일 1개에 집중)',
      setup: '시작 자세와 연습 방법(단계를 반복하지 말고 필요하면 2단계처럼 번호로만 참조)',
      reps: '세트·횟수 또는 시간',
      resistance: '파트너 저항 단계 (예: 0% → 30% → 50%)',
      feel_cue: '제대로 되고 있을 때 몸에서 느껴야 할 기준 한 줄',
      source_video: { video_id: '이 디테일이 나온 영상 ID', title_ko: '영상 한국어 제목', start: 0, note: '어느 디테일인지 한 줄' }
    }],
    situational_sparring: {
      start_position: '시작 포지션',
      goal: '이번 주 스파링 목표',
      top_win: '위쪽(공격자) 승리 조건',
      bottom_win: '아래쪽(가드) 승리 조건',
      rounds: '라운드 수와 시간 (예: 3분 × 4라운드)'
    },
    troubleshooting: [{
      issue: '실전 롤링에서 자주 막히는 상황',
      instructor_warning: '영상 속 강사들이 경고하는 실수',
      top_player_habit: '잘하는 사람들이 다르게 하는 디테일',
      counter_and_fix: '상대의 흔한 대응과 해결 방법'
    }],
    progression: '1~4주차 저항 상승 흐름과 내 주 게임플랜(하프가드·Z가드·SLX·X가드·클로즈드 가드) 연계',
    self_check: '다음 단계로 넘어가도 된다는 자가 점검 기준'
  },
  ai_summary_concepts_note: 'ai_summary 안에 concepts(1~3개)와 concept_clips(주차 공용 2~3개)를 씁니다.',
  concepts_example: [{ title: '개념 제목', explanation: '왜 통하는지 설명', feel_check: '매트에서 확인 한 줄', misunderstanding: '흔한 오해 한 줄', steps: [2, 3], key_terms: ['english term'] }],
  concept_clips_example: [{ video_id: '후보 자막에 있는 video_id', start: 0, concepts: [1], note_ko: '개념 1 · 이 구간이 보여 주는 내용', key_terms: ['english term'] }],
  principle_videos: [{ principle_index: 1, video_id: '후보 자막에 있는 video_id', start: 0, shows_ko: '그 시작 지점에서 이 원리가 어떻게 보이는지 한 줄', title_ko: '한국어 제목' }],
  videos: [{ video_id: '입력과 동일', title_ko: '한국어 제목', reference_note: '참고 영상만: 보충 내용 한 줄', reason: '볼 점 1~2문장', timestamp_labels: [{ time: '입력 챕터 시간', label: '한국어 구간 설명' }] }],
  translated_sources: [{ original_url: '입력과 동일', title_ko: '한국어 제목', original_excerpt: '원문 1~2문장', translation_ko: ['문단 1', '문단 2', '문단 3'], key_comments: [{ label: '라벨', text: '연습 포인트' }] }]
};

let goldCache = null;
/** Trimmed December gold example: structure and depth only, to save tokens. */
export function goldExample(weekNumber) {
  if (!goldCache) {
    try { goldCache = JSON.parse(readFileSync(resolve(ROOT, 'data/months/2026-12.json'), 'utf8')); } catch { goldCache = { weeks: [] }; }
  }
  const w = (goldCache.weeks || []).find((x) => Number(x.week_number) === Number(weekNumber)) || goldCache.weeks?.[0];
  if (!w) return null;
  const cut = (s, n) => (typeof s === 'string' && s.length > n ? s.slice(0, n) + '…' : s);
  const step = w.action_guide?.steps?.[1] || w.action_guide?.steps?.[0] || {};
  return {
    note: '2026-12 수작업 기준 예시(일부). 깊이와 말투의 기준이며, 단계별 반응·실수 형식은 작성 규칙을 따릅니다.',
    subtopic: w.subtopic,
    note_briefing: '목표와 매트 브리핑은 새 작성 규칙을 따릅니다. 동작 순서를 반복하지 않습니다.',
    action_guide: {
      start: cut(w.action_guide?.start, 220),
      step_example: { title: step.title, text: step.text },
      reaction_example: w.action_guide?.reactions?.[0],
      most_important: w.action_guide?.most_important
    },
    conditioning_example: w.conditioning_program?.strength?.[0],
    nogi_example: w.nogi_adaptation?.grip_swaps?.[0]
  };
}

function stageLine(weekNumber) {
  const s = stageForWeek(weekNumber);
  return `이번 주 단계: ${s.label} — ${s.focus}`;
}

export function buildDraftMessages({ monthId, weekNumber, technique, profileNotes, input, previousWeeks, evidence }) {
  const system = [SYSTEM_ROLE, MECHANICS_RULES, WRITING_RULES, '전체 요구사항 체크리스트 (docs/REQUIREMENTS.md):\n' + REQUIREMENTS_MD, `학습자: ${profileNotes}`].join('\n\n');
  const user = [
    `${monthId} ${weekNumber}주차 학습 노트를 작성하세요. 이번 달 기술: ${technique?.name_ko} (${technique?.name_en}).`,
    stageLine(weekNumber),
    '출력 스키마:',
    JSON.stringify(OUTPUT_SCHEMA),
    '12월 기준 예시:',
    JSON.stringify(goldExample(weekNumber)),
    '이전 주차 요약(반복하지 마세요):',
    JSON.stringify(previousWeeks || []),
    '입력(영상·쇼츠·멤버십·원문은 코드가 이미 골랐습니다. 영상과 쇼츠를 바꾸지 마세요):',
    JSON.stringify(input),
    '메인 영상 근거(챕터·설명·메인 자막 전체·참고 영상 자막 발췌·멤버십 자막):',
    JSON.stringify(evidence)
  ].join('\n');
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

export function buildFlashJudgeMessages({ monthId, weekNumber, draft, codeIssues, evidence }) {
  const system = [
    MISSION_LINE,
    '당신은 까다로운 블랙벨트 주짓수 심사 코치입니다. JSON 객체 하나만 출력합니다.',
    '전체 요구사항 체크리스트 (docs/REQUIREMENTS.md):\n' + REQUIREMENTS_MD,
    '심사 기준: R01~R24 모든 항목과 전문가 깊이 기준. R23 현재 규칙(이전의 "주당 멤버십 영상 2개 이상" 규칙은 폐기되었습니다. 메인·참고·개념 클립·쇼츠·노기에 멤버십 영상이 없다는 이유로 탈락시키지 마세요): 멤버십 영상은 주차별 시청 과제 카드 1개(링크)로만 있어야 하며, 참고 영상·개념 클립·노기 영상에 멤버십 영상이 들어가 있으면 탈락입니다(멤버십이 메인 기술 영상인 경우만 예외). R24: 월 핵심 멤버십 영상이 주차 과제와 같거나 같은 멤버십 영상이 한 달에 두 번 나오면 탈락입니다. 심사 기준은 R01~R24입니다. 특히 어떤 섹션이든 유튜브 영상을 단순 의역·시간순 요약하고 있으면 무조건 pass: false(R22)로 탈락시키세요. (생체역학/이유/상대 반응·카운터/블루벨트 실수/하프가드 연계/도복·노기 차이/중학생도 이해할 쉬운 문장/막연한 표현 금지/모든 단계에 이유 포함)을 엄격히 채점하세요.',
    '막연하거나 일반적인 문장, 이유 없는 단계, 단계 문구 반복, 자막 근거 없는 내용, 노기·쇼츠·연습 프로그램의 중복이 하나라도 있으면 pass: false로 판정하세요.'
  ].join('\n\n');
  const user = JSON.stringify({
    month: monthId,
    week: weekNumber,
    code_issues: codeIssues,
    draft,
    transcripts_summary: {
      main_excerpt: String(evidence.transcript || '').slice(0, 4000),
      nogi_excerpt: String(evidence.nogi_video_transcript?.transcript || '').slice(0, 3000),
      short_excerpt: String(evidence.briefing_short_transcript?.transcript || '').slice(0, 2000)
    },
    output_schema: {
      pass: false,
      scores: { R01: 'pass|fail', R02: 'pass|fail', R03: 'pass|fail', R05: 'pass|fail', R06: 'pass|fail', R07: 'pass|fail', R08: 'pass|fail', R09: 'pass|fail', R10: 'pass|fail', R11: 'pass|fail', R18: 'pass|fail' },
      failing_ids: ['R03', 'R18'],
      critique: ['[R18] 2단계: 왜 이 각도로 들어가야 하는지 생체역학 이유가 빠져 있습니다. 구체적으로 고치세요.']
    }
  });
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

export function buildSelectionCheckMessages({ monthId, weekNumber, technique, subtopic, evidence }) {
  const system = MISSION_LINE + '\n당신은 블랙벨트 주짓수 코치입니다. 선정된 영상들(메인·참고·개념 클립·노기·쇼츠)의 자막이 이번 주 주제와 맞는지 검토해 JSON 객체 하나만 출력합니다.';
  const user = JSON.stringify({
    month: monthId,
    week: weekNumber,
    technique,
    subtopic,
    main_transcript_head: String(evidence.transcript || '').slice(0, 3000),
    references: (evidence.reference_transcripts || []).map((r) => ({ video_id: r.video_id, available: r.available, head: String(r.transcript || '').slice(0, 1200) })),
    concept_clips: (evidence.concept_clip_transcripts || []).map((c) => ({ video_id: c.video_id, title: c.title, head: String(c.transcript || '').slice(0, 1200) })),
    nogi: evidence.nogi_video_transcript ? { video_id: evidence.nogi_video_transcript.video_id, title: evidence.nogi_video_transcript.title, head: String(evidence.nogi_video_transcript.transcript || '').slice(0, 1500) } : null,
    short: evidence.briefing_short_transcript ? { video_id: evidence.briefing_short_transcript.video_id, title: evidence.briefing_short_transcript.title, transcript: String(evidence.briefing_short_transcript.transcript || '').slice(0, 1500) } : null,
    output_schema: {
      overall_ok: true,
      nogi_ok: true,
      short_ok: true,
      notes: ['각 영상에서 이번 주 코칭에 꼭 써야 할 핵심 디테일과 주의할 불일치(있으면)']
    }
  });
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

export function buildJudgeReviseMessages({ monthId, weekNumber, draft, issues, evidence, benchmark }) {
  const system = [SYSTEM_ROLE, MECHANICS_RULES, WRITING_RULES, RUBRIC, '전체 요구사항 체크리스트 (docs/REQUIREMENTS.md):\n' + REQUIREMENTS_MD].join('\n\n');
  const user = [
    `${monthId} ${weekNumber}주차 초안을 심사하고, 문제가 있으면 고친 전체 주차를 돌려주세요.`,
    stageLine(weekNumber),
    '코드 검사에서 찾은 문제:',
    JSON.stringify(issues),
    '메인 영상 근거:',
    JSON.stringify(evidence),
    '12월 기준 예시:',
    JSON.stringify(benchmark ?? goldExample(weekNumber)),
    '초안:',
    JSON.stringify(draft),
    '고정 항목: ai_summary.core_principles는 비어 있지 않은 문자열 정확히 4개로 유지하세요. 초안의 ai_summary.principle_videos 4개와 같은 순서로 대응합니다.',
    '코드가 선택한 주간 영상, 멤버십 영상, 쇼츠는 추가·삭제·교체하거나 순서를 바꾸지 마세요. 원리 카드와 핵심 원리 개념·개념 클립은 예외입니다. 코드 검사에 핵심 원리 개념 문제가 있으면 concepts와 concept_clips를 규칙 16~20에 맞게 고치세요. 코드 검사에 원리 카드 불일치가 있으면, 그 원리의 video_id와 start(초)와 shows_ko를 후보 자막에 맞게 고치세요. 후보는 메인·참고·원리 영상뿐입니다. 어느 후보도 그 원리를 보여 주지 않으면 메인 영상과 그 원리의 시간으로 두세요. 불일치가 없는 원리 카드는 그대로 두세요.',
    '출력 형식: {"errors":["남은 문제"], "week": 초안과 같은 구조의 전체 주차}. 문제가 없으면 week에 초안을 그대로 넣습니다.'
  ].join('\n');
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

export const MONTH_SKELETON_SYSTEM = `${MISSION_LINE}\n당신은 블루벨트 0그랄(하프가드 주력) 화중 님을 지도하는 블랙벨트 주짓수 코치이자 커리큘럼 설계자입니다. JSON 객체 하나만 출력합니다.
한 달에 기술 하나를 고르고, 1주차 베이직 · 2주차 디테일 · 3주차 심화 · 4주차 연습 및 롤링으로 나눕니다.
지난달 기술과 겹치지 않게 하고, 블루벨트 0그랄 수준에 맞춥니다. 한국어는 존댓말로 씁니다.`;

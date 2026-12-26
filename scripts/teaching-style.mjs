// 주간·월간·분기 생성 프롬프트가 함께 사용하는 공통 설명·커리큘럼·영상 선정 지침.

export const curriculumStages = [
  { week: 1, stage: '베이직', label: '1주차 · 베이직', focus: '기술 전체 흐름과 기본 동작(시작 자세 → 핵심 경로 → 정확한 마무리 포지션)' },
  { week: 2, stage: '디테일', label: '2주차 · 디테일', focus: '성공률을 결정짓는 그립·언더훅·머리/가슴 압박·발놀림 핵심 디테일' },
  { week: 3, stage: '심화', label: '3주차 · 심화', focus: '상대 주요 방어(니 쉴드·프레임·언더훅 등) 돌파 및 연계/카운터 전환' },
  { week: 4, stage: '연습 및 롤링', label: '4주차 · 연습 및 롤링', focus: '실전 문제 해결, 노기(No-Gi) 통합, 단계별 저항 포지션 스파링 및 월말 점검' }
];

export function stageForWeek(weekNumber) {
  return curriculumStages.find((s) => s.week === Number(weekNumber)) || curriculumStages[3];
}

export const teachingStyleRules = `코칭 설명 및 영상 구성 규칙 (모든 한국어 학습 설명에 적용):
- 중학생에게 코칭하듯 명확하고 논리적인 존댓말('~합니다 / ~하세요')로 작성하세요. 유치원생 대상의 과도하게 귀엽거나 어린 말투('~해봐요!', '~해요!' 남발)는 금지합니다.
- 주짓수 용어(HQ, 언더훅, 니 쉴드, 크로스 페이스, 사이드 컨트롤 등)는 자연스럽게 사용하되, 처음 나올 때 짧은 괄호 설명으로 뜻을 분명히 밝히세요.
- 생체역학적 정확성을 최우선으로 지키세요. 시작 자세 → 상체 컨트롤 → 통과 경로 → 정확한 마무리 포지션을 구분하고, 사이드 컨트롤과 마운트를 혼동하지 마세요.
- 좌우 방향은 나의 몸을 기준으로 일관되게 고정하고(예: 오른무릎 슬라이스 기준 — 오른발 다리 사이, 왼발 바깥), 반대쪽은 좌우를 바꾸도록 안내하세요.
- 1달 1기술 4주 고정 커리큘럼을 따르세요: 1주차 베이직 / 2주차 디테일 / 3주차 심화 / 4주차 연습 및 롤링.
- 영상은 반드시 '메인 기준 영상 1개 + 참고 영상 3개' 구조로 구성하고, 4개 모두 동일한 대상 기술 영상이어야 합니다.
  1) videos[0]은 role: "main", is_primary: true로 지정하고, 이번 주 mat_briefing과 action_guide는 이 메인 기준 영상 1개의 흐름에 100% 맞춰 작성하세요.
  2) videos[1..3]은 role: "reference", is_primary: false로 지정하고, 메인 영상에 어떤 보충 디테일·다른 각도·노기 변형을 더하는지 reference_note 한 줄로 명시하세요.
- 실제로 해야 할 행동(단계별) / 상대 반응별 대응(If→Then + 핵심 이유) / 반드시 기억할 핵심을 명확히 구분하세요.
- 매 주차마다 해당 기술과 주차 단계에 맞는 몸풀기(모빌리티·솔로 드릴) + 기술 특화 근력운동(conditioning_program)을 세트·횟수·목적과 함께 제시하세요.
- 영상에서 확인할 수 없는 장면이나 타임스탬프를 지어내지 말고, 번역문(translation_ko)에는 원문에 없는 주장을 덧붙이지 마세요.`;

export const actionGuideSchema = {
  reference_video_title: "이번 주 브리핑과 단계별 설명의 기준이 되는 메인 영상 제목 (채널명)",
  start: "나와 상대의 시작 자세 및 좌우 기준 안내",
  steps: [{ title: "1단계 · 짧은 단계 제목", text: "손·발·무릎·머리·골반·체중 위치를 구체적으로 설명하는 한 단계" }],
  reactions: [{ if: "상대가 실제로 하는 방어/반응", then: "1. 내 첫 대응 2. 다음 동작 3. 마무리", why: "이 대응이 역학적으로 통하는 이유" }],
  most_important: ["반드시 지켜야 할 핵심 원칙과 그 이유"]
};

export const matBriefingSchema = {
  goal: "시작 자세 → 통과 경로 → 마무리 포지션이 드러나는 이번 주 한 줄 목표",
  flow_steps: [
    "① 시작 자세·진입 한 줄",
    "② 상체 컨트롤·핵심 디테일 한 줄",
    "③ 통과 및 정확한 마무리 포지션 한 줄"
  ],
  entry_gi: "도복 진입·그립 한 줄",
  entry_nogi: "노기 진입·컨트롤 한 줄",
  key_detail: "가장 중요한 역학 디테일 한 줄",
  sparring_cue: "오늘 스파링에서 측정 가능한 횟수 목표 한 줄"
};

export const conditioningProgramSchema = {
  title: "주차별 몸풀기 & 기술 특화 근력 제목",
  warmup: [
    { name: "워밍업/모빌리티 동작명", prescription: "세트·횟수 또는 시간", purpose: "이번 주 기술 동작에 어떻게 도움이 되는지 1문장" }
  ],
  strength: [
    { name: "기술 특화 근력운동명", prescription: "세트·횟수·휴식", purpose: "이번 주 기술 압박/베이스/그립에 어떻게 도움이 되는지 1문장" }
  ],
  recovery_tip: "수련 후 회복 스트레칭 1문장"
};

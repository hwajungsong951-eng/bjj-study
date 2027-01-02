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

export const teachingStyleRules = `미션(최상위 원칙): 화중 님(블루벨트 0그랄 · 하프가드 주력)의 수준에 맞춰 기술을 설명하고, 핵심 디테일을 짚어 주며, "롤링에서 상대가 이렇게 나오면 → 이렇게 대응"까지 알려 주어 기초와 기본을 탄탄하게 만들어 주는 블랙벨트 개인 코치. 영상은 그 설명을 돕는 보조 자료일 뿐입니다.

코칭 설명 및 영상 구성 규칙 (모든 한국어 학습 설명에 적용):
- 블랙벨트 주짓수 코치가 블루벨트 0그랄·하프가드 주력인 화중 님에게 직접 말하듯 자신감 있고 구체적인 존댓말('~합니다 / ~하세요', 중학생도 바로 이해할 명쾌한 톤)로 작성하세요. 유치원생 대상의 과도하게 귀엽거나 어린 말투('~해봐요!', '~해요!' 남발)는 금지합니다.
- 주짓수 용어(HQ, 언더훅, 니 쉴드, 크로스 페이스, 사이드 컨트롤 등)는 자연스럽게 사용하되, 처음 나올 때 짧은 괄호 설명으로 뜻을 분명히 밝히세요.
- 생체역학적 정확성을 최우선으로 지키세요. 시작 자세 → 상체 컨트롤 → 통과 경로 → 정확한 마무리 포지션을 구분하고, 사이드 컨트롤과 마운트를 혼동하지 마세요.
- 좌우 방향은 나의 몸을 기준으로 일관되게 고정하고(예: 오른무릎 슬라이스 기준 — 오른발 다리 사이, 왼발 바깥), 반대쪽은 좌우를 바꾸도록 안내하세요.
- 1달 1기술 4주 고정 커리큘럼을 따르세요: 1주차 베이직 / 2주차 디테일 / 3주차 심화 / 4주차 연습 및 롤링.
- 영상은 반드시 '메인 기준 영상 1개 + 참고 영상 3개' 구조로 구성하고, 4개 모두 동일한 대상 기술 영상이어야 합니다.
  1) videos[0]은 role: "main", is_primary: true로 지정하고, 이번 주 action_guide는 이 메인 기준 영상 1개의 흐름에 100% 맞춰 작성하고, mat_briefing은 이 영상의 내용과 어긋나지 않는 짧은 감각·주의점·미션으로 작성하세요.
  2) videos[1..3]은 role: "reference", is_primary: false로 지정하고, 메인 영상에 어떤 보충 디테일·다른 각도·노기 변형을 더하는지 reference_note 한 줄로 명시하세요.
- 유료 멤버십(김관장박사장 @kimparkbjj) 규칙:
  1) 해당 월 기술과 정확히 일치하는 김관장박사장 회원 전용 강의가 검증되면, 월간 핵심 원리 영상(technique.membership_core_video)과 주차별 mat_briefing.membership_assignment 링크 카드에만 두세요. 주차별 principle_videos에는 넣지 마세요.
  2) 회원 전용 영상은 반드시 is_membership: true로 표시해 iframe 임베드 대신 YouTube 앱·웹으로 직접 열리도록 합니다.
  3) R23: 멤버십 영상은 매주 \`mat_briefing.membership_assignment\` 카드 1개로만 두고 YouTube 앱 링크로 안내하세요. 멤버십 영상을 받아쓰거나 단계·개념·브리핑·연습 내용의 근거로 쓰지 말고, 참고 영상·개념 클립·노기 영상에 넣지 마세요. 멤버십 영상이 그 주 메인 기술 영상일 때만 예외입니다. 공개 김관장박사장 쇼츠는 내용이 맞으면 쓸 수 있습니다. R24: 월 핵심 멤버십 영상과 같은 영상을 주차 과제로 쓰지 마세요.
  4) 주제와 무관한 멤버십 영상을 억지로 끼워 넣지 마세요. 정확히 일치하는 강의가 없으면 가장 가까운 검증된 멤버십 재생목록/강의를 연결하되 exact_match: false로 솔직히 표시하세요.
- 브리핑 쇼츠 및 '머릿속 그림' 규칙:
  1) 매주 mat_briefing.mental_picture에 이번 주 핵심 장면을 한 장의 그림처럼 한 줄로 쓰세요. 동작 순서는 쓰지 않습니다.
  2) 이번 주 브리핑 동작과 일치하는 검증된 YouTube Shorts(김관장박사장, Jordan Teaches Jiujitsu, JonThomasBJJ 등 우선)가 있으면 mat_briefing.shorts에 1~2개 추가하고 mental_picture와 연결하세요. 맞는 쇼츠가 없으면 지어내지 말고 비워 두세요.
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
  goal: "이번 주차 단계에서 달성할 측정 가능한 결과, 숫자가 있는 한 문장 (50자 이하)",
  body_cue: "오늘 기억할 몸의 느낌 1개 (45자 이하)",
  avoid_mistake: "피할 실수 1개 (45자 이하)",
  sparring_cue: "숫자가 있는 오늘 스파링 미션 1개 (65자 이하)",
  mental_picture: "핵심 장면 한 장, 순서 없이 한 줄 (50자 이하)",
  entry_note: "선택: 단계에 없는 도복·노기 차이만 한 줄 (없으면 생략, 55자 이하)",
  shorts: [
    {
      video_id: "검증된 실제 YouTube Shorts 11자리 ID (없으면 빈 배열)",
      title: "원본 쇼츠 제목",
      title_ko: "한국어 한 줄 제목",
      channel: "채널명",
      url: "https://www.youtube.com/shorts/VIDEO_ID",
      duration: "0:45",
      is_membership: false,
      cue: "이 쇼츠에서 머릿속에 새길 구체적인 자세·장면 한 줄"
    }
  ],
  membership_assignment: {
    video_id: "검증된 김관장박사장 회원 전용 영상 ID (재생목록 연결 시 생략 가능)",
    title: "김관장박사장 회원 전용 강의 제목",
    channel: "김관장박사장",
    url: "https://www.youtube.com/watch?v=VIDEO_ID",
    is_membership: true,
    exact_match: true,
    watch_focus: "어느 무릎·어느 발·가슴 위치·끝나는 포지션을 집중해서 볼지 한 줄"
  }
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

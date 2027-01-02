# bjj-study 콘텐츠·기능 요구사항 체크리스트

> **미션 (모든 규칙의 최상위 원칙):**
> 화중 님(블루벨트 0그랄 · 하프가드 주력)의 수준에 맞춰 기술을 설명하고, 핵심 디테일을 짚어 주며, "롤링에서 상대가 이렇게 나오면 → 이렇게 대응"까지 알려 주어 **기초와 기본을 탄탄하게** 만들어 주는 블랙벨트 개인 코치. **영상은 그 설명을 돕는 보조 자료일 뿐입니다.**

모든 주차 생성(Phase A/B), 자동 검사, 최종 검토는 이 문서를 단일 기준으로 삼습니다.

| ID | 규칙 (한 줄 요약) | 자동 검사 |
| --- | --- | --- |
| R01 | 2026-12 수작업 기준 이상의 구체성과 생체역학적 정확성을 유지합니다(좌우 일관, 패스 마무리는 사이드 컨트롤, 무릎 안쪽 밀기 오해 금지). | `generate-week.mjs:mechanicalIssues` |
| R02 | 한국어 존댓말(`~합니다/~하세요`)로 중학생을 지도하듯 구체적이고 명확하게 씁니다(평서형·어린 말투 금지, 모든 `title_ko` 한국어). | `generate-week.mjs:mechanicalIssues` |
| R03 | AI가 코치처럼 기술을 설명하고 영상은 이해를 돕는 보조로 씁니다. 단계별 실행 가이드(`action_guide.steps`)에 인라인 타임스탬프 나열을 넣지 않고, 꼭 필요한 단계에만 `video_cue` 포인터를 최대 1개 둡니다. | `briefing-check.mjs:validateCoachStyle` |
| R04 | 매주 메인 영상 1개(`role: "main"`) + 같은 기술의 참고 영상 3개(`role: "reference"`)를 제목이 아니라 자막·설명 근거로 고릅니다. | `content-match.mjs:reviewWeekSelection` |
| R05 | 핵심 원리(`ai_summary.concepts`)는 단계 반복 없이 기술이 왜 통하는지 1~3개 개념으로 설명하고, 주차 공용 `concept_clips` 2~3개를 자막 창(±20초)으로 검증합니다(메인 외 최소 1개, 같은 달 중복 금지). | `content-match.mjs:validateConceptSection` |
| R06 | 이번 주 한 줄 목표(`mat_briefing.goal`)는 기술 설명이 아니라 주차 단계에 맞는 측정 가능한 결과를 숫자가 있는 한 문장(50자 이하)으로 씁니다. | `briefing-check.mjs:validateBriefing` |
| R07 | 1분 매트 브리핑은 도장 문 앞에서 30초 안에 읽을 수 있게 `body_cue`·`avoid_mistake`·숫자가 있는 `sparring_cue`·한 줄 `mental_picture`만 쓰고 `flow_steps`와 중복 블록을 없앱니다. | `briefing-check.mjs:validateBriefing` |
| R08 | `mat_briefing.mental_image`는 실제 `/shorts/` 자막을 바탕으로 쇼츠 내용(`short_explains`), 머릿속에 담을 그림과 이유(`hold_picture`), 볼 포인트(`watch_points`)를 설명하며 단계 문구를 반복하지 않습니다. | `briefing-check.mjs:validateMentalImage` |
| R09 | 노기 적용(`nogi_adaptation`)은 도복 메인과 다른 별도의 검증된 노기 영상(oEmbed 200 + 자막)을 근거로 그립 대체, 상대 반응 변화, 공통 원리를 쓰고 시작 시간 1개를 연결합니다(적합 영상이 없으면 솔직히 명시). | `briefing-check.mjs:validateNogiAdaptation` |
| R10 | 주간 연습 프로그램(`practice_program`)은 그 주 모든 영상 자막을 종합한 코치의 연습 계획(분리 드릴 2~4개·저항 단계, 상황 스파링, 실전 문제 해결, W1~W4 게임플랜 연계, 승급 자가점검)으로 쓰며 단계는 번호로만 참조합니다. | `briefing-check.mjs:validatePracticeProgram` |
| R11 | 목표·브리핑·머릿속 이미지·핵심 원리·단계별 가이드·노기 적용·연습 프로그램이 서로 문구를 복사하거나 같은 내용을 반복하지 않습니다(n-gram 중복 한도 준수). | `briefing-check.mjs:validateBriefing / validateMentalImage / validateNogiAdaptation / validatePracticeProgram` |
| R12 | `data/roadmaps/2027.json`의 월별 기술 순서와 4주 단계(W1 베이직 · W2 디테일 · W3 심화 · W4 연습 및 롤링)를 따릅니다. | `manual` |
| R13 | 김관장박사장 멤버십 영상은 다른 달에서 재사용하지 않고, iframe 임베드 없이 YouTube 앱으로 열리게 합니다(`is_membership: true`). 멤버십 영상은 받아쓰지 않고 내용의 근거로도 쓰지 않습니다. 예외는 멤버십 영상이 그 주의 메인 기술 영상으로 선택된 경우뿐이며, 그때만 박스에서 받아써 내용에 씁니다. | `membership-history.mjs` / `validate-data.mjs` |
| R14 | `mat_briefing.shorts`와 쇼츠 개념 클립은 실제 `/shorts/`로 유지되는(HTTP 200) 검증된 URL만 씁니다. | `youtube-evidence.mjs:isRealShort` / `validate-data.mjs` |
| R15 | 영상 ID, URL, 장면, 타임스탬프를 절대 지어내지 않고 공개 데이터에 `PLACEHOLDER`를 남기지 않습니다. | `validate-data.mjs` / `check-links.mjs` |
| R16 | 사용자 프로필(블루벨트 0그랄, 하프가드 메인 + Z/SLX/X/클로즈드 가드 연계, 월·수·금 10:00 90분 수업, 80→75kg 1년 완만 감량)에 맞춥니다. | `manual` |
| R17 | YouTube Premium 무광고 재생(`youtube.com/embed` 및 "YouTube 앱으로 열기")과 PWA 오프라인·최신 캐시 갱신을 유지합니다. | `manual` |
| R18 | 진짜 전문 지식을 갖춘 블랙벨트 코치가 중학생을 가르치듯 쉽게 화중 님(블루벨트 0그랄·하프가드 주력)에게 설명합니다. 모든 섹션(단계·개념·머릿속 이미지·노기·연습 프로그램)에서 왜 통하는지(생체역학·지렛대·베이스·체중 배분·프레임·각도·그립·타이밍), 상대 반응과 카운터, 블루벨트 흔한 실수와 실패 이유, 하프가드 게임 연계, 도복·노기 그립 차이를 쉬운 말·짧은 문장·구체적 신체 단서로 쓰고, 방법·이유 없는 막연한 말("자세를 잘 유지하세요" 등)과 이유 없는 단계는 금지합니다. | `briefing-check.mjs:validateExpertCoachDepth` + Flash Judge |
| R19 | **언제·왜(`coach_brief.when_and_why`)**: 롤링의 어떤 상황에서 이 기술이 나오는지(`situation`), 시작 신호(`trigger`), 다른 선택지 대신 이것을 고르는 이유(`why_choose_over_alternatives`)를 구체적으로 설명합니다. | `briefing-check.mjs:validateCoachBrief` + Flash Judge |
| R20 | **상대 반응 분기(`action_guide.reactions`)**: 매주 최소 3~5개, "롤링에서 상대가 이렇게 나오면 → 이렇게 대응" 형식과 이유(`why`)로 전형적 방어·카운터 및 실패 시 대처까지 다룹니다. | `briefing-check.mjs:validateCoachBrief` + Flash Judge |
| R21 | **기초와 기본 먼저(`coach_brief.fundamentals`)**: 이 기술이 의존하는 기본기(자세·베이스·프레임·힙 무브먼트·그립·압박 중 해당 항목), 갖추었는지 확인하는 법(`check`), 다지는 법(`build`)을 제시합니다. | `briefing-check.mjs:validateCoachBrief` + Flash Judge |
| R22 | **수준 맞춤(`coach_brief.level_guide`)**: 블루벨트 0그랄·하프가드 주력 관점에서 지금 반드시 익힐 것(`master_now`)과 나중에 미뤄도 되는 것(`postpone`)을 구분하며, 영상을 단순 의역·요약한 섹션은 심사에서 탈락시킵니다. | `briefing-check.mjs:validateCoachBrief` + Flash Judge |
| R23 | **주차별 멤버십은 링크 카드 1개**: 매주 김관장박사장(@kimparkbjj) 멤버십 영상은 `mat_briefing.membership_assignment` 카드 1개로만 두고, YouTube 앱으로 여는 링크만 제공합니다. 이 영상은 받아쓰지 않고 단계·개념·브리핑·연습 내용의 근거로 쓰지 않습니다. 참고 영상, 개념 클립, 노기 영상에는 멤버십 영상을 넣지 않습니다. 예외: 멤버십 영상이 그 주의 메인 기술 영상으로 선택되면 박스에서만 브라우저 로그인 세션(`--cookies-from-browser`)으로 오디오를 받아 Whisper로 받아쓰고 내용에 씁니다(쿠키는 커밋·업로드하지 않음). 공개 김관장박사장 쇼츠는 내용이 맞으면 계속 쓸 수 있습니다. 월 핵심 멤버십 영상은 유지합니다. | `validate-data.mjs` + 수동 검토 |
| R24 | **월 안 멤버십 중복 금지**: 한 달 안에서 월 핵심 멤버십 영상(`technique.membership_core_video`)은 모든 주차별 멤버십 과제 영상과 달라야 하고, 멤버십 영상은 이번 달 어디에도 두 번 나오면 안 됩니다. | `validate-data.mjs:validateMembershipUniqueness` |

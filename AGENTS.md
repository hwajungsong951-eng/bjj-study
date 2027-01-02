# bjj-study — OpenCode 작업 규칙

> **미션 (모든 규칙의 최상위 원칙):**
> 화중 님(블루벨트 0그랄 · 하프가드 주력)의 수준에 맞춰 기술을 설명하고, 핵심 디테일을 짚어 주며, "롤링에서 상대가 이렇게 나오면 → 이렇게 대응"까지 알려 주어 **기초와 기본을 탄탄하게** 만들어 주는 블랙벨트 개인 코치. **영상은 그 설명을 돕는 보조 자료일 뿐입니다.**

개인용 주짓수 학습 사이트입니다. 목적은 사용자의 **실제 주짓수 실력을 높이는 것**입니다. 모든 기능과 콘텐츠는 매트에서 기술이 더 잘 나오게 하는지를 기준으로 판단하세요.

- 저장소: `hwajungsong951-eng/bjj-study`, 브랜치 `main`
- 사이트: https://hwajungsong951-eng.github.io/bjj-study/
- Windows PC 경로: `C:\Users\user\Documents\project\bjj-study`
- 빌드 도구와 프레임워크 없이 HTML, CSS, Vanilla JS로 만든 정적 사이트입니다. 스크립트는 Node.js ES 모듈이며 Actions는 Node 24를 씁니다.
- README.md에는 예전 일정과 모델 정보가 남아 있습니다. 내용이 다르면 이 문서와 현재 코드를 따르세요. 구조를 바꾸면 이 문서도 함께 고치세요.

## 사용자

- 블루벨트 0그랄, 2026-12-18 승급. 도복(Gi)과 노기(No-Gi)를 모두 합니다.
- 주 가드는 하프가드이며 Z가드, 싱글 레그 X가드, X가드, 클로즈드 가드로 연결합니다.
- 수업은 월·수·금 오전 10:00, 1시간 30분입니다. 시간은 모두 Asia/Seoul(KST) 기준입니다.
- 체중 목표는 80kg → 75kg인 **1년 목표**입니다. 한 달에 약 0.4kg씩 천천히 줄입니다.
- YouTube Premium을 쓰므로 광고 없이 재생되어야 합니다. `youtube.com/embed`를 유지해 프리미엄 로그인이 인식되게 하고, "YouTube 앱으로 열기 (프리미엄 무광고)" 옵션도 유지하세요.
- 김관장박사장 채널의 `주짓수정직원` 등급 멤버입니다. 회원 전용 영상은 삽입하지 않고 YouTube 앱에서 열리게 합니다.

## 파일 지도

| 경로 | 내용 |
| --- | --- |
| `index.html`, `assets/styles.css`, `assets/app.js` | 기본 화면, 월·주차 렌더링, 단계별 가이드, 영상, 셀프 테스트, 동기화 |
| `assets/extras.js`, `assets/extras.css` | 오늘 화면(`#today`), 게임플랜(`#gameplanSection`), 수업 후 기록(`#classLogSection`), 복습 퀴즈(`#reviewSection`), PWA 설치 |
| `assets/training-diet.js`, `assets/training-diet.css` | 주간 훈련표(`#trainingSection`), 식단(`#dietSection`), 체중(`#weightSection`) |
| `manifest.webmanifest`, `sw.js`, `assets/icons/` | 홈 화면 앱과 오프라인 캐시. 설치한 앱은 `./#today`에서 시작합니다. |
| `data/config.json` | 프로필, 진단 기록, 학습 채널과 멤버십 재생목록 |
| `data/months/index.json`, `data/months/YYYY-MM.json` | 월 목록과 월별 커리큘럼(`technique`, `weeks[4]`, `self_test`). 월을 추가하면 index에도 등록합니다. |
| `data/roadmaps/2027.json` | 2027-02~2028-01 월별 기술, 연결 이유, 핵심 개념, 도복·노기 메모, 검색어, 주차별 세부 주제 |
| `data/gameplan.json` | 하프가드 중심 "상대가 …하면 → …" 게임플랜 지도 |
| `data/inputs/YYYY-MM/week-N.json` | Phase A에서 고른 영상, 원리 영상, 쇼츠, 멤버십 후보, 원문 |
| `data/inputs/YYYY-MM/transcripts-status.json` | 자막 수집 결과 |
| `data/transcripts/<videoId>.txt` | 자막. 머리글 아래에 `[분:초] 내용` 형식으로 저장 |
| `scripts/generate-month.mjs` | 월간 뼈대 생성과 Phase A/B 실행 |
| `scripts/discover-week-input.mjs` | 영상·쇼츠·멤버십 영상·번역 원문 검색과 관련성 필터 |
| `scripts/fetch-transcripts-local.mjs`, `scripts/transcripts.mjs` | 로컬 자막 수집, yt-dlp 자막과 faster-whisper 대체 받아쓰기 |
| `scripts/generate-week.mjs` | 한 주차의 초안 작성과 심사·수정 |
| `scripts/prompts.mjs`, `scripts/teaching-style.mjs` | 생성 프롬프트, 출력 스키마, 심사 기준, 공통 설명 지침 |
| `scripts/membership-history.mjs` | 이전 달에 쓴 멤버십 영상 확인, 제목 적합도 계산 |
| `scripts/youtube-evidence.mjs` | 실제 챕터·설명 확인, 실제 Shorts 여부 확인(`isRealShort`) |
| `scripts/direct-sources.mjs`, `scripts/learning-channels.mjs` | 주짓수 사이트 원문 검색, 학습 채널 설정 처리 |
| `scripts/opencode-chat.mjs` | OpenCode Go API 클라이언트 |
| `scripts/validate-data.mjs`, `scripts/check-links.mjs` | 데이터 검증, YouTube·원문 링크 확인 |
| `scripts/generate-quarter.mjs` | 진단 기반 3개월 계획 참고용(`next-quarter.json`). 월간 생성은 이 파일을 쓰지 않습니다. |
| `scripts/next-planned-week.mjs` | 다음 예정 주차 출력 |
| `.github/workflows/weekly-update.yml` | 실제 워크플로우 "Monthly BJJ 4-week update" |
| `scripts/monthly-update.workflow.yml` | 실행되지 않는 이전 사본. 실제 설정은 `.github/workflows/`만 기준입니다. |

한 주차에는 `mat_briefing`(브리핑, 쇼츠, 멤버십 과제), `action_guide`, `ai_summary`(`core_principles` 4개와 같은 순서의 `principle_videos`), `videos`, `translated_sources`, `practice_program`, `conditioning_program`, `nogi_adaptation`이 있습니다.

## 월간 생성 흐름

매달 30일(2월은 28일)에 **다음 달** 콘텐츠를 만듭니다. 시간은 KST입니다.

1. **09:00 — Phase A:** GitHub Actions가 로드맵에 따라 월간 뼈대를 만들고 영상과 원문을 골라 `data/inputs/`에 커밋합니다(`phase=select`).
2. **12:00 — 자막 수집:** Grok Bot의 컴퓨터가 자막을 받아 `data/transcripts/`와 `transcripts-status.json`을 커밋·푸시합니다. YouTube가 GitHub Actions 서버의 자막 다운로드를 막기 때문에 이 단계를 따로 둡니다.
3. **Phase B:** 자막을 올린 뒤 같은 워크플로우를 `phase=draft`로 실행합니다. DeepSeek Flash가 저장된 선정 자료와 커밋된 자막으로 초안을 씁니다.
4. **20:00 — 최종 검토:** Grok Bot이 DeepSeek 초안을 바탕으로, 자막과 영상을 대조해 **2026년 12월(`data/months/2026-12.json`) 이상의 품질**로 고칩니다. 회원 영상은 Grok Bot 브라우저에서 자막이 있는지 확인하고, 있으면 볼 포인트와 시간을 맞추며 없으면 넘어갑니다.

- 모델: GitHub Secrets `OPENCODE_GO_API_KEY`, `OPENCODE_GO_BASE_URL`, `OPENCODE_GO_MODEL`(현재 `deepseek-v4.1-flash`). PC에서는 필요하면 무시되는 `.env`에 넣습니다.
- 호출 예산: 주차별 **초안 1회 + 심사·수정 최대 4회(총 최대 5회 호출)**. 모든 검사를 통과하면 즉시 종료하며, 남은 실패 항목은 `caption_review.requirement_failures`에 요구사항 ID별로 기록합니다. 심사·수정은 코드 검사에서 문제가 있을 때만 실행합니다. 심사·수정 후에도 핵심 원리와 원리 영상(`core_principles`, `principle_videos`)을 유지해야 합니다. PC에서 임의로 반복 생성하지 마세요.
- `phase`를 비우면 예전처럼 한 번에 생성하므로 항상 `select` 또는 `draft`를 지정합니다. `--force` / `force=true`는 이미 공개된 주차를 덮어쓰므로 사용자가 요청할 때만 씁니다.
- 자막은 먼저 yt-dlp로 받고, 없으면 오디오를 faster-whisper로 받아씁니다. 기존 자막은 다시 받지 않습니다.

```powershell
gh workflow run weekly-update.yml --repo hwajungsong951-eng/bjj-study -f month=2027-03 -f phase=select
node scripts/fetch-transcripts-local.mjs --month 2027-03
# 검증 후 data/transcripts와 data/inputs/2027-03을 커밋·푸시
gh workflow run weekly-update.yml --repo hwajungsong951-eng/bjj-study -f month=2027-03 -f phase=draft
node scripts/generate-month.mjs --month 2027-03 --phase select --dry-run
```

월 값은 대상 월로 바꾸고, 앞 단계가 끝난 뒤 다음 단계를 실행하세요. 한 주차만 하려면 `-f week=1`을 추가합니다. `fetch-transcripts-local.mjs --commit --push`를 쓰면 자체 검증 없이 바로 커밋하므로, 위처럼 수집과 커밋을 나누세요.

## 커리큘럼과 콘텐츠 규칙

- 매달 기술은 `data/roadmaps/2027.json`이 결정합니다. 사용자가 바꾸라고 하지 않으면 순서를 유지합니다. 순서: 2027-02 스매쉬 패스 → 03 하프가드 기본 → 04 하프가드 스윕 → 05 Z가드 → 06 싱글 레그 X → 07 X가드 → 08 클로즈드 가드 → 09 가드 리텐션 → 10 사이드 컨트롤·마운트 탈출 → 11 하프가드 백 테이크 → 12 하프가드·클로즈드 가드 서브미션 → 2028-01 백 초크와 싱글 레그 X 스트레이트 풋락. 그 이후 달은 새 로드맵 파일을 만들어 이어 가세요(없으면 모델이 기술을 고릅니다).
- 한 달에 기술 하나, 4주: **1주차 베이직, 2주차 디테일, 3주차 심화, 4주차 연습 및 롤링**. 기간은 1~7일, 8~14일, 15~21일, 22일~말일입니다.
- 매주 영상은 **메인 영상 1개**(`role: "main"`, `is_primary: true`)와 **같은 기술의 참고 영상 3개**(`role: "reference"`), 그리고 `mat_briefing.shorts`에 실제 존재하는 **중복 없는 `/shorts/` 영상 1개**입니다. 별도로 핵심 원리 영상과 **번역 소스 3개**가 있습니다.
- 영상 검색은 로드맵의 영어 기술명으로 합니다. 게임, 음악 등 주짓수와 무관한 영상을 거르는 필터를 없애지 마세요. X가드·Z가드처럼 짧은 이름은 주짓수 문맥을 함께 확인합니다.
- 단계는 메인 영상의 동작, 그립, 순서를 정확히 따르고 실제 자막 시간을 적습니다. 참고 영상은 보충 설명에만 씁니다.
- **전체 콘텐츠 요구사항은 `docs/REQUIREMENTS.md`를 단일 기준으로 따릅니다.** 블랙벨트 코치가 화중 님에게 직접 말하듯 기술을 설명하고(단계당 `video_cue` 최대 1개, 인라인 타임스탬프 나열 금지), 브리핑의 중복 블록 대신 실제 `/shorts/` 자막 기반 **머릿속 이미지**(`mat_briefing.mental_image`)를 쓰며, 노기 적용(`nogi_adaptation`)은 메인과 다른 별도의 노기 전용 영상 자막으로 작성하고, 연습 프로그램(`practice_program`)은 그 주 모든 영상 자막을 종합한 코치의 연습 계획(분리 드릴·상황 스파링·실전 문제 해결·게임플랜 연계·자가 점검)으로 씁니다. 자막 수집과 Flash 자막 정리·디테일 추출(`.notes.json`)은 `node scripts/fetch-transcripts-local.mjs --month YYYY-MM` 한 명령으로 실행합니다.
- **한 줄 목표와 매트 브리핑은 단계를 반복하지 않습니다.** mat_briefing.goal은 이번 주 단계에 맞는 측정 가능한 결과를 숫자가 있는 한 문장(50자 이하)으로 쓰고, 브리핑은 30초 안에 읽도록 body_cue, avoid_mistake, 숫자가 있는 sparring_cue, 한 줄 mental_picture(단계에 없는 차이만 entry_note)만 씁니다. flow_steps는 쓰지 않으며, scripts/briefing-check.mjs의 길이·중복 검사에 실패하면 한 번의 심사·수정에 넘기고 그래도 실패하면 caption_review.briefing_validation에 표시합니다.
- **핵심 원리는 단계 순서가 아니라 기술이 왜 통하는지에 대한 원리·개념 설명입니다.** 매주 `ai_summary.concepts`에 개념을 1~3개 씁니다. 정확히 이해하는 데 필요한 만큼만, 적고 깊게 씁니다. 각 개념에는 제목, 중학생을 지도하듯 구체적인 존댓말 설명, 매트에서 확인하는 한 줄, 흔한 오해, 연결되는 이번 주 단계 번호(단계 내용은 반복하지 않음)를 넣습니다. 1주차 베이직은 핵심 개념, 2주차 디테일은 더 세밀한 역학, 3주차 심화는 상대 대응이 왜 통하고 어떤 개념이 그것을 이기는지, 4주차 연습 및 롤링은 언제 무엇을 고를지 판단하는 개념입니다. 같은 달 안에서 같은 개념을 반복하지 않습니다. 개념마다가 아니라 **그 주 핵심 원리 전체에 대해** 자막으로 확인한 쇼츠나 영상을 `ai_summary.concept_clips`에 2~3개 붙입니다. 각 클립에는 개념이 설명되는 시작 시간과, 어느 개념을 보여 주는지 적은 한 줄 설명을 넣습니다. 화면에는 개념 카드 다음에 "이 영상 M:SS부터" 클립을 보여 주고, 쇼츠는 `/shorts/` 주소를 유지합니다. 가능하면 메인 영상이 아닌 클립을 최소 1개 넣고, 같은 달 다른 주차의 클립을 다시 쓰지 않습니다. 회원 전용 영상은 자막이 없으므로 개념 클립으로 쓰지 않습니다.
- 메인·참고·원리 영상과 쇼츠는 제목이 아니라 자막이나 설명에 이번 주 디테일(부제목, 그립, 각도, 체중, 상대 반응, 마무리)이 나오는지로 고르고, 자막이 없으면 제목을 믿지 말고 검토 대상으로 표시합니다. 원리와 영상의 연결은 Phase B 초안이 하고, 코드는 start 앞뒤 20초 자막에 원리 핵심 용어가 있는지 검사해 실패하면 한 번의 심사·수정에 넘기며, 그래도 실패하면 메인 영상으로 돌리고 caption_review에 표시합니다.
- **영상 ID나 타임스탬프를 절대 지어내지 마세요.** 자막이 없으면 확인된 챕터만 쓰고, 그것도 없으면 시간을 빼고 "대략"이라고 적습니다. 공개 데이터에 `PLACEHOLDER`를 남기지 마세요.
- **R23 주차별 멤버십은 링크 카드 1개:** 매주 멤버십 영상은 `mat_briefing.membership_assignment` 카드 1개(YouTube 앱 링크)로만 둡니다. 받아쓰지 않고 내용 근거로 쓰지 않으며, 참고·개념 클립·노기에 멤버십 영상을 넣지 않습니다. 예외는 멤버십 영상이 그 주 메인 기술 영상일 때뿐이고, 그때만 박스에서 `node scripts/fetch-transcripts-local.mjs --month YYYY-MM`가 브라우저 로그인 세션으로 오디오를 받아 Whisper로 받아씁니다. 쿠키는 커밋하거나 박스 밖으로 보내지 않습니다. 공개 김관장박사장 쇼츠는 맞으면 쓸 수 있습니다.
- **R24 월 안 멤버십 중복 금지:** 월 핵심 멤버십 영상은 주차별 멤버십 과제 영상과 달라야 하고, 한 달 안에서 같은 멤버십 영상을 두 번 쓰지 않습니다.
- **멤버십 영상은 다른 달에서 재사용하지 않습니다.** 월 핵심 영상과 주차별 영상 모두 해당하며, 이번 달 기술에 가장 맞는 영상을 고릅니다. 회원 영상은 공개 자막 수집에서 건너뜁니다.
- `action_guide.steps`는 5~6개입니다. 각 단계에 **무엇을 하는지**, **상대가 어떻게 반응하고 내가 어떻게 대응하는지**(`상대가 …하면 → …하세요.`), **가장 중요한 점**, **흔한 실수 하나와 고치는 법**(`흔한 실수: … 고치기: …`)을 구체적으로 씁니다. 한 주 안에서 좌우와 방향을 고정하고, 마무리 포지션은 그달 기술에 맞춥니다(패스는 사이드 컨트롤).
- 주차별 몸풀기와 근력운동(`conditioning_program`)은 그 주의 동작에 맞춰 세트·횟수·목적과 함께 쓰고, 매주 도복 그립을 무엇으로 바꾸는지 `nogi_adaptation`을 씁니다.
- 존댓말 한국어(`~합니다`, `~하세요`)로, 중학생을 지도하듯 쉽고 정확하게 씁니다. 어린아이 취급하는 말투는 쓰지 않습니다. 영상과 원문 제목은 `title_ko`에 자연스러운 한국어로 적습니다.

## 화면과 사용자 기능

- **사이트는 현재 주차로 열립니다.** `assets/app.js`의 `init()`, `loadMonth()`, `detectCurrentWeekNumber()`가 KST 기준으로 이번 달과 이번 주를 엽니다. URL로 `?month=2027-02&week=1`처럼 지정한 경우에만 해당 주차를 엽니다. 미리 만들어진 다음 달이 먼저 열리게 바꾸지 마세요.
- 메인 영상은 `renderActionGuide()` 안의 **단계별 실행 가이드 제목 바로 아래**에 한 번만 나오고, 그 아래에 단계가 이어집니다. 단계의 시간을 누르면 메인 영상의 해당 장면으로 이동합니다.
- 게임플랜, 올해 로드맵(`#roadmapSection`), 수업 후 기록, 복습 퀴즈, PWA를 유지합니다.
- 수업 후 기록은 된 것(`worked`), 막힌 것(`stuck`), 당한 것(`caught`)을 저장합니다. 최근 2주 기록과 월말 셀프 테스트의 약점은 로드맵 순서를 바꾸지 않고 보충 연습에 반영합니다.
- 복습 퀴즈는 지난달 기술로 하루 5문제를 내고, 틀린 문제를 더 자주 냅니다. 카드 ID는 월·주차·순서로 만들어지므로 기존 드릴이나 단계의 ID를 불필요하게 바꾸지 마세요.
- 훈련표: 월·수·금 수업 전 10분 준비운동과 수업 목표, 화·목 근력 및 부상 예방, 토요일 솔로 드릴, 일요일 휴식.
- 식단: 수업일 약 2,300~2,600kcal, 그 밖의 날 약 2,100~2,400kcal, 단백질 하루 130~160g의 추정치입니다. 단기 감량식으로 바꾸지 마세요.
- 휴대폰과 PC에서 모두 보기 좋게 유지하고, 라이트·다크 테마를 유지합니다. 사이트 경로는 `/bjj-study/` 아래에 있으므로 에셋과 데이터는 상대 경로를 씁니다.

## 반드시 지킬 규칙

1. 배포는 **무료 GitHub Pages**(`main` 브랜치 루트)만 사용합니다. 유료 서비스, 유료 API, 별도 호스팅을 추가하지 마세요.
2. **모든 커밋 전에** `node scripts/validate-data.mjs`를 실행하고, 실패하면 커밋하지 마세요. 영상이나 원문을 바꿨으면 `node scripts/check-links.mjs`도 실행하세요.
3. localStorage, Gist, JSON 백업, 동기화 링크 데이터는 **하위 호환**을 유지합니다. 기존 키를 지우거나 이름을 바꾸지 말고, 이전 데이터에 없는 필드는 기본값으로 읽으며 기존 기록을 보존합니다.
4. `index.html`, `assets/`, `manifest.webmanifest` 등 셸 파일을 바꾸면 `sw.js`의 `CACHE` 버전을 올립니다(예: `bjj-study-shell-v1` → `bjj-study-shell-v2`). 새 셸 파일은 `SHELL` 목록에 추가합니다. 셸은 캐시 우선, 데이터는 네트워크 우선입니다. `SHELL`에 존재하지 않는 파일의 경로를 넣으면 설치가 실패합니다.
5. API 키, GitHub 토큰, Gist 토큰, YouTube 쿠키는 출력하거나 커밋하지 마세요. 브라우저 로그인 정보를 추출하지 마세요. 공개 저장소에 사용자의 개인 학습 기록도 올리지 마세요.
6. 강제 푸시(`git push --force`)를 하지 마세요. 커밋과 푸시는 사용자가 요청했거나 허용한 경우에만 합니다.

### 동기화 데이터

휴대폰과 PC는 Gist의 `bjj-study-sync.json`으로 동기화합니다. `assets/app.js`의 `exportSyncState()` / `mergeSyncState()`와 `assets/training-diet.js`(`window.BJJTraining`), `assets/extras.js`(`window.BJJExtras`)를 함께 확인하세요.

| localStorage 키 | 동기화 필드 |
| --- | --- |
| `bjj-drills`, `bjj-sparring` | `drills`, `sparring` |
| `bjj-sparring-logs` | `logs` |
| `bjj-selftest`, `bjj-diagnostic` | `selftest`, `diagnostic` |
| `bjj-membership-notes` | `membershipNotes` |
| `bjj-weight-log` | `weights` (날짜 → kg) |
| `bjj-class-logs` | `classLogs` = `{ version: 1, entries }` |
| `bjj-review` | `review.cards` = 퀴즈 카드별 `{ box, due, seen, correct, wrong, updated }` |
| `bjj-sync-clock` | `clock` (항목별 수정 시각, 병합 기준) |
| `bjj-theme`, `bjj-yt-mode`, `bjj-briefing-open`, `bjj-install-hint`, `bjj-sync-gist` | 기기별 설정. `bjj-sync-gist`의 연결 정보와 토큰은 내보내지 않습니다. |

동기화 형식은 `app: "bjj-study"`, `version: 1`입니다. 새 동기화 항목은 선택 필드로 추가하고, 내보내기와 병합을 모두 구현하며, 삭제에는 기존 방식처럼 삭제 시각이나 `deleted` 표시를 남깁니다. 원격 데이터에 없는 필드 때문에 로컬 기록을 지우면 안 됩니다.

## Windows PowerShell (PC)

- 오래된 Windows PowerShell에서는 `&&`와 `||`를 쓸 수 없습니다. 명령은 `;`로 잇고, 매번 `$LASTEXITCODE`를 확인하세요.
- 예: `node scripts/validate-data.mjs; if ($LASTEXITCODE -ne 0) { throw "검증 실패" }`
- 환경변수는 `$env:이름 = "값"`으로 설정합니다. PC 미리보기는 `python -m http.server`를 씁니다.
- 파일은 UTF-8(BOM 없음)로 저장하세요. Windows PowerShell 5의 `>`, `Out-File`, `Set-Content` 기본 인코딩은 쓰지 말고 OpenCode의 파일 편집 기능을 쓰세요.
- 자막 스크립트는 `yt-dlp`, `ffmpeg`, `faster-whisper`가 필요하고 기본 Python은 `python3`입니다. PC에서 `python`만 되면 `$env:BJJ_PYTHON = "python"`으로 설정합니다.
- **PC의 GitHub 토큰에는 `workflow` 권한이 없습니다.** PC에서는 `.github/workflows/`를 수정하거나 푸시하지 마세요. 워크플로우 변경이 필요하면 변경안만 사용자에게 알리고, Grok Bot 컴퓨터에서 수정·푸시하도록 요청하세요. 그 변경을 다른 변경과 섞어 커밋하지 마세요.

## 검증, 미리보기, 커밋, 배포

1. 작업 전에 `git status`와 브랜치를 확인하고 `git pull`로 최신 상태를 받습니다.
2. 데이터 검증과 수정한 JS의 문법 검사:

```powershell
cd C:\Users\user\Documents\project\bjj-study
node scripts/validate-data.mjs
if ($LASTEXITCODE -ne 0) { throw "검증 실패" }
node --check assets/app.js; if ($LASTEXITCODE -ne 0) { throw "app.js 오류" }
node --check assets/extras.js; if ($LASTEXITCODE -ne 0) { throw "extras.js 오류" }
node --check assets/training-diet.js; if ($LASTEXITCODE -ne 0) { throw "training-diet.js 오류" }
node --check sw.js; if ($LASTEXITCODE -ne 0) { throw "sw.js 오류" }
```

3. 로컬 미리보기. `index.html`을 더블클릭하면 JSON을 읽지 못하므로 서버로 엽니다.

```powershell
python -m http.server 8123 --directory C:\Users\user\Documents\project\bjj-study
# http://localhost:8123 과 http://localhost:8123/#today 열기
```

   Linux에서는 저장소 루트에서 `python3 -m http.server 8123`을 씁니다. 현재 주차, 메인 영상과 단계 위치, 모바일 폭, 콘솔 오류, 기존 기록이 남아 있는지 확인하세요. 이전 화면이 보이면 서비스 워커 캐시를 확인하세요.

4. 커밋은 필요한 파일만 `git add <파일>`로 추가하고 `git diff --cached --stat`으로 확인합니다. 커밋 작성자: `hwajungsong951-eng <hwajungsong951-eng@users.noreply.github.com>`.
5. 푸시 직전에 "Monthly BJJ 4-week update" 실행 여부를 확인합니다. 실행 중이거나 대기 중이면 끝날 때까지 푸시하지 않습니다.

```powershell
gh run list --repo hwajungsong951-eng/bjj-study --workflow weekly-update.yml --limit 10
if ($LASTEXITCODE -ne 0) { throw "워크플로우 상태 확인 실패" }
# in_progress, queued 상태가 없을 때만 계속
git pull --rebase origin main
if ($LASTEXITCODE -ne 0) { throw "리베이스 실패" }
node scripts/validate-data.mjs
if ($LASTEXITCODE -ne 0) { throw "검증 실패" }
git push origin main
if ($LASTEXITCODE -ne 0) { throw "푸시 실패" }
```

6. 실제 사이트 확인: `gh run list --repo hwajungsong951-eng/bjj-study --workflow pages-build-deployment --limit 3`으로 배포 완료를 기다린 뒤, 강력 새로고침(Ctrl+F5)하고 https://hwajungsong951-eng.github.io/bjj-study/ 에서 현재 주차와 바꾼 기능을 확인합니다. 아래처럼 배포된 파일을 로컬과 비교할 수도 있습니다.

```powershell
$live = Invoke-WebRequest -UseBasicParsing "https://hwajungsong951-eng.github.io/bjj-study/sw.js?t=$([DateTimeOffset]::Now.ToUnixTimeSeconds())"
$live.StatusCode
($live.Content -split "`n")[0]
Get-Content .\sw.js -TotalCount 1
```

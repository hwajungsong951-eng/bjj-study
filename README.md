# BJJ 월간 기술 노트

도복·노기 주짓수(Gi & No-Gi BJJ) 기술을 **월 1개**씩 골라, 4주 동안 영상·번역 소스·드릴로 파고드는 개인 학습 사이트입니다.

- 현재 커리큘럼: **2026년 12월 · 도복 니 슬라이스 패스 (Gi Knee Slice Pass & HQ Entry)**
- 학습자 프로필: Blue 0 stripes (2026-12-18 승급) → Blue 1, 도복·노기 병행
- 다음 진단: `2027-03-01` (3개월 주기)
- 프레임워크·빌드 도구 없이 **HTML + CSS + Vanilla JS**만 사용합니다.
- GitHub Pages(`main` 브랜치 루트)에 그대로 올릴 수 있는 정적 사이트입니다.

---

## 1. 로컬에서 실행

`index.html`을 더블클릭하면 `file://` 보안 정책 때문에 `fetch()`가 JSON을 읽지 못합니다. 반드시 로컬 HTTP 서버로 열어 주세요.

```powershell
# 프로젝트 루트(C:\Users\user\Documents\project)에서
python -m http.server 8123 --directory bjj-study
```

```bash
# macOS / Linux
cd bjj-study
python3 -m http.server 8123
```

브라우저에서 <http://localhost:8123> 을 엽니다. Node가 있다면 아래 방법도 됩니다.

```bash
npx serve bjj-study
```

### 확인할 수 있는 기능

- 3개월 진단 D-day, 승급 목표 D-day, 이번 주 드릴 진행률
- 월 선택 칩, 주차 탭(1주차 공개 / 2~4주차 예정)
- 콘텐츠 유형 탭: 전체 · AI 요약·드릴 · 영상 · 번역 소스
- 검색(제목·채널·태그·번역문)과 태그 칩 필터
- AI 통합 요약 + 12분 연습 프로그램(드릴 체크 상태 `localStorage` 저장)
- 핵심원리마다 별도 YouTube 미니 영상 1개씩, 클릭 시 해당 자리에서 재생
- YouTube 2×2 그리드, 타임스탬프 클릭 재생, `youtube.com/embed` Lite Embed (YouTube Premium 로그인 인식) · 재생 방식 전환 "YouTube 앱으로 열기 (프리미엄 무광고)" · 카드별 "YouTube에서 열기" 링크
- 번역 소스 카드 접기/펼치기, 원문 링크
- 3개월 진단 폼: 저장 → `config.json` 다운로드/복사 → 다음 로드맵 명령어 복사
- 라이트/다크 테마: `data-theme="dark"`, `localStorage` 키 `bjj-theme`, OS 설정 연동

---

## 2. 폴더 구조

```text
bjj-study/
├─ index.html                 # 페이지 골격, 진단 폼, 인라인 테마 스크립트
├─ .nojekyll                  # GitHub Pages에서 Jekyll 처리 비활성화
├─ .github/workflows/
│  └─ weekly-update.yml       # 정기 검증 + 수동 주간 생성
├─ .env.example               # API 스크립트 환경변수 예시 (키 없음)
├─ .gitignore                 # .env, node_modules, 로그 제외
├─ assets/
│  ├─ styles.css              # 디자인 토큰, 라이트/다크, 반응형
│  └─ app.js                  # 데이터 로드·렌더링·필터·진단·테마
├─ data/
│  ├─ config.json             # 프로필, 진단 이력, 벨트 옵션
│  └─ months/
│     ├─ index.json           # 월간 커리큘럼 목록
│     └─ 2026-12.json         # 12월 커리큘럼 (1주차 공개, 2~4주차 예정)
└─ scripts/
   ├─ validate-data.mjs       # data/*.json 구조 검증
   ├─ check-links.mjs         # YouTube oEmbed·원문 HTTP 검증
   ├─ next-planned-week.mjs   # 다음 예정 주차 선택
   ├─ discover-week-input.mjs # 새 YouTube·원문 자동 검색
   ├─ generate-quarter.mjs    # 진단 기반 3개월 로드맵 생성
   └─ generate-week.mjs       # 1개 주차 학습 노트 생성/병합
```

`data/months/index.json`의 `file` 경로는 사이트 루트 기준 상대 경로입니다. 월을 추가할 때는 `data/months/YYYY-MM.json`을 만들고 `index.json`에 항목을 추가하세요.

---

## 3. 데이터 구조

### `data/config.json`

```json
{
  "site_title": "BJJ 월간 기술 노트",
  "timezone": "Asia/Seoul",
  "updated_at": "2026-11-29T09:00:00+09:00",
  "profile": {
    "current_belt": "Blue",
    "current_stripes": 4,
    "target_belt": "Blue",
    "promotion_target_date": "2026-12-18",
    "diagnostic_interval_months": 3,
    "last_diagnostic_date": "2026-11-29",
    "next_diagnostic_date": "2027-03-01",
    "gi_preference": "병행",
    "focus_area": "가드 패스(오픈·하프가드 돌파)",
    "sparring_style": "밸런스형",
    "latest_diagnostic": {},
    "diagnostic_history": []
  },
  "belt_options": []
}
```

진단 폼에서 저장하면 브라우저 `localStorage`에 초안이 남고, 화면에서 **config.json 다운로드**를 눌러 `data/config.json`에 덮어쓸 수 있습니다. 사이트는 API 키를 전혀 사용하지 않습니다.

### `data/months/YYYY-MM.json`

```json
{
  "month_id": "2026-12",
  "technique": {
    "name_ko": "도복 니 슬라이스 패스",
    "name_en": "Gi Knee Slice Pass & HQ Entry",
    "category": "가드 패스",
    "target_level": "Blue 0 · Gi/No-Gi",
    "selection_rationale": "…",
    "monthly_goal": "…",
    "key_concepts": ["…"]
  },
  "weeks": [
    {
      "week_number": 1,
      "label": "1주차",
      "date_range": "12.01 – 12.07",
      "subtopic": "…",
      "status": "published",
      "tags": ["HQ", "니슬라이스"],
      "ai_summary": {
        "core_principles": ["…", "…", "…", "…"],
        "principle_videos": [
          {
            "id": "principle-…",
            "video_id": "YouTube 11자리 ID",
            "title": "원제",
            "title_ko": "한국어 제목",
            "channel": "채널명",
            "url": "https://www.youtube.com/watch?v=…",
            "start": 0,
            "tags": ["…"]
          }
        ],
        "common_mistakes": ["…"],
        "transition_links": [{ "from": "…", "to": "…", "note": "…" }]
      },
      "practice_program": {
        "id": "2026-12-w1-program",
        "title": "…",
        "duration_min": 12,
        "drills": [{ "id": "…", "title": "…", "detail": "…" }],
        "sparring_mission": "…"
      },
      "videos": [
        {
          "id": "yt-…",
          "video_id": "YouTube 11자리 ID",
          "title": "원제",
          "title_ko": "한국어 제목",
          "channel": "채널명",
          "language": "영어",
          "duration": "6:14",
          "url": "https://www.youtube.com/watch?v=…",
          "timestamps": [{ "time": "0:28", "label": "구간 설명" }],
          "reason": "선정 이유",
          "tags": ["…"]
        }
      ],
      "translated_sources": [
        {
          "id": "src-…",
          "source": "Reddit · r/bjj",
          "source_type": "reddit",
          "author": "…",
          "title": "원제",
          "title_ko": "한국어 제목",
          "original_url": "https://…",
          "language": "영어",
          "published": "2022-02",
          "original_excerpt": "English excerpt",
          "translation_ko": ["문단 1", "문단 2"],
          "key_comments": [{ "label": "…", "text": "…" }],
          "tags": ["…"]
        }
      ]
    }
  ]
}
```

- 공개 주차(`status: "published"` 또는 필드 생략): **주간 추천 영상 정확히 4개**, **번역 소스 정확히 3개**, **드릴 최소 3개**가 필요합니다.
- `ai_summary.principle_videos`는 `core_principles`와 같은 개수·순서여야 하며, 각 핵심원리에 영상 1개씩 연결됩니다.
- 예정 주차(`status: "planned"`): `planned_focus`만 있으면 되고, 검증 스크립트는 콘텐츠 검사를 건너뜁니다. UI에는 로드맵으로 표시됩니다.
- 영상 ID가 아직 없으면 `video_id`에 `PLACEHOLDER`를 넣을 수 있습니다. 검증은 경고만 내고, UI는 재생 대신 안내 토스트를 보여 줍니다. **공개 전에는 실제 ID로 교체하세요.**

---

## 4. 데이터 검증

Node 18 이상이 필요합니다. 외부 패키지는 설치하지 않습니다.

```bash
node scripts/validate-data.mjs
node scripts/check-links.mjs
```

`check-links.mjs`는 공개 주차의 모든 YouTube ID를 oEmbed로 조회하고, 번역 원문은 HEAD→GET 순으로 확인합니다. 404·5xx·네트워크 오류는 실패하며, 401·403·429는 접근 제한 경고로 구분합니다.

검사 항목:

- `config.json` 필수 필드와 날짜 형식(`YYYY-MM-DD`)
- 월 인덱스와 실제 월 파일의 `month_id` 일치
- 주차 번호 중복, 필수 문자열/배열
- 공개 주차의 영상 4개·번역 소스 3개·드릴 3개 이상
- 핵심원리 수와 `principle_videos` 수 일치, 영상 ID·시작 시각·태그 검사
- YouTube ID 형식(11자리), 원문 URL `http(s)` 여부
- 예정 주차는 `planned_focus` 존재 여부만 경고

오류가 있으면 종료 코드 `1`로 끝납니다. GitHub Actions나 커밋 전 훅에 연결해도 됩니다.

---

## 5. AI 보조 스크립트 (선택)

이 스크립트들은 **로컬에서만** 실행하며, 정적 사이트에는 포함되지 않습니다. API 키는 `.env` 또는 셸 환경변수에서만 읽고, `data/*.json`이나 `assets/*.js`에는 절대 쓰지 않습니다.

### 준비

```bash
cp .env.example .env
# .env 편집
# OPENCODE_GO_API_KEY=...
# OPENCODE_GO_MODEL=deepseek-v4.1-flash
```

`.env`는 `.gitignore`에 포함되어 있습니다. `.env.example`만 커밋하세요.

| 변수 | 설명 |
| --- | --- |
| `OPENCODE_GO_BASE_URL` | OpenAI 호환 엔드포인트. 기본 `https://opencode.ai/zen/go/v1` |
| `OPENCODE_GO_API_KEY` | OpenCode Go API 키 |
| `OPENCODE_GO_MODEL` | 사용할 DeepSeek 모델 ID |

### 3개월 로드맵 생성

```bash
node scripts/generate-quarter.mjs
# 저장: data/roadmaps/next-quarter.json
# 파일 없이 출력만: node scripts/generate-quarter.mjs --dry-run
```

최근 진단 3개와 프로필을 읽어 3개월 기술 로드맵을 만듭니다. 결과는 참고용 초안이며, 실제 수업 환경과 부상 상태를 고려해 사람이 검토해야 합니다.

### 주간 학습 노트 생성

자동 검색으로 새 영상·원문을 찾습니다. 기존에 사용한 링크는 제외합니다.

```bash
node scripts/discover-week-input.mjs --month 2026-12 --week 2
node scripts/generate-week.mjs --month 2026-12 --week 2
node scripts/validate-data.mjs
node scripts/check-links.mjs
```

직접 자료를 고르고 싶으면 `scripts/inputs/2026-12-w2.json`을 편집한 뒤 `generate-week.mjs`만 실행하면 됩니다. 주간 추천 영상 4개, 핵심원리별 영상 4개(`principle_videos`), 원문 3개 텍스트가 필요합니다.

- `original_text`는 번역을 위해서만 API로 전송되고 결과 JSON에는 저장되지 않습니다.
- 모델이 없는 URL이나 영상 ID를 만들지 않도록 프롬프트에서 제한하지만, **결과를 반드시 검증**하세요.
- API 오류·JSON 파싱 실패 시 원인과 응답 앞부분을 출력합니다.

---

## 6. GitHub Actions 주간 워크플로우

`.github/workflows/weekly-update.yml`은 외부 패키지 없이 Node 24에서 실행됩니다.

- **정기 실행:** 매주 월요일 07:00 KST에 다음 예정 주차를 자동 생성합니다.
- **자동 즉시 실행:** 워크플로우·생성 스크립트·월 인덱스가 변경되면 해당 커밋에서 자동으로 실행됩니다.
- **수동 실행(선택):** GitHub → **Actions → Weekly BJJ update → Run workflow**에서 `month`(`YYYY-MM`)와 `week`(`1~5`)를 지정할 수 있습니다.
- 실행 순서: 다음 예정 주차 선택 → YouTube/DuckDuckGo에서 새 영상 8개·원문 3개 검색 → Jina Reader로 원문 확보 → AI 생성 → 데이터·링크 검증 → 자동 커밋·푸시 → Pages 재빌드
- 기존에 사용한 YouTube ID와 원문 URL은 제외합니다. 검색 실패·검증 실패 시 잘못된 콘텐츠를 커밋하지 않고 워크플로우를 실패 처리합니다.

Repository → **Settings → Secrets and variables → Actions**에 다음 Secrets를 등록합니다.

- `OPENCODE_GO_API_KEY`
- `OPENCODE_GO_BASE_URL`
- `OPENCODE_GO_MODEL`

워크플로우는 이 값을 환경변수로만 주입하며 키를 출력하거나 커밋하지 않습니다. 자동 커밋은 GitHub이 제공하는 `GITHUB_TOKEN`으로 처리합니다.

---

## 7. GitHub Pages 배포

### 방법 A — 저장소 루트가 이 폴더인 경우

```bash
cd bjj-study
git init
git add .
git commit -m "Add BJJ monthly technique study site"
git branch -M main
git remote add origin https://github.com/<사용자>/bjj-study.git
git push -u origin main
```

GitHub 저장소 → **Settings → Pages**:

- Source: **Deploy from a branch**
- Branch: **main**
- Folder: **/(root)**

`.nojekyll`이 있으므로 Jekyll 빌드 없이 그대로 배포됩니다. 잠시 후 `https://<사용자>.github.io/bjj-study/`에서 열립니다.

### 방법 B — 상위 저장소 안에 `bjj-study/` 폴더로 넣는 경우

상위 저장소에 그대로 push하고 Pages를 `main` /(root)로 설정하면 `https://<사용자>.github.io/<저장소>/bjj-study/`로 접속됩니다. 모든 `fetch`와 asset 경로가 상대 경로라서 하위 폴더 배포도 동작합니다.

### 배포 후 확인

- 새로고침 시 404가 없고, `data/config.json`·`data/months/index.json`이 로드되는지
- 영상 썸네일과 Lite Embed 재생
- 다크 모드 전환 후 새로고침해도 테마가 유지되는지
- 모바일 폭에서 가로 스크롤이 생기지 않는지

---

## 8. 보안·저작권·한계

- 프론트엔드는 외부 API를 호출하지 않습니다. API 키를 `index.html`이나 `assets/*.js`에 넣지 마세요.
- `.env`, `.env.local`, `*.log`는 커밋하지 않습니다. 실수로 키를 올렸다면 즉시 폐기(rotate)하세요.
- AI 요약과 번역은 학습 보조용입니다. 원문의 뉘앙스와 다를 수 있으며, 인용 범위를 넘는 전문 복제는 피합니다.
- 영상·글·이미지의 권리는 각 채널과 원저작자에게 있습니다. 모든 카드에 원문/영상 링크를 표시하고, 삭제 요청은 저장소 이슈로 받습니다.
- Reddit 등 일부 원문은 비로그인 접근이 차단되어 전체 텍스트를 가져오지 못할 수 있습니다. 그런 경우 확인 가능한 범위의 요약·번역만 싣고 원문 링크를 함께 제공합니다.
- `PLACEHOLDER` 영상 ID가 남아 있으면 재생되지 않습니다. 공개 전 `node scripts/validate-data.mjs` 경고를 확인하세요.

---

## 9. 다음 커리큘럼 갱신 순서

1. 3개월 진단 폼 작성 → **진단 저장**
2. **config.json 다운로드** → `data/config.json`에 덮어쓰기
3. `node scripts/generate-quarter.mjs`로 다음 3개월 초안 생성
4. 첫 달 기술을 `data/months/YYYY-MM.json`으로 만들고 `index.json`에 등록
5. 주차별 입력 파일을 채우고 `generate-week.mjs` 실행
6. `node scripts/validate-data.mjs` 통과 확인
7. 커밋 → GitHub Pages 자동 반영

---

## 10. 라이선스

사이트 코드는 개인 학습용으로 자유롭게 수정할 수 있습니다. 다만 수집한 영상·글·번역 소스의 권리는 원저작자에게 있으므로, 재배포 시 각 원문의 이용 조건을 확인하세요.

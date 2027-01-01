# PC에서 OpenCode 시작하기

OpenCode에 아래 내용을 그대로 붙여 넣으세요.

---

이 프로젝트는 내 개인용 주짓수 학습 사이트야. 다음 순서대로 준비해 줘.

1. Windows PowerShell에서 프로젝트 폴더로 이동하고 최신 코드를 받아 줘.

```powershell
cd C:\Users\user\Documents\project\bjj-study
git status --short
git branch --show-current
```

브랜치가 main이 아니거나 커밋하지 않은 변경이 있으면 나에게 알려 줘. 내 변경을 지우거나 덮어쓰지 마. 문제없으면 다음을 실행해 줘.

```powershell
git pull; if ($LASTEXITCODE -ne 0) { throw "git pull 실패" }
```

2. `AGENTS.md`를 읽고, 앞으로 이 프로젝트에서 작업할 때는 그 구조와 규칙을 따라 줘.

3. 다음 기능이 실제로 있는지 코드에서 확인해 줘.
   - 게임플랜: `data/gameplan.json`, `assets/extras.js`
   - 수업 후 기록: `assets/extras.js`의 `classLogs`
   - 복습 퀴즈: `assets/extras.js`의 `review.cards`
   - PWA: `manifest.webmanifest`, `sw.js`
   - 1년 로드맵: `data/roadmaps/2027.json`과 월간 생성 스크립트의 연결
   - 식단과 체중 기록: `assets/training-diet.js` (80kg에서 75kg까지 1년 목표)
   - 2단계 생성: `.github/workflows/weekly-update.yml`과 `scripts/generate-month.mjs`의 `select`(영상 선정) → `scripts/fetch-transcripts-local.mjs`(자막 수집) → `draft`(자막 기반 초안)

4. 데이터 검증을 실행해 줘.

```powershell
node scripts/validate-data.mjs; if ($LASTEXITCODE -ne 0) { throw "검증 실패" }
```

5. 현재 커밋과 각 기능의 확인 결과를 짧게 알려 줘. 지금은 파일을 수정하거나 커밋, 푸시, 콘텐츠 생성을 하지 말고, 내 다음 요청을 기다려 줘.

6. 앞으로 작업할 때도 알아 둘 점: 이 PC의 오래된 PowerShell에서는 `&&` 대신 `;`를 쓰고 `$LASTEXITCODE`를 확인해. 이 PC의 GitHub 토큰에는 workflow 권한이 없으니 `.github/workflows/`는 수정하거나 푸시하지 말고, 변경이 필요하면 나에게 알려 줘.
---

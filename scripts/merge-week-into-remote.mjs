#!/usr/bin/env node
/**
 * 주차별 병렬 실행이 같은 월 JSON을 서로 덮어쓰지 않게 원격 최신본 위에 이번 실행이 만든 주차만 다시 얹습니다.
 *   node scripts/merge-week-into-remote.mjs --month 2027-01 --week 2 [--week 3 ...] --snapshot /tmp/snap
 * snapshot 폴더에는 생성 직후 복사한 data/months/<month>.json 과 data/inputs/<month>/ 가 있어야 합니다.
 * 리베이스가 충돌 중이면 충돌 파일을 원격(onto) 쪽으로 풀고, 아니면 작업 트리를 원격 최신본으로 맞춘 뒤 주차를 얹습니다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = { month: null, weeks: [], snapshot: null };
for (let i = 2; i < process.argv.length; i += 1) {
  const t = process.argv[i];
  if (t === '--month') args.month = process.argv[++i];
  else if (t === '--week') args.weeks.push(...String(process.argv[++i]).split(',').map((s) => s.trim()).filter(Boolean));
  else if (t === '--snapshot') args.snapshot = process.argv[++i];
}
if (!args.month || !args.weeks.length || !args.snapshot) {
  console.error('사용법: --month YYYY-MM --week N[,M] --snapshot DIR');
  process.exit(2);
}
const git = (a, opts = {}) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
const branch = process.env.GITHUB_REF_NAME || git(['rev-parse', '--abbrev-ref', 'HEAD']).trim();
const remoteRef = 'origin/' + branch;
git(['fetch', '-q', 'origin', branch]);

const monthRel = 'data/months/' + args.month + '.json';
const inputRel = (w) => 'data/inputs/' + args.month + '/week-' + w + '.json';
const snapMonth = JSON.parse(fs.readFileSync(path.join(args.snapshot, monthRel), 'utf8'));

const rebasing = fs.existsSync(path.join(ROOT, '.git', 'rebase-merge')) || fs.existsSync(path.join(ROOT, '.git', 'rebase-apply'));
if (rebasing) {
  const conflicted = git(['diff', '--name-only', '--diff-filter=U']).split('\n').map((s) => s.trim()).filter(Boolean);
  for (const file of conflicted) {
    // 리베이스 중 --ours 는 원격(onto) 쪽입니다.
    try { git(['checkout', '--ours', '--', file]); } catch { git(['rm', '-q', '--', file]); }
    git(['add', '--', file]);
  }
  console.log('충돌 파일 ' + conflicted.length + '개를 원격 쪽으로 풀었습니다: ' + conflicted.join(', '));
} else {
  // 원격 최신본으로 맞춥니다. 이번 실행이 만든 주차는 아래에서 스냅샷으로 다시 얹습니다.
  // 아직 커밋하지 않은 자막 파일 등은 지우지 않도록 작업 트리 변경을 보관했다가 되돌립니다.
  const dirty = git(['status', '--porcelain']).trim();
  let stashed = false;
  if (dirty) {
    git(['stash', 'push', '-u', '-q', '-m', 'bjj-merge-week']);
    stashed = true;
  }
  git(['reset', '-q', '--hard', remoteRef]);
  if (stashed) {
    try { git(['stash', 'pop', '-q']); } catch (error) {
      // 같은 파일을 원격도 바꿨다면 이번 실행의 파일을 살립니다.
      try { git(['checkout', '--theirs', '--', '.']); } catch {}
      git(['reset', '-q']);
      try { git(['stash', 'drop', '-q']); } catch {}
    }
  }
}

// stash pop 이 생성 직전의 월 JSON(다른 주차의 이전 내용)을 되살릴 수 있으므로,
// 월 JSON은 항상 원격 최신본으로 되돌린 뒤 이번 실행의 주차만 얹습니다.
if (!rebasing) {
  const monthFiles = git(['ls-tree', '-r', '--name-only', remoteRef, 'data/months']).split('\n').map((x) => x.trim()).filter(Boolean);
  if (monthFiles.length) git(['checkout', remoteRef, '--', ...monthFiles]);
}

const monthPath = path.join(ROOT, monthRel);
const month = JSON.parse(fs.readFileSync(monthPath, 'utf8'));
for (const w of args.weeks) {
  const mine = (snapMonth.weeks || []).find((x) => Number(x.week_number) === Number(w));
  if (!mine) { console.log(w + '주차 스냅샷이 없어 건너뜁니다.'); continue; }
  const idx = (month.weeks || []).findIndex((x) => Number(x.week_number) === Number(w));
  if (idx >= 0) month.weeks[idx] = mine; else month.weeks.push(mine);
  const snapInput = path.join(args.snapshot, inputRel(w));
  if (fs.existsSync(snapInput)) {
    fs.mkdirSync(path.dirname(path.join(ROOT, inputRel(w))), { recursive: true });
    fs.copyFileSync(snapInput, path.join(ROOT, inputRel(w)));
  }
  console.log(w + '주차를 원격 최신본 위에 다시 얹었습니다.');
}
month.weeks.sort((a, b) => Number(a.week_number) - Number(b.week_number));
if (snapMonth.updated_at && (!month.updated_at || snapMonth.updated_at > month.updated_at)) month.updated_at = snapMonth.updated_at;
fs.writeFileSync(monthPath, JSON.stringify(month, null, 2) + '\n');

#!/usr/bin/env node
/**
 * Generate all 4 weeks (1주차 베이직 · 2주차 디테일 · 3주차 심화 · 4주차 연습 및 롤링)
 * of a target month (default: next month in Asia/Seoul) in one coherent batch.
 *
 * Designed to run on the 30th of every month (and Feb 28 for February).
 * Default OpenCode Go model: deepseek-v4-pro
 *
 * Usage:
 *   node scripts/generate-month.mjs                         # auto-selects next month (Asia/Seoul)
 *   node scripts/generate-month.mjs --month 2027-01         # explicit target month
 *   node scripts/generate-month.mjs --month 2027-01 --force # regenerate published weeks too
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_MODEL = 'deepseek-v4-pro';

function parseArgs(argv) {
  const args = { month: null, force: false, dryRun: false };
  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--month') args.month = argv[++i];
    else if (token === '--force') args.force = true;
    else if (token === '--dry-run') args.dryRun = true;
  }
  return args;
}

function getNextSeoulMonth() {
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
  const [year, month] = formatted.split('-').map(Number);
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}`;
}

function runNode(scriptRel, scriptArgs) {
  execFileSync(process.execPath, [path.join(ROOT, scriptRel), ...scriptArgs], {
    cwd: ROOT,
    stdio: 'inherit',
    env: {
      ...process.env,
      OPENCODE_GO_MODEL: process.env.OPENCODE_GO_MODEL || DEFAULT_MODEL
    }
  });
}

async function main() {
  const args = parseArgs(process.argv);
  const targetMonth = args.month || getNextSeoulMonth();
  if (!/^\d{4}-\d{2}$/.test(targetMonth)) {
    throw new Error(`--month는 YYYY-MM 형식이어야 합니다: ${targetMonth}`);
  }

  const monthPath = path.join(ROOT, 'data', 'months', `${targetMonth}.json`);
  let monthData;
  try {
    monthData = JSON.parse(await fs.readFile(monthPath, 'utf8'));
  } catch (error) {
    console.log(`대상 월 파일(${monthPath})이 아직 없습니다. 먼저 분기 커리큘럼(generate-quarter.mjs)으로 해당 월 뼈대를 생성해 주세요.`);
    process.exit(0);
  }

  const targetWeeks = (monthData.weeks || []).filter((w) => args.force || w.status === 'planned');
  if (!targetWeeks.length) {
    console.log(`${targetMonth}은 이미 모든 주차가 공개 상태입니다. (--force로 재생성 가능)`);
    process.exit(0);
  }

  console.log(`=== ${targetMonth} 월간 4주 일괄 생성 시작 (멤버십 핵심 원리 · 브리핑 쇼츠 · 머릿속 그림 포함) — (모델: ${process.env.OPENCODE_GO_MODEL || DEFAULT_MODEL} · 대상: ${targetWeeks.map((w) => w.week_number + '주차').join(', ')}) ===`);

  for (const week of targetWeeks) {
    const wNum = String(week.week_number);
    const inputRel = `scripts/inputs/${targetMonth}-w${wNum}.json`;
    console.log(`\n--- [${targetMonth} ${wNum}주차] 영상·원문 탐색 ---`);
    if (args.dryRun) {
      console.log(`[dry-run] discover-week-input.mjs --month ${targetMonth} --week ${wNum} --output ${inputRel}`);
      console.log(`[dry-run] generate-week.mjs --month ${targetMonth} --week ${wNum}`);
      continue;
    }
    runNode('scripts/discover-week-input.mjs', ['--month', targetMonth, '--week', wNum, '--output', inputRel]);
    console.log(`--- [${targetMonth} ${wNum}주차] 학습 노트·브리핑·근력 루틴 생성 ---`);
    runNode('scripts/generate-week.mjs', ['--month', targetMonth, '--week', wNum]);
  }

  if (!args.dryRun) {
    console.log('\n=== 전체 데이터 검증 실행 ===');
    runNode('scripts/validate-data.mjs', []);
  }
  console.log(`\n완료: ${targetMonth} 월간 일괄 생성이 끝났습니다.`);
}

main().catch((error) => {
  console.error('월간 일괄 생성 실패:', error.message);
  process.exit(1);
});

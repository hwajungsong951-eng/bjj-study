#!/usr/bin/env node
/**
 * Print the first planned week from the registered monthly curricula.
 * Usage: node scripts/next-planned-week.mjs
 */

import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const index = JSON.parse(await readFile(resolve(ROOT, 'data/months/index.json'), 'utf8'));

for (const month of index.months || []) {
  const data = JSON.parse(await readFile(resolve(ROOT, month.file), 'utf8'));
  const planned = (data.weeks || [])
    .filter((week) => week.status === 'planned')
    .sort((a, b) => Number(a.week_number) - Number(b.week_number))[0];
  if (planned) {
    console.log(JSON.stringify({ month: data.month_id, week: Number(planned.week_number) }));
    process.exit(0);
  }
}

console.log(JSON.stringify({ month: '', week: '' }));

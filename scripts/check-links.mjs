#!/usr/bin/env node
/**
 * Check YouTube oEmbed availability and translated-source URLs.
 *
 * Usage:
 *   node scripts/check-links.mjs
 */

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const warnings = [];
const checks = [];
const TIMEOUT_MS = 20000;
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; bjj-study-link-checker/1.0)',
  Accept: 'text/html,application/json;q=0.9,*/*;q=0.8'
};

async function readJSON(relativePath) {
  const path = resolve(ROOT, relativePath);
  if (!existsSync(path)) throw new Error(`파일이 없습니다: ${relativePath}`);
  return JSON.parse(await readFile(path, 'utf8'));
}

async function request(url, method = 'GET') {
  return fetch(url, {
    method,
    redirect: 'follow',
    headers: HEADERS,
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
}

async function checkYouTube(id, where) {
  const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`;
  try {
    const response = await request(oembedUrl);
    if (!response.ok) {
      const message = `YouTube oEmbed HTTP ${response.status} — ${watchUrl}`;
      if (response.status === 401 || response.status === 403) warnings.push(`${where}: ${message} (임베드 제한 가능성)`);
      else errors.push(`${where}: ${message}`);
      return;
    }
    const data = await response.json();
    if (!data?.title || !data?.author_name) {
      errors.push(`${where}: oEmbed 응답에 title 또는 author_name이 없습니다 — ${watchUrl}`);
      return;
    }
    if (data?.html && !String(data.html).includes(id)) {
      errors.push(`${where}: oEmbed 임베드 HTML의 영상 ID가 일치하지 않습니다 — ${watchUrl}`);
      return;
    }
    checks.push(`${where}: YouTube OK — ${data.title} (${data.author_name})`);
  } catch (error) {
    errors.push(`${where}: YouTube 조회 실패 — ${error.message} — ${watchUrl}`);
  }
}

async function checkSource(url, where) {
  let response;
  let method = 'HEAD';
  try {
    response = await request(url, method);
    if (!response.ok) {
      method = 'GET';
      response = await request(url, method);
    }
  } catch (error) {
    errors.push(`${where}: 원문 요청 실패 — ${error.message} — ${url}`);
    return;
  }

  const status = response.status;
  if (status >= 200 && status < 400) {
    checks.push(`${where}: 원문 OK — HTTP ${status} (${method}) — ${response.url || url}`);
    return;
  }
  if (status === 401 || status === 403 || status === 429) {
    warnings.push(`${where}: 원문 접근 제한 — HTTP ${status} (${method}) — ${url}`);
    return;
  }
  errors.push(`${where}: 원문 깨짐 — HTTP ${status} (${method}) — ${url}`);
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  async function run() {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

async function main() {
  const index = await readJSON('data/months/index.json');
  const youtube = new Map();
  const sources = new Map();

  for (const month of index.months || []) {
    const data = await readJSON(month.file);
    for (const week of data.weeks || []) {
      if (week.status === 'planned') continue;
      const where = `${data.month_id} ${week.week_number}주차`;
      for (const video of week.videos || []) {
        if (video?.video_id) youtube.set(video.video_id, `${where}.videos`);
      }
      for (const video of week.ai_summary?.principle_videos || []) {
        if (video?.video_id) youtube.set(video.video_id, `${where}.principle_videos`);
      }
      for (const source of week.translated_sources || []) {
        if (source?.original_url) sources.set(source.original_url, `${where}.translated_sources`);
      }
    }
  }

  console.log(`YouTube ${youtube.size}개 · 원문 ${sources.size}개 링크 검증\n`);
  await mapLimit([...youtube], 4, ([id, where]) => checkYouTube(id, where));
  await mapLimit([...sources], 3, ([url, where]) => checkSource(url, where));

  for (const message of checks) console.log(`✔ ${message}`);
  for (const message of warnings) console.log(`! ${message}`);
  for (const message of errors) console.log(`✖ ${message}`);

  console.log(`\n검증 완료: 정상 ${checks.length}개 · 접근 제한 ${warnings.length}개 · 오류 ${errors.length}개`);
  if (errors.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`링크 검증 실패: ${error.message}`);
  process.exitCode = 1;
});

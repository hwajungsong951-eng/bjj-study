#!/usr/bin/env node
/**
 * Discover fresh YouTube videos and English BJJ articles for one planned week.
 * Uses public YouTube search, Bing RSS, and Jina Reader without API keys.
 *
 * Usage:
 *   node scripts/discover-week-input.mjs --month 2026-12 --week 2
 *   node scripts/discover-week-input.mjs --month 2026-12 --week 2 --dry-run
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; bjj-study-discovery/1.0)',
  Accept: 'text/html,application/xhtml+xml,application/xml,application/json;q=0.9,*/*;q=0.8'
};
const SOURCE_DOMAINS = new Set([
  'bjjfanatics.com',
  'bjjee.com',
  'grapplearts.com',
  'jiujitsutimes.com',
  'bjjtribes.com'
]);
const SOURCE_NAMES = {
  'bjjfanatics.com': 'BJJ Fanatics',
  'bjjee.com': 'BJJ Eastern Europe',
  'grapplearts.com': 'Grapplearts',
  'jiujitsutimes.com': 'Jiu-Jitsu Times',
  'bjjtribes.com': 'BJJ Tribes'
};

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token?.startsWith('--')) continue;
    const body = token.slice(2);
    const equals = body.indexOf('=');
    if (equals >= 0) args[body.slice(0, equals)] = body.slice(equals + 1);
    else if (argv[index + 1] && !argv[index + 1].startsWith('--')) {
      args[body] = argv[index + 1];
      index += 1;
    } else args[body] = true;
  }
  return args;
}

async function fetchText(url, options = {}) {
  const response = await fetch(url, {
    headers: { ...HEADERS, ...(options.headers || {}) },
    redirect: 'follow',
    signal: AbortSignal.timeout(options.timeout || 30000)
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  return { text, url: response.url || url, status: response.status };
}

function decodeXML(value) {
  return String(value || '')
    .replace(/^<!\[CDATA\[(.*?)\]\]>$/s, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractJSONAssignment(html, marker) {
  const start = html.indexOf(marker);
  if (start < 0) throw new Error('ytInitialData를 찾지 못했습니다.');
  const jsonStart = start + marker.length;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = jsonStart; index < html.length; index += 1) {
    const char = html[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return JSON.parse(html.slice(jsonStart, index + 1));
    }
  }
  throw new Error('ytInitialData JSON이 완성되지 않았습니다.');
}

function textOf(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (value.simpleText) return value.simpleText;
  if (Array.isArray(value.runs)) return value.runs.map((run) => run.text || '').join('');
  return '';
}

function parseYouTubeResults(html) {
  const data = extractJSONAssignment(html, 'var ytInitialData = ');
  const videos = [];
  const seen = new Set();
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (node.videoRenderer) {
      const video = node.videoRenderer;
      const id = video.videoId;
      if (/^[A-Za-z0-9_-]{11}$/.test(id || '') && !seen.has(id)) {
        seen.add(id);
        videos.push({
          video_id: id,
          title: textOf(video.title),
          channel: textOf(video.ownerText) || textOf(video.longBylineText),
          duration: textOf(video.lengthText) || '–',
          url: `https://www.youtube.com/watch?v=${id}`
        });
      }
    }
    for (const value of Object.values(node)) walk(value);
  }
  walk(data);
  return videos.filter((video) => video.title && video.channel);
}

async function searchYouTube(query) {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
  const { text } = await fetchText(url);
  return parseYouTubeResults(text);
}

async function verifyYouTube(video) {
  const oembed = `https://www.youtube.com/oembed?url=${encodeURIComponent(video.url)}&format=json`;
  const { text } = await fetchText(oembed, { timeout: 15000 });
  const data = JSON.parse(text);
  if (!data?.title || !data?.author_name) throw new Error(`oEmbed 메타데이터 없음: ${video.video_id}`);
  return { ...video, title: data.title, channel: data.author_name };
}

async function selectYouTube(queries, count, excluded) {
  const selected = [];
  const selectedIds = new Set(excluded);
  for (const query of queries) {
    let candidates = [];
    try {
      candidates = await searchYouTube(query);
    } catch (error) {
      console.error(`YouTube 검색 경고 (${query}): ${error.message}`);
      continue;
    }
    for (const candidate of candidates) {
      if (selected.length >= count) break;
      if (selectedIds.has(candidate.video_id)) continue;
      try {
        const verified = await verifyYouTube(candidate);
        selected.push(verified);
        selectedIds.add(verified.video_id);
        console.error(`YouTube 선택: ${verified.title} — ${verified.channel}`);
      } catch (error) {
        console.error(`YouTube 후보 제외 (${candidate.video_id}): ${error.message}`);
      }
    }
    if (selected.length >= count) break;
  }
  if (selected.length < count) throw new Error(`새 YouTube 영상을 ${count}개 찾지 못했습니다. (${selected.length}개)`);
  return selected;
}

function parseDuckDuckGo(html) {
  return [...html.matchAll(/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((match) => {
    const href = decodeXML(match[1]);
    const title = decodeXML(match[2].replace(/<[^>]+>/g, '')).trim();
    try {
      const redirect = new URL(href.startsWith('//') ? `https:${href}` : href, 'https://duckduckgo.com');
      const url = redirect.searchParams.get('uddg') || href;
      return { title, url };
    } catch {
      return { title, url: href };
    }
  }).filter((item) => item.title && /^https?:\/\//.test(item.url));
}

function parseBingRSS(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((match) => {
    const item = match[1];
    return {
      title: decodeXML(item.match(/<title>([\s\S]*?)<\/title>/)?.[1]),
      url: decodeXML(item.match(/<link>([\s\S]*?)<\/link>/)?.[1])
    };
  }).filter((item) => item.title && /^https?:\/\//.test(item.url));
}

async function searchWeb(query) {
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const { text } = await fetchText(url, { headers: { 'Accept-Language': 'en-US,en;q=0.9' } });
    const results = parseDuckDuckGo(text);
    if (results.length) return results;
  } catch (error) {
    console.error(`DuckDuckGo 검색 경고: ${error.message}`);
  }
  const fallback = `https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=en&cc=us&format=rss`;
  const { text } = await fetchText(fallback, { headers: { 'Accept-Language': 'en-US,en;q=0.9' } });
  return parseBingRSS(text);
}

function sourceHost(url) {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    return Object.keys(SOURCE_NAMES).find((domain) => host === domain || host.endsWith(`.${domain}`)) || null;
  } catch {
    return null;
  }
}

function stripHTML(html) {
  return decodeXML(
    html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  ).replace(/\s+/g, ' ').trim();
}

async function readArticle(url) {
  try {
    const reader = await fetchText(`https://r.jina.ai/${url}`, { timeout: 45000, headers: { Accept: 'text/plain' } });
    if (reader.text.length >= 500) {
      const published = reader.text.match(/Published Time:\s*(\d{4}-\d{2}-\d{2})/)?.[1] || '';
      return { text: reader.text.slice(0, 7000), published };
    }
  } catch (error) {
    console.error(`Jina Reader 경고 (${url}): ${error.message}`);
  }
  const direct = await fetchText(url);
  return { text: stripHTML(direct.text).slice(0, 7000), published: '' };
}

async function selectSources(queries, count, excluded) {
  const selected = [];
  const selectedUrls = new Set(excluded);
  for (const query of queries) {
    let results = [];
    try {
      results = await searchWeb(query);
    } catch (error) {
      console.error(`웹 검색 경고 (${query}): ${error.message}`);
      continue;
    }
    for (const result of results) {
      if (selected.length >= count) break;
      const domain = sourceHost(result.url);
      if (!domain || selectedUrls.has(result.url)) continue;
      try {
        const path = new URL(result.url).pathname;
        if (/\/(tagged|category|collections|products)(\/|$)/i.test(path)) continue;
      } catch {
        continue;
      }
      try {
        const article = await readArticle(result.url);
        if (article.text.trim().length < 500) throw new Error('본문이 너무 짧습니다.');
        selected.push({ ...result, ...article, domain });
        selectedUrls.add(result.url);
        console.error(`원문 선택: ${result.title} — ${domain}`);
      } catch (error) {
        console.error(`원문 후보 제외 (${result.url}): ${error.message}`);
      }
    }
    if (selected.length >= count) break;
  }
  if (selected.length < count) throw new Error(`새 원문을 ${count}개 찾지 못했습니다. (${selected.length}개)`);
  return selected;
}

function usedLinks(month) {
  const videos = new Set();
  const sources = new Set();
  for (const week of month.weeks || []) {
    for (const video of week.videos || []) if (video?.video_id) videos.add(video.video_id);
    for (const video of week.ai_summary?.principle_videos || []) if (video?.video_id) videos.add(video.video_id);
    for (const source of week.translated_sources || []) if (source?.original_url) sources.add(source.original_url);
  }
  return { videos, sources };
}

function videoInput(video, monthId, weekNumber, index, prefix) {
  return {
    id: `${prefix}-${monthId}-w${weekNumber}-${index + 1}`,
    video_id: video.video_id,
    title: video.title,
    title_ko: video.title,
    channel: video.channel,
    language: '영어',
    duration: video.duration || '–',
    url: video.url,
    timestamps: [{ time: '0:00', label: '영상 시작' }],
    tags: []
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const monthId = String(args.month || '');
  const weekNumber = Number(args.week);
  if (!/^\d{4}-\d{2}$/.test(monthId)) throw new Error('--month YYYY-MM 형식이 필요합니다.');
  if (!Number.isInteger(weekNumber) || weekNumber < 1 || weekNumber > 5) throw new Error('--week는 1~5 사이의 정수여야 합니다.');

  const monthPath = resolve(ROOT, `data/months/${monthId}.json`);
  if (!existsSync(monthPath)) throw new Error(`월간 JSON이 없습니다: ${monthPath}`);
  const month = JSON.parse(await readFile(monthPath, 'utf8'));
  const target = month.weeks.find((week) => Number(week.week_number) === weekNumber);
  if (!target || target.status !== 'planned') throw new Error(`${monthId} ${weekNumber}주차는 예정 상태가 아닙니다.`);

  const technique = month.technique || {};
  const used = usedLinks(month);
  const rawTopic = technique.name_en || technique.name_ko || 'BJJ';
  const searchTopic = rawTopic.replace(/\bgi\b/gi, '').replace(/&.*$/, '').replace(/\s+/g, ' ').trim() || rawTopic;
  const youtubeQueries = [
    `"${searchTopic}" jiu jitsu`,
    `${searchTopic} jiu jitsu tutorial`,
    `${searchTopic} guard passing BJJ`,
    `${technique.name_ko} BJJ`
  ];
  const discoveredVideos = await selectYouTube(youtubeQueries, 8, used.videos);
  const weekly = discoveredVideos.slice(0, 4);
  const principle = discoveredVideos.slice(4, 8);

  const sourceQueries = [
    ...['bjjfanatics.com/blogs/news', 'bjjee.com', 'grapplearts.com', 'jiujitsutimes.com'].map((site) => `site:${site} "${searchTopic}" jiu jitsu`),
    `"${searchTopic}" jiu jitsu guard passing article`
  ];
  const sources = await selectSources(sourceQueries, 3, used.sources);

  const tags = Array.isArray(target.tags) && target.tags.length ? target.tags : [technique.category || 'BJJ'];
  const input = {
    month_id: monthId,
    week_number: weekNumber,
    label: target.label || `${weekNumber}주차`,
    date_range: target.date_range || '',
    subtopic: target.subtopic || `${weekNumber}주차 학습 주제`,
    tags,
    videos: weekly.map((video, index) => ({ ...videoInput(video, monthId, weekNumber, index, 'yt'), tags })),
    principle_videos: principle.map((video, index) => ({
      ...videoInput(video, monthId, weekNumber, index, 'principle'),
      start: 0,
      tags
    })),
    sources: sources.map((source, index) => ({
      id: `src-${monthId}-w${weekNumber}-${index + 1}`,
      source: SOURCE_NAMES[source.domain],
      source_type: 'blog',
      author: '작성자 미상',
      title: source.title,
      title_ko: source.title,
      original_url: source.url,
      language: '영어',
      published: source.published || '',
      original_text: source.text,
      tags
    }))
  };

  if (args['dry-run']) {
    process.stdout.write(`${JSON.stringify(input, null, 2)}\n`);
    return;
  }
  const outputPath = resolve(ROOT, String(args.output || `scripts/inputs/${monthId}-w${weekNumber}.json`));
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(input, null, 2)}\n`, 'utf8');
  console.log(`발견 완료: ${outputPath}`);
  console.log(`YouTube ${weekly.length + principle.length}개 · 원문 ${sources.length}개`);
}

main().catch((error) => {
  console.error(`\n자동 검색 실패: ${error.message}`);
  process.exitCode = 1;
});

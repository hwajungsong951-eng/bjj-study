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
import { normalizeLearningChannels, activeLearningChannels, matchLearningChannel } from './learning-channels.mjs';
import { selectDirectSources, coreEnglishPhrase } from './direct-sources.mjs';
import { fetchVideoEvidence, isRealShort } from './youtube-evidence.mjs';
import { requestCurriculum } from './opencode-chat.mjs';
import { earlierMembershipUses, membershipTitleScore, techniqueTerms } from './membership-history.mjs';
import { descriptionCoverage } from './content-match.mjs';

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
const NO_GI_PATTERN = /\bno[\s-]?gi\b/i;
const AMBIGUOUS_TOPIC_WORDS = new Set(['smash', 'stack', 'pressure']);
const OFF_TOPIC_PATTERN = /\b(podcast|interview|reaction|highlights?|compilation|vlog|unboxing|gear review)\b/i;

const BJJ_TERM_MAP = [
  ['니실드', 'knee shield'],
  ['니 실드', 'knee shield'],
  ['하프가드', 'half guard'],
  ['하프 가드', 'half guard'],
  ['오픈가드', 'open guard'],
  ['오픈 가드', 'open guard'],
  ['클로즈드가드', 'closed guard'],
  ['클로즈드 가드', 'closed guard'],
  ['버터플라이', 'butterfly guard'],
  ['델라히바', 'de la riva'],
  ['스파이더', 'spider guard'],
  ['라쏘', 'lasso guard'],
  ['니슬라이스', 'knee slice'],
  ['니 슬라이스', 'knee slice'],
  ['헤드쿼터스', 'headquarters'],
  ['가드패스', 'guard pass'],
  ['가드 패스', 'guard pass'],
  ['크로스페이스', 'crossface'],
  ['언더훅', 'underhook'],
  ['백스텝', 'backstep'],
  ['레그드래그', 'leg drag'],
  ['레그 드래그', 'leg drag'],
  ['사이드컨트롤', 'side control'],
  ['사이드 컨트롤', 'side control'],
  ['마운트', 'mount'],
  ['백테이크', 'back take'],
  ['카운터', 'counter defense'],
  ['방어', 'defense counter'],
  ['대응', 'counter'],
  ['리커버리', 'guard retention'],
  ['압박', 'pressure passing'],
  ['그립', 'grips'],
  ['스파링', 'sparring live rolling'],
  ['전환', 'combo transition'],
  ['연계', 'combo transition'],
  ['드릴', 'drill'],
  ['스윕', 'sweep'],
  ['서브미션', 'submission'],
  ['이스케이프', 'escape'],
  ['핀', 'pinning']
];

function isNoGi(value) {
  return NO_GI_PATTERN.test(String(value || ''));
}

function translateBjjTerms(subtopic, tags) {
  const haystack = `${subtopic || ''} ${(tags || []).join(' ')}`.toLowerCase();
  const terms = [];
  const seen = new Set();
  for (const [ko, en] of BJJ_TERM_MAP) {
    if (haystack.includes(ko) && !seen.has(en)) {
      seen.add(en);
      terms.push(en);
    }
  }
  return terms;
}

function parseDurationSeconds(text) {
  const parts = String(text || '').trim().split(':').map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return 0;
  return parts.reduce((total, n) => total * 60 + n, 0);
}

function extractDescriptionTimestamps(description) {
  const lines = String(description || '').split(/\r?\n/);
  const stamps = [];
  const seen = new Set();
  for (const rawLine of lines) {
    const line = rawLine.trim();
    const match = line.match(/^(\d{1,2}:\d{2}(?::\d{2})?)\s*[-–—:|)]*\s*(.{2,90})$/);
    if (!match) continue;
    const time = match[1];
    const label = match[2].replace(/https?:\/\/\S+/g, '').trim();
    if (!label || seen.has(time)) continue;
    seen.add(time);
    stamps.push({ time, label });
    if (stamps.length >= 6) break;
  }
  return stamps;
}

async function fetchYouTubeDetails(videoId) {
  try {
    const { text } = await fetchText(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, { timeout: 15000 });
    const player = extractJSONAssignment(text, 'var ytInitialPlayerResponse = ');
    const description = String(player?.videoDetails?.shortDescription || '');
    const evidence = await fetchVideoEvidence(videoId);
    const timestamps = evidence.chapters.length
      ? evidence.chapters.map((c) => ({ time: c.time, label: c.label }))
      : extractDescriptionTimestamps(description);
    const playability = JSON.stringify(player?.playabilityStatus || {});
    const membersOnly = /sponsors_only_video|members[\s-]*only|회원\s*전용|채널 회원에게|멤버[십쉽]\s*전용/i.test(playability);
    const snippet = description
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1200);
    return {
      timestamps,
      description_snippet: snippet,
      members_only: membersOnly,
      details_available: Boolean(player?.videoDetails || player?.playabilityStatus),
      ...(player?.videoDetails?.channelId ? { channel_id: player.videoDetails.channelId } : {})
    };
  } catch {
    return { timestamps: [], description_snippet: '', details_available: false };
  }
}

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
        const owner = video.ownerText || video.longBylineText || video.shortBylineText;
        const endpoint = owner?.runs?.[0]?.navigationEndpoint?.browseEndpoint;
        const badges = (video.badges || []).map((badge) => {
          const b = badge.metadataBadgeRenderer || {};
          return [b.style, b.label, b.accessibilityData?.accessibilityData?.label].filter(Boolean).join(' ');
        }).join(' ');
        videos.push({
          ...(endpoint?.browseId?.startsWith('UC') ? { channel_id: endpoint.browseId } : {}),
          members_only: /members[\s-]*only|회원\s*전용|멤버[십쉽]\s*전용|BADGE_STYLE_TYPE_MEMBERS/i.test(badges + ' ' + textOf(video.title).normalize('NFC')),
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

async function searchLearningChannel(channel, topic) {
  const base = String(channel.url || '').replace(/\/+$/, '');
  try {
    const { text } = await fetchText(base + '/search?query=' + encodeURIComponent(topic));
    const results = parseYouTubeResults(text).filter((video) => matchLearningChannel(video, [channel]));
    if (results.length) return results;
  } catch (error) {
    console.error('채널 내 검색 경고 (' + channel.name + '): ' + error.message);
  }
  const query = (channel.search_hint || channel.name) + ' ' + topic;
  const results = await searchYouTube(query);
  return results.filter((video) => matchLearningChannel(video, [channel]));
}

async function verifyYouTube(video) {
  const oembed = `https://www.youtube.com/oembed?url=${encodeURIComponent(video.url)}&format=json`;
  const { text } = await fetchText(oembed, { timeout: 15000 });
  const data = JSON.parse(text);
  if (!data?.title || !data?.author_name) throw new Error(`oEmbed 메타데이터 없음: ${video.video_id}`);
  return { ...video, title: data.title, channel: data.author_name };
}

function relevanceScore(title, terms) {
  const text = String(title || '').toLowerCase();
  let score = 0;
  for (const term of terms) {
    if (term && text.includes(String(term).toLowerCase())) score += 3;
  }
  if (/knee (slice|cut)|knee slide/.test(text)) score += 2;
  if (/pass/.test(text)) score += 1;
  if (OFF_TOPIC_PATTERN.test(text)) score -= 4;
  if (/\b(defense|defend|counter)\b/.test(text) && !/pass/.test(text)) score -= 1;
  return score;
}

function priorityRelevance(video, channel, terms) {
  const compact = String(video.title || '').normalize('NFC').toLowerCase().replace(/\s+/g, '');
  let score = relevanceScore(video.title, terms);
  if (channel.language === 'ko') {
    const seen = new Set();
    for (const [ko, en] of BJJ_TERM_MAP) {
      if (!seen.has(en) && terms.includes(en) && compact.includes(ko.replace(/\s+/g, ''))) {
        seen.add(en);
        score += 3;
      }
    }
  }
  return score;
}

let roadmapMatchTerms = [];
function setRoadmapMatchTerms(terms) {
  roadmapMatchTerms = (Array.isArray(terms) ? terms : []).map((t) => String(t || '').normalize('NFC').toLowerCase().trim()).filter((t) => t.length >= 2);
}

function topicMatches(video, topic, koreanTopic = '') {
  const title = String(video.title || '').normalize('NFC').toLowerCase();
  const compact = title.replace(/[^\p{L}\p{N}]+/gu, '');
  const en = String(topic || '').toLowerCase();
  if (roadmapMatchTerms.length) {
    const compactTitle = compact;
    return roadmapMatchTerms.some((term) => {
      const c = term.replace(/[^\p{L}\p{N}]+/gu, '');
      if (!c || !compactTitle.includes(c)) return false;
      // X가드·Z가드처럼 짧은 이름은 주짓수 문맥이 함께 있어야 인정합니다.
      if (/^(x|z)guard$/.test(c) || c.length <= 3) {
        return /bjj|jiu[\s-]?jitsu|jiujitsu|grappl|guard|nogi|no-gi|주짓수|가드|스윕|sweep/i.test(title) && !/xbox|iphone|jay[\s-]?z|playstation|nintendo/i.test(title);
      }
      return true;
    });
  }
  if (!en && !koreanTopic) return true;
  if (/knee[\s-]*(slice|cut|slide)/.test(en) || /니\s*(슬라이스|슬라이드|컷)/.test(koreanTopic || '')) {
    return /knee[\s-]*(slice|cut|slide)|knee through|니\s*(슬라이스|슬라이드|컷|스루)/i.test(title);
  }
  let phrase = coreEnglishPhrase(en).replace(/[^\p{L}\p{N}]+/gu, '');
  // 'Smash Pass'처럼 'pass'를 떼면 게임·예능 제목(Smash Bros 등)까지 맞는 단어는 기술명 전체를 봅니다.
  if (AMBIGUOUS_TOPIC_WORDS.has(phrase) && /pass/.test(en)) phrase = en.replace(/[^\p{L}\p{N}]+/gu, '');
  const shortName = /^(x|z)guard$/.test(phrase) || phrase.length <= 4;
  const bjjContext = /bjj|jiu[\s-]?jitsu|jiujitsu|grappl|guard|nogi|no-gi|주짓수|가드|그레이시|유도/i.test(title) || compact.includes(phrase + 'guard');
  if (phrase.length >= 3 && compact.includes(phrase) && (!shortName || bjjContext)) return true;

  const ko = String(koreanTopic || '').normalize('NFC').toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/^(도복|노기)\s*/, '')
    .replace(/\s*(가드\s*)?패스\s*$/, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');
  if (ko.length >= 2 && compact.includes(ko)) return true;

  // 같은 기술의 한국어·영어 별칭
  for (const [korean, english] of BJJ_TERM_MAP) {
    const englishCompact = english.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const koreanCompact = korean.replace(/\s+/g, '');
    const ambiguous = AMBIGUOUS_TOPIC_WORDS.has(englishCompact) && phrase !== englishCompact;
    if (ambiguous) {
      // 별칭 'smash'만으로는 인정하지 않고, 'smash pass' 또는 '스매쉬 패스'가 제목에 있어야 합니다.
      if (englishCompact === coreEnglishPhrase(en).replace(/[^\p{L}\p{N}]+/gu, '') || koreanCompact === ko) {
        const koPass = compact.includes(koreanCompact + '패스');
        if (compact.includes(phrase) || koPass) return true;
      }
      continue;
    }
    if (englishCompact === phrase || koreanCompact === ko) {
      for (const [aliasKo, aliasEn] of BJJ_TERM_MAP) {
        if (aliasEn !== english) continue;
        if (compact.includes(aliasKo.replace(/\s+/g, '')) || compact.includes(englishCompact)) return true;
      }
    }
  }
  return false;
}

function teachesSameTechnique(video, topic, koreanTopic = '') {
  if (!topic && !koreanTopic) return true;
  if (!topicMatches(video, topic, koreanTopic)) return false;
  const title = String(video.title || '').normalize('NFC');
  const target = String(topic || '') + ' ' + String(koreanTopic || '');
  const defense = /\b(defend|defending|defense|defence|counter|counters|countering|escape|escaping|prevent|preventing|guard retention)\b|방어|탈출|이스케이프|카운터/i;
  if (defense.test(title) && !defense.test(target)) return false;
  if (!OFF_TOPIC_PATTERN.test(title) === false) return false;
  if (/\b(kids|children)\b|어린이|유소년/i.test(title) || /\b(comp footage|competition footage)\b/i.test(title)) return false;
  if (/vocalist|venda edition|\b(music video|lyrics|official audio)\b|배드민턴|badminton/i.test(title + ' ' + String(video.channel || ''))) return false;
  if (isCombinationOrOtherFocus(title, topic, koreanTopic)) return false;
  return true;
}

const OTHER_TECHNIQUES = [
  /knee[\s-]*(cut|slice|slide)/i, /knee[\s-]*shield/i, /toreando|bull ?fighter/i, /over[\s-]*under/i, /smash/i,
  /stack/i, /x[\s-]*pass/i, /long[\s-]*step/i, /berimbolo/i, /leg ?locks?|heel ?hooks?|toe ?holds?/i, /back ?take/i,
  /arm ?bars?|triangles?|kimuras?/i, /single ?leg|double ?leg/i, /duck ?under/i, /knee on belly|knee ride/i,
  /니\s*(슬라이스|슬라이드|컷)/, /토레안도|오버\s*언더|스매쉬|스택|베림볼로|레그락|백\s*테이크/
];

/** Reject combination passes and titles that pair the target with a different technique. */
function isCombinationOrOtherFocus(title, topic, koreanTopic) {
  const t = String(title || '').normalize('NFC');
  if (/\b(combination|combinations|combo)\b|콤비네이션|컴비네이션/i.test(t)) return true;
  const target = String(topic || '') + ' ' + String(koreanTopic || '');
  const targetIsKneeCut = /knee[\s-]*(slice|cut|slide)/i.test(target) || /니\s*(슬라이스|슬라이드|컷)/.test(target);
  const otherHit = OTHER_TECHNIQUES.some((re) => {
    if (!re.test(t)) return false;
    if (re.test(target)) return false;
    if (targetIsKneeCut && /knee/.test(re.source) && !/shield/.test(re.source)) return false;
    // 레그 드래그로 니 쉴드·프레임을 넘는 영상은 같은 기술로 본다. 니컷이 함께 있으면 콤비네이션이다.
    if (/shield/.test(re.source) && /leg\s*drag|레그\s*드래그|레그드래그/i.test(t) && !/knee[\s-]*(cut|slice|slide)|니\s*(슬라이스|슬라이드|컷)/i.test(t)) return false;
    return true;
  });
  if (!otherHit) return false;
  return /\bto\b|\bwith\b|\bvs\b|\bv\b|&|\band\b|\/|\||\+|,|에서|으로|전환/i.test(t);
}

const STAGE_PATTERNS = {
  1: /fundamental|basic|basics|beginner|essential|complete guide|step[- ]by[- ]step|tutorial|explained|introduction|entry|entries|setup|set up|how to|기본|기초|입문|원리/i,
  2: /detail|details|grip|grips|pressure|secret|fix|improve|tighten|effective|key|tip|tips|디테일|그립|핵심/i,
  3: /knee[\s-]*shield|shield|frame|frames|beat|stop|against|when (they|your opponent|opponent)|problem|solution|advanced|counter|니\s*쉴드|프레임|방어|대응|돌파/i,
  4: /drill|drills|drilling|sparring|rolling|live|positional|chain|flow|reaction|training|practice|드릴|스파링|롤링|연습/i
};

function stageScore(video, weekNumber) {
  const title = String(video.title || '');
  const text = [title, video.description_snippet, ...(video.timestamps || []).map((t) => t.label)].filter(Boolean).join(' ');
  let score = 0;
  const pattern = STAGE_PATTERNS[Number(weekNumber)] || STAGE_PATTERNS[4];
  if (pattern.test(title)) score += 6;
  else if (pattern.test(text)) score += 3;
  const seconds = parseDurationSeconds(video.duration || '');
  if (seconds >= 180) score += 2;
  if ((video.timestamps || []).length >= 3) score += 3;
  if (Number(weekNumber) === 4 && /fundamental|basic|basics|beginner|entr(y|ies)|tutorial/i.test(title) && !STAGE_PATTERNS[4].test(title)) score -= 6;
  if (Number(weekNumber) === 3 && !STAGE_PATTERNS[3].test(text)) score -= 2;
  return score;
}

async function selectYouTube(queries, count, excluded, { excludeNoGi = false, maxPerChannel = 2, relevanceTerms = [], learningChannels = [], prioritySearches = [], coreTopic = '', koreanTopic = '' } = {}) {
  const selected = [];
  const selectedIds = new Set(excluded);
  const channelCounts = new Map();
  const deferred = [];

  async function trySelect(candidate, enforceChannelCap) {
    if (selected.length >= count || selectedIds.has(candidate.video_id)) return;
    if (!teachesSameTechnique(candidate, coreTopic, koreanTopic)) return;
    if (candidate.members_only) {
      console.error('YouTube 후보 제외 (멤버십 전용): ' + candidate.title);
      return;
    }
    if (excludeNoGi && isNoGi(`${candidate.title} ${candidate.url}`)) {
      console.error(`YouTube 후보 제외 (노기 전용): ${candidate.title}`);
      return;
    }
    const seconds = parseDurationSeconds(candidate.duration);
    if (seconds > 0 && (seconds < 45 || seconds > 2100)) {
      console.error(`YouTube 후보 제외 (길이 ${candidate.duration}): ${candidate.title}`);
      return;
    }
    const preferred = matchLearningChannel(candidate, learningChannels);
    const channelKey = preferred ? 'priority:' + preferred.id : String(candidate.channel || '').toLowerCase();
    if (enforceChannelCap && channelKey && (channelCounts.get(channelKey) || 0) >= maxPerChannel) {
      deferred.push(candidate);
      return;
    }
    try {
      const verified = await verifyYouTube(candidate);
      if (!teachesSameTechnique(verified, coreTopic, koreanTopic)) return;
      if (excludeNoGi && isNoGi(`${verified.title} ${verified.url}`)) {
        console.error(`YouTube 후보 제외 (노기 전용): ${verified.title}`);
        return;
      }
      const details = await fetchYouTubeDetails(verified.video_id);
      const enriched = { ...verified, ...details };
      const actualPreferred = matchLearningChannel(enriched, learningChannels);
      const paid = actualPreferred && actualPreferred.subscribed !== undefined;
      if (details.members_only || (paid && details.details_available === false)) {
        console.error('YouTube 후보 제외 (멤버십 전용 또는 공개 여부 미확인): ' + candidate.title);
        return;
      }
      selected.push(enriched);
      selectedIds.add(enriched.video_id);
      const verifiedChannelKey = actualPreferred ? 'priority:' + actualPreferred.id : String(enriched.channel || '').toLowerCase();
      if (verifiedChannelKey) channelCounts.set(verifiedChannelKey, (channelCounts.get(verifiedChannelKey) || 0) + 1);
      const stampInfo = enriched.timestamps.length ? ` · 챕터 ${enriched.timestamps.length}개` : '';
      console.error(`YouTube 선택: ${enriched.title} — ${enriched.channel}${stampInfo}`);
    } catch (error) {
      console.error(`YouTube 후보 제외 (${candidate.video_id}): ${error.message}`);
    }
  }

  if (prioritySearches.length) {
    const pools = await Promise.all(prioritySearches.map(async ({ channel, topic }) => {
      try {
        const results = await searchLearningChannel(channel, topic);
        const terms = [...relevanceTerms, topic, koreanTopic].filter(Boolean);
        return results
          .filter((video) => !video.members_only && !selectedIds.has(video.video_id))
          .filter((video) => topicMatches(video, coreTopic, koreanTopic))
          .map((video) => ({ video, score: priorityRelevance(video, channel, terms) }))
          .filter((item) => item.score > -1)
          .sort((a, b) => b.score - a.score)
          .map((item) => item.video);
      } catch (error) {
        console.error('우선 채널 검색 경고 (' + channel.name + '): ' + error.message);
        return [];
      }
    }));
    // 각 우선 채널에서 관련 무료 영상을 하나씩 먼저 선택하고, 나머지는 일반 검색으로 채운다.
    const priorityLimit = Math.min(count, Math.max(1, Math.ceil(count / 2)));
    for (const pool of pools) {
      if (selected.length >= priorityLimit) break;
      const before = selected.length;
      for (const candidate of pool) {
        await trySelect(candidate, true);
        if (selected.length > before) break;
      }
    }
  }

  const scoreCandidate = (video) => {
    const preferred = matchLearningChannel(video, learningChannels);
    if (!preferred) return relevanceScore(video.title, relevanceTerms);
    const related = !coreTopic || topicMatches(video, coreTopic, koreanTopic);
    return priorityRelevance(video, preferred, relevanceTerms) + (related ? 8 : 0);
  };

  for (const query of queries) {
    let candidates = [];
    try {
      candidates = await searchYouTube(query);
    } catch (error) {
      console.error(`YouTube 검색 경고 (${query}): ${error.message}`);
      continue;
    }
    if (relevanceTerms.length) {
      candidates = [...candidates].sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
    }
    for (const candidate of candidates) {
      if (selected.length >= count) break;
      await trySelect(candidate, true);
    }
    if (selected.length >= count) break;
  }

  if (selected.length < count && deferred.length) {
    console.error('채널 상한을 완화해 YouTube 영상을 추가로 찾습니다.');
    for (const candidate of deferred) {
      if (selected.length >= count) break;
      await trySelect(candidate, false);
    }
  }

  if (selected.length < count && selected.length >= 8) {
    console.error('YouTube 후보가 ' + selected.length + '개라 목표 ' + count + '개보다 적지만, 주간 영상과 원리 영상을 고를 수 있어 계속합니다.');
  } else if (selected.length < count) {
    throw new Error('새 YouTube 영상을 ' + count + '개 찾지 못했습니다. (' + selected.length + '개)');
  }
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
    if (host === 'reddit.com' || host.endsWith('.reddit.com')) return 'reddit.com';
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

async function selectSources(queries, count, excluded, { excludeNoGi = false, maxPerDomain = 1, redditOnly = false } = {}) {
  const selected = [];
  const selectedUrls = new Set(excluded);
  const attempted = new Set();
  const domainCounts = new Map();
  const searchResults = [];

  for (const query of queries) {
    let results = [];
    try {
      results = await searchWeb(query);
    } catch (error) {
      console.error(`웹 검색 경고 (${query}): ${error.message}`);
      continue;
    }
    searchResults.push(results);
    await collect(results, true);
    if (selected.length >= count) break;
  }

  async function collect(results, enforceDomainCap) {
    for (const result of results) {
      if (selected.length >= count) return;
      if (!result?.url || selectedUrls.has(result.url) || attempted.has(result.url)) continue;
      if (excludeNoGi && isNoGi(`${result.title} ${result.url}`)) {
        console.error(`원문 후보 제외 (노기 전용): ${result.title}`);
        attempted.add(result.url);
        continue;
      }
      const domain = sourceHost(result.url);
      if (!domain) continue;
      if (redditOnly && domain !== 'reddit.com') continue;
      if (!redditOnly && domain === 'reddit.com') continue;
      if (domain === 'reddit.com' && !/\/r\/bjj\/comments\//i.test(result.url)) continue;
      if (enforceDomainCap && (domainCounts.get(domain) || 0) >= maxPerDomain) continue;
      try {
        const path = new URL(result.url).pathname;
        if (/\/(tagged|category|collections|products)(\/|$)/i.test(path)) continue;
      } catch {
        continue;
      }
      attempted.add(result.url);
      try {
        const article = await readArticle(result.url);
        if (article.text.trim().length < 500) throw new Error('본문이 너무 짧습니다.');
        selected.push({ ...result, ...article, domain });
        selectedUrls.add(result.url);
        domainCounts.set(domain, (domainCounts.get(domain) || 0) + 1);
        console.error(`원문 선택: ${result.title} — ${domain}`);
      } catch (error) {
        console.error(`원문 후보 제외 (${result.url}): ${error.message}`);
      }
    }
  }

  // 1차 검색에서 도메인당 maxPerDomain개로 제한했으므로, 부족할 때만 상한을 완화한다.
  if (selected.length < count) {
    console.error('도메인 상한을 완화해 원문을 추가로 찾습니다.');
    for (const results of searchResults) {
      await collect(results, false);
      if (selected.length >= count) break;
    }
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

function videoInput(video, monthId, weekNumber, index, prefix, learningChannels = []) {
  const extracted = Array.isArray(video.timestamps) && video.timestamps.length
    ? video.timestamps
    : [{ time: '0:00', label: '영상 시작' }];
  return {
    id: `${prefix}-${monthId}-w${weekNumber}-${index + 1}`,
    video_id: video.video_id,
    title: video.title,
    title_ko: video.title,
    channel: video.channel,
    language: matchLearningChannel(video, learningChannels)?.language === 'ko' ? '한국어' : '영어',
    duration: video.duration || '–',
    url: video.url,
    timestamps: extracted,
    ...(video.description_snippet ? { description_snippet: video.description_snippet } : {}),
    tags: []
  };
}


async function discoverBriefingShorts(coreTopic, koreanTopic, learningChannels, weekNumber = 1, excluded = new Set()) {
  const uniqueQueries = (list) => [...new Set(list.map((q) => String(q || '').replace(/\s+/g, ' ').trim()).filter(Boolean))];
  const stageWords = { 1: ['basics', '기본'], 2: ['details', '디테일'], 3: ['knee shield', '니쉴드'], 4: ['drill', '드릴'] };
  const [enStage, koStage] = stageWords[Number(weekNumber)] || stageWords[1];
  const shortQueries = uniqueQueries([
    koreanTopic ? `김관장박사장 ${koreanTopic} #shorts` : '',
    koreanTopic ? `${koreanTopic} ${koStage} #shorts` : '',
    ...(/leg\s*drag|레그\s*드래그/i.test(String(coreTopic) + ' ' + String(koreanTopic)) ? [`레그드래그 #shorts`, `레그드래그 패스 쇼츠`, `런주짓수 레그드래그 #shorts`, `친근한 주짓쌤 레그드래그 #shorts`] : []),
    `JonThomasBJJ ${coreTopic} #shorts`,
    `Jordan Teaches Jiujitsu ${coreTopic} #shorts`,
    `Prism Jiu Jitsu ${coreTopic} #shorts`,
    `${coreTopic} ${enStage} #shorts`,
    `${coreTopic} pass #shorts`,
    `${coreTopic} bjj shorts`
  ]);
  const channelTabs = [
    ['JonThomasBJJ', 'https://www.youtube.com/@jonthomasbjj/shorts'],
    ['김관장박사장', 'https://www.youtube.com/@kimparkbjj/shorts'],
    ['Jordan Teaches Jiujitsu', 'https://www.youtube.com/@JordanTeachesJiujitsu/shorts'],
    ['런주짓수', 'https://www.youtube.com/results?search_query=' + encodeURIComponent('런주짓수 ' + (koreanTopic || coreTopic) + ' shorts')],
    ['친근한 주짓쌤', 'https://www.youtube.com/results?search_query=' + encodeURIComponent('친근한 주짓쌤 ' + (koreanTopic || coreTopic) + ' shorts')],
    ['Prism Jiu Jitsu', 'https://www.youtube.com/results?search_query=' + encodeURIComponent('Prism Jiu Jitsu ' + coreTopic + ' shorts')]
  ];
  const found = [];
  const seen = new Set();

  async function consider(v) {
    if (!v?.video_id || seen.has(v.video_id) || excluded.has(v.video_id)) return;
    seen.add(v.video_id);
    if (!teachesSameTechnique({ ...v, title: v.title || '' }, coreTopic, koreanTopic)) return;
    if (/방어|막는|defense|defend|콤비네이션|combination|combo|연계|토레안도|toreando/i.test(String(v.title || ''))) {
      console.error('쇼츠 후보 제외 (방어·연계): ' + (v.title || v.video_id));
      return;
    }
    if (!(await isRealShort(v.video_id))) {
      console.error('쇼츠 후보 제외 (실제 Shorts 아님): ' + (v.title || v.video_id));
      return;
    }
    const evidence = await fetchVideoEvidence(v.video_id);
    const seconds = evidence.length_seconds || parseDurationSeconds(v.duration || '');
    if (seconds > 180) return;
    let ok = null;
    try { ok = await verifyYouTube({ ...v, url: v.url || `https://www.youtube.com/watch?v=${v.video_id}` }); } catch { ok = null; }
    if (!ok) return;
    found.push({
      video_id: v.video_id,
      title: ok.title || v.title,
      channel: ok.channel || v.channel,
      url: `https://www.youtube.com/shorts/${v.video_id}`,
      duration: seconds ? formatShortDuration(seconds) : (v.duration || ''),
      description_snippet: evidence.description.slice(0, 400),
      is_real_short: true,
      is_membership: false
    });
    console.error('실제 쇼츠 후보: ' + (ok.title || v.title) + ' — ' + (ok.channel || v.channel));
  }

  for (const [channel, url] of channelTabs) {
    if (found.length >= 8) break;
    try {
      const { text } = await fetchText(url);
      const shorts = parseShortsLockups(text, channel);
      for (const v of shorts) {
        if (found.length >= 8) break;
        await consider(v);
      }
    } catch (error) {
      console.error('쇼츠 탭 경고 (' + channel + '): ' + error.message);
    }
  }

  for (const q of shortQueries) {
    if (found.length >= 8) break;
    try {
      const { text } = await fetchText(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`);
      const shorts = parseShortsLockups(text, '');
      const videos = parseYouTubeResults(text);
      for (const v of [...shorts, ...videos]) {
        if (found.length >= 8) break;
        await consider(v);
      }
    } catch { /* skip failed short search */ }
  }
  return found;
}

function parseShortsLockups(html, channel) {
  const data = extractJSONAssignment(html, 'var ytInitialData = ');
  const out = [];
  const seen = new Set();
  (function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (node.shortsLockupViewModel) {
      const item = node.shortsLockupViewModel;
      const id = item?.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId;
      const title = item?.overlayMetadata?.primaryText?.content || '';
      if (/^[A-Za-z0-9_-]{11}$/.test(id || '') && !seen.has(id)) {
        seen.add(id);
        out.push({ video_id: id, title, channel, url: `https://www.youtube.com/watch?v=${id}`, duration: '' });
      }
    }
    for (const value of Object.values(node)) walk(value);
  })(data);
  return out;
}

function formatShortDuration(seconds) {
  const s = Math.floor(Number(seconds) || 0);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

function decodePlaylistTitle(value) {
  return String(value || '').normalize('NFC').trim();
}

async function listMembershipPlaylistVideos(playlist, channelName) {
  const response = await fetch(playlist.url, {
    headers: { ...HEADERS, 'Accept-Language': 'ko-KR,ko;q=0.9' },
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const html = await response.text();
  const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/s);
  if (!match) return [];
  const data = JSON.parse(match[1]);
  const out = [];
  const seen = new Set();
  (function walk(node) {
    if (!node || typeof node !== 'object') return;
    const push = (id, title) => {
      const clean = decodePlaylistTitle(title);
      if (!id || !clean || seen.has(id) || /내용없음/.test(clean)) return;
      seen.add(id);
      out.push({
        video_id: id,
        title: clean,
        channel: channelName,
        url: `https://www.youtube.com/watch?v=${id}`,
        playlist_title: playlist.title,
        playlist_url: playlist.url,
        is_membership: true
      });
    };
    if (node.playlistVideoRenderer?.videoId) {
      const v = node.playlistVideoRenderer;
      push(v.videoId, v.title?.runs?.map((r) => r.text).join('') || v.title?.simpleText);
    }
    if (node.lockupViewModel?.contentId) {
      const l = node.lockupViewModel;
      push(l.contentId, l.metadata?.lockupMetadataViewModel?.title?.content);
    }
    for (const key of Object.keys(node)) walk(node[key]);
  })(data);
  return out;
}

async function buildMembershipCandidates(learningChannels, coreTopic, koreanTopic) {
  const paid = (learningChannels || []).filter((c) => c.paid || c.subscribed);
  const out = [];
  const terms = [coreTopic, koreanTopic]
    .flatMap((value) => String(value || '').split(/\s+/))
    .map((value) => value.replace(/[()]/g, '').trim())
    .filter((value) => value.length >= 2);
  for (const ch of paid) {
    for (const pl of (ch.membership_playlists || [])) {
      if (!pl?.url || !pl?.title) continue;
      const relevant = /패스|탑|하프|오픈|니슬|니컷|pass|top|half|open/i.test(pl.title) ||
        (koreanTopic && pl.title.includes(koreanTopic));
      out.push({
        title: pl.title,
        channel: ch.name || '김관장박사장',
        url: pl.url,
        is_membership: true,
        exact_match: Boolean(relevant)
      });
      try {
        const videos = await listMembershipPlaylistVideos(pl, ch.name || '김관장박사장');
        const ranked = videos
          .map((video) => {
            const hay = `${video.title} ${video.playlist_title}`.toLowerCase();
            const hits = terms.filter((term) => hay.includes(String(term).toLowerCase())).length;
            return { video, hits };
          })
          .sort((a, b) => b.hits - a.hits);
        const picked = (ranked.some((item) => item.hits > 0) ? ranked.filter((item) => item.hits > 0) : ranked).slice(0, 8);
        for (const item of picked) {
          out.push({ ...item.video, exact_match: item.hits > 0 });
        }
      } catch (error) {
        console.error(`멤버십 재생목록 영상 조회 경고 (${pl.title}): ${error.message}`);
      }
    }
  }
  return out;
}


async function checkReferencesWithModel({ weekNumber, coreTopic, koreanTopic, main, references, pool, membershipContext }) {
  if (!process.env.OPENCODE_GO_API_KEY) {
    console.error('참고 영상 모델 점검 생략: API 키 없음');
    return null;
  }
  const candidates = (pool || []).map((video) => ({
    video_id: video.video_id,
    title: video.title,
    channel: video.channel,
    duration: video.duration,
    description: String(video.description_snippet || '').slice(0, 280)
  }));
  const prompt = `이번 달 기술은 ${coreTopic} / ${koreanTopic} 입니다. ${weekNumber}주차 참고 영상이 같은 기술만 다루는지 판정하세요.
콤비네이션 패스, 니컷/니슬라이스 중심, 토레안도 중심, 방어 중심, 다른 기술 중심 영상은 참고에서 제외하세요.
레그 드래그로 니 쉴드나 프레임을 넘는 영상은 같은 기술로 볼 수 있습니다. 니컷 콤비네이션은 제외합니다.
메인 영상은 바꾸지 마세요.

메인: ${JSON.stringify({ video_id: main.video_id, title: main.title })}
현재 참고: ${JSON.stringify(references.map((v) => ({ video_id: v.video_id, title: v.title, channel: v.channel })))}
후보: ${JSON.stringify(candidates)}
멤버십 재생목록 맥락: ${JSON.stringify(membershipContext)}

JSON만 출력하세요.
{"keep_reference_ids": ["유지할 참고 video_id"], "replacement_ids": ["같은 기술인 대체 video_id"], "rejected": [{"video_id": "", "reason": ""}]}`;
  const generated = await requestCurriculum({
    messages: [
      { role: 'system', content: '당신은 주짓수 영상 선별자입니다. 같은 기술만 남깁니다. JSON만 출력합니다.' },
      { role: 'user', content: prompt }
    ],
    sessionId: 'bjj-ref-check-' + weekNumber,
    userAgent: 'bjj-study-discovery/1.0'
  });
  const text = String(generated.content || '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  const parsed = JSON.parse(text.slice(start, end + 1));
  const byId = new Map((pool || []).map((video) => [video.video_id, video]));
  const keep = [];
  for (const id of [...(parsed.keep_reference_ids || []), ...(parsed.replacement_ids || [])]) {
    const video = byId.get(id);
    if (!video || video.video_id === main.video_id) continue;
    if (keep.some((item) => item.video_id === video.video_id)) continue;
    if (/knee[\s-]*(cut|slice|slide)|니\s*(슬라이스|슬라이드|컷)|콤비네이션|combination/i.test(video.title || '')) continue;
    keep.push(video);
    if (keep.length >= 3) break;
  }
  if (keep.length < 3) {
    for (const video of references) {
      if (keep.length >= 3) break;
      if (!keep.some((item) => item.video_id === video.video_id)) keep.push(video);
    }
  }
  console.error(weekNumber + '주차 참고 모델 점검: ' + keep.map((v) => v.title).join(' | '));
  if (Array.isArray(parsed.rejected) && parsed.rejected.length) {
    console.error('참고 제외: ' + parsed.rejected.map((item) => (item.video_id || '') + ' ' + (item.reason || '')).join(' | '));
  }
  return [main, ...keep.slice(0, 3)];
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
  if (!target || (target.status !== 'planned' && !args.force)) throw new Error(`${monthId} ${weekNumber}주차는 예정 상태가 아닙니다.`);

  const technique = month.technique || {};
  const used = usedLinks(month);
  const selectedDir = resolve(ROOT, 'data', 'inputs', monthId);
  const savedSelections = [];
  if (existsSync(selectedDir)) {
    const fsSync = await import('node:fs');
    for (const file of fsSync.readdirSync(selectedDir)) {
      const m = file.match(/^week-(\d+)\.json$/);
      if (!m || Number(m[1]) === weekNumber) continue;
      try {
        const saved = JSON.parse(fsSync.readFileSync(resolve(selectedDir, file), 'utf8'));
        savedSelections.push(saved);
        for (const video of saved.videos || []) if (video?.video_id) used.videos.add(video.video_id);
        for (const video of saved.principle_videos || []) if (video?.video_id) used.videos.add(video.video_id);
      } catch { /* ignore broken selection */ }
    }
  }
  if (savedSelections.length) console.log('같은 달 Phase A 선정 ' + savedSelections.length + '개 주차의 영상은 다시 고르지 않습니다.');
  if (args.force) {
    const keep = new Set();
    for (const week of month.weeks || []) {
      if (Number(week.week_number) < weekNumber) continue;
      for (const video of week.videos || []) if (video?.video_id) keep.add(video.video_id);
      for (const video of week.ai_summary?.principle_videos || []) if (video?.video_id) keep.add(video.video_id);
    }
    for (const id of keep) used.videos.delete(id);
  }
  const configPath = resolve(ROOT, 'data/config.json');
  const config = existsSync(configPath) ? JSON.parse(await readFile(configPath, 'utf8')) : {};
  const learning = normalizeLearningChannels(config.learning_channels);
  const learningChannels = activeLearningChannels(learning);
  const giPreference = String(config?.profile?.gi_preference || 'Gi').trim();
  const isNoGiPref = isNoGi(giPreference) || /노기/i.test(giPreference);
  const giFocused = !isNoGiPref && (/gi/i.test(giPreference) || /도복/i.test(giPreference)) && !/병행|both/i.test(giPreference);
  const bothModes = !giFocused && !isNoGiPref;
  const giQuery = giFocused ? 'gi' : (isNoGiPref ? 'no gi' : '');

  const rawTopic = technique.name_en || technique.name_ko || 'BJJ';
  const baseTopic = rawTopic.replace(/&.*$/, '').replace(/\s+/g, ' ').trim() || rawTopic;
  // 따옴표 정확 일치 검색용 핵심 기술명은 'Gi' 접두어를 분리해 검색 결과 누락을 방지한다.
  const coreTopic = baseTopic.replace(/\bgi\b/gi, '').replace(/\s+/g, ' ').trim() || baseTopic;
  setRoadmapMatchTerms(technique.roadmap?.match_terms);
  const roadmapTerms = (Array.isArray(technique.roadmap?.search_terms) ? technique.roadmap.search_terms : []).map((t) => String(t || '').trim()).filter(Boolean);
  if (roadmapTerms.length) console.log('로드맵 검색어: ' + roadmapTerms.join(' | '));
  const searchTopic = giFocused ? `${coreTopic} gi` : (isNoGiPref ? `${coreTopic} no gi` : coreTopic);

  const tags = Array.isArray(target.tags) && target.tags.length ? target.tags : [technique.category || 'BJJ'];
  const subtopic = target.subtopic || `${weekNumber}주차 학습 주제`;
  const englishTerms = translateBjjTerms(subtopic, tags);
  const weekFocusEn = englishTerms.slice(0, 2).join(' ');
  const weekPrimaryEn = englishTerms[0] || '';
  const uniqueQueries = (list) => list
    .map((query) => String(query || '').replace(/\s+/g, ' ').trim())
    .filter((query, index, array) => query && array.indexOf(query) === index);

  // 주차별 세부 주제(영문 BJJ 용어)를 1순위로 검색해 1주차와 중복되는 일반 영상만 잡히는 현상을 방지한다.
  const stageQueries = {
    1: [`${coreTopic} fundamentals`, `${coreTopic} basics step by step`, `${coreTopic} complete guide`, `김관장박사장 ${technique.name_ko || ''} 기본`],
    2: [`${coreTopic} details`, `${coreTopic} grip details`, `${coreTopic} most important detail`],
    3: [`${coreTopic} vs knee shield`, `${coreTopic} knee shield`, `${coreTopic} against frames`, `${coreTopic} when opponent defends`],
    4: [`${coreTopic} drills`, `${coreTopic} drilling`, `${coreTopic} sparring`, `${coreTopic} live rolling`]
  };
  let youtubeQueries = uniqueQueries([
    ...(stageQueries[weekNumber] || []),
    weekFocusEn ? `${coreTopic} ${weekFocusEn} ${giQuery} BJJ` : '',
    weekPrimaryEn ? `${coreTopic} ${weekPrimaryEn} ${giQuery} jiu jitsu` : '',
    weekFocusEn ? `${weekFocusEn} ${giQuery} jiu jitsu tutorial` : '',
    `"${coreTopic}" ${giQuery} jiu jitsu`,
    `${searchTopic} jiu jitsu tutorial`,
    `${coreTopic} guard passing BJJ`,
    `${subtopic} BJJ`,
    `${technique.name_ko || coreTopic} BJJ`,
    bothModes && weekFocusEn ? `${coreTopic} ${weekFocusEn} no gi` : '',
    bothModes ? `${coreTopic} no gi jiu jitsu` : ''
  ]);
  console.log(`검색 프로필: ${giPreference}${giFocused ? ' (도복 중심)' : ''} · 주제: ${subtopic}${weekFocusEn ? ` [${weekFocusEn}]` : ''}`);
  const koreanTopic = String(technique.name_ko || '')
    .replace(/\([^)]*\)/g, ' ')
    .trim()
    .replace(/^(도복|노기)\s*/, '')
    .split(/\s*[&·|]\s*/)[0]
    .replace(/\s+패스$/, '')
    .trim() || coreTopic;
  youtubeQueries = uniqueQueries([...roadmapTerms.map((t) => t + ' bjj'), ...roadmapTerms, ...youtubeQueries, 
    `${koreanTopic} 패스`,
    `${koreanTopic} 주짓수`,
    ...(/leg\s*drag/i.test(coreTopic) ? [`레그드래그 패스`] : []),
    ...(Number(weekNumber) === 1 ? [`${koreanTopic} 기본`, ...(/leg\s*drag/i.test(coreTopic) ? ['레그드래그 기초'] : [])] : []),
    ...(Number(weekNumber) === 2 ? [`${koreanTopic} 디테일`, ...(/leg\s*drag/i.test(coreTopic) ? ['레그드래그 그립'] : [])] : []),
    ...(Number(weekNumber) === 3 ? [`${koreanTopic} 니쉴드`, ...(/leg\s*drag/i.test(coreTopic) ? ['레그드래그 니쉴드', '레그드래그 프레임'] : [])] : []),
    ...(Number(weekNumber) === 4 ? [`${koreanTopic} 드릴`, ...(/leg\s*drag/i.test(coreTopic) ? ['레그드래그 드릴', '레그드래그 스파링'] : [])] : [])
  ]);

  const prioritySearches = learningChannels.map((channel) => ({
    channel,
    topic: channel.language === 'ko' ? koreanTopic : searchTopic
  }));
  if (prioritySearches.length) {
    console.error('우선 채널 검색: ' + prioritySearches.map(({ channel, topic }) => (channel.search_hint || channel.name) + ' ' + topic).join(' | '));
  }
  const relevanceTerms = [coreTopic, ...englishTerms.slice(0, 3)].filter(Boolean);
  const discoveredVideos = await selectYouTube(youtubeQueries, 24, used.videos, {
    excludeNoGi: giFocused, maxPerChannel: 3, relevanceTerms,
    learningChannels, prioritySearches, coreTopic, koreanTopic
  });
  // 관련성이 있는 우선 채널을 먼저, 그다음 챕터/타임스탬프가 풍부한 영상을 주간 추천 영상(상위 4개)에 배치한다.
  const priorityRank = (video) => (
    matchLearningChannel(video, learningChannels) && topicMatches(video, coreTopic, koreanTopic) ? 1 : 0
  );
  const longEnough = (video) => (parseDurationSeconds(video.duration || '') >= 120 ? 1 : 0);
  const rankedVideos = [...discoveredVideos].sort((a, b) =>
    (longEnough(b) - longEnough(a)) || (priorityRank(b) - priorityRank(a)) || ((b.timestamps?.length || 0) - (a.timestamps?.length || 0))
  );
  // 메인 영상은 약 4분 이상이고, 가능하면 실제 챕터가 있는 단계 적합 영상으로 고른다.
  const secondsOf = (video) => parseDurationSeconds(video.duration || '');
  const chapterCount = (video) => (video.timestamps || []).filter((t) => t && t.time && !/^0?0:00$/.test(String(t.time).trim())).length;
  const kneeCutTitle = (video) => /knee[\s-]*(cut|slice|slide)|니\s*(슬라이스|슬라이드|컷)/i.test(String(video.title || ''));
  const shieldText = (video) => /knee[\s-]*shield|니\s*쉴드|니쉴드|프레임/i.test(String(video.title || ''));
  const mainEligible = (video, minSeconds) => {
    const sec = secondsOf(video);
    if (sec > 0 && sec < minSeconds) return false;
    if (Number(weekNumber) === 3 && kneeCutTitle(video)) return false;
    if (Number(weekNumber) === 3 && !shieldText(video)) return false;
    return true;
  };
  const mainScore = (video) => {
    let score = stageScore(video, weekNumber);
    const chapters = chapterCount(video);
    if (chapters >= 2) score += 8;
    else if ((video.timestamps || []).length >= 3) score += 3;
    const sec = secondsOf(video);
    if (sec >= 240) score += 5;
    if (sec >= 420) score += 2;
    if (sec > 0 && sec < 120) score -= 12;
    return score;
  };
  let mainPool = rankedVideos.filter((video) => mainEligible(video, 240));
  if (!mainPool.length && Number(weekNumber) === 3) {
    mainPool = rankedVideos.filter((video) => {
      const sec = secondsOf(video);
      return !(sec > 0 && sec < 240) && !kneeCutTitle(video);
    });
    if (mainPool.length) console.error('3주차 니쉴드 제목 후보가 없어 니컷이 아닌 4분 이상 영상으로 완화합니다.');
  }
  if (!mainPool.length) {
    mainPool = rankedVideos.filter((video) => {
      const sec = secondsOf(video);
      return !(sec > 0 && sec < 180) && !(Number(weekNumber) === 3 && kneeCutTitle(video));
    });
    console.error('4분 이상 메인 후보가 없어 3분 이상 후보로 완화합니다.');
  }
  if (!mainPool.length) mainPool = rankedVideos.filter((video) => secondsOf(video) >= 180 || secondsOf(video) === 0);
  const byStage = [...mainPool].sort((a, b) => mainScore(b) - mainScore(a));
  const mainVideo = byStage[0] || rankedVideos[0];
  console.error(`${weekNumber}주차 메인 영상: ${mainVideo.title} — ${mainVideo.channel} (단계 점수 ${mainScore(mainVideo)}, 길이 ${mainVideo.duration}, 챕터 ${chapterCount(mainVideo)})`);
  const referencePool = rankedVideos.filter((video) => video.video_id !== mainVideo.video_id && !isCombinationOrOtherFocus(video.title, coreTopic, koreanTopic) && !kneeCutTitle(video));
  let weeklyRefs = referencePool.slice(0, 3);
  if (weeklyRefs.length < 3) {
    const extra = rankedVideos.filter((video) => video.video_id !== mainVideo.video_id && !weeklyRefs.some((r) => r.video_id === video.video_id) && !kneeCutTitle(video));
    weeklyRefs = [...weeklyRefs, ...extra].slice(0, 3);
  }
  let weekly = [mainVideo, ...weeklyRefs];
  const weeklyIds = new Set(weekly.map((v) => v.video_id));
  let principle = rankedVideos.filter((v) => !weeklyIds.has(v.video_id) && !kneeCutTitle(v)).slice(0, 4);
  if (principle.length < 4) {
    const extra = rankedVideos.filter((v) => !weeklyIds.has(v.video_id) && !principle.some((p) => p.video_id === v.video_id));
    principle = [...principle, ...extra].slice(0, 4);
  }

  // 핵심 원리 개념 클립 후보: 로드맵 핵심 개념을 설명하는 쇼츠와 짧은 설명 영상을 모읍니다.
  const roadmapMonth = (() => {
    try {
      const roadmap = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'roadmaps', monthId.slice(0, 4) + '.json'), 'utf8'));
      return (roadmap.months || []).find((m) => m.month === monthId) || null;
    } catch { return null; }
  })();
  const conceptQueries = uniqueQueries([
    coreEnglishPhrase(coreTopic) + ' why it works bjj',
    coreEnglishPhrase(coreTopic) + ' concept explained',
    coreEnglishPhrase(coreTopic) + ' shorts',
    weekFocusEn ? weekFocusEn + ' explained bjj' : '',
    ...((roadmapMonth?.key_concepts || []).slice(0, 2).map((_, i) => coreEnglishPhrase(coreTopic) + (i ? ' details explained' : ' mechanics')))
  ]);
  const conceptSeen = new Set();
  const conceptPool = [];
  for (const query of conceptQueries) {
    try {
      for (const video of await searchYouTube(query)) {
        if (!video?.video_id || conceptSeen.has(video.video_id)) continue;
        conceptSeen.add(video.video_id);
        conceptPool.push(video);
      }
    } catch (error) {
      console.error('개념 클립 검색 경고: ' + error.message);
    }
  }
  const monthConceptClips = new Set();
  try {
    const monthFile = path.join(ROOT, 'data', 'months', monthId + '.json');
    if (fs.existsSync(monthFile)) {
      const monthData = JSON.parse(fs.readFileSync(monthFile, 'utf8'));
      for (const w of monthData.weeks || []) {
        if (Number(w.week_number) === Number(weekNumber)) continue;
        for (const clip of w.ai_summary?.concept_clips || []) if (clip?.video_id) monthConceptClips.add(clip.video_id);
      }
    }
  } catch {}
  const conceptClipCandidates = [];
  const conceptRanked = [...conceptPool, ...rankedVideos.filter((v) => v.video_id !== mainVideo.video_id)]
    .filter((v) => !monthConceptClips.has(v.video_id) && !v.is_membership);
  for (const video of conceptRanked) {
    if (conceptClipCandidates.length >= 6) break;
    if (conceptClipCandidates.some((c) => c.video_id === video.video_id)) continue;
    let verified;
    try { verified = await verifyYouTube(video); } catch { continue; }
    let isShort = false;
    try { isShort = await isRealShort(video.video_id); } catch {}
    conceptClipCandidates.push({
      video_id: video.video_id,
      title: verified.title,
      channel: verified.channel,
      duration: video.duration || '',
      is_short: isShort,
      url: isShort ? 'https://www.youtube.com/shorts/' + video.video_id : 'https://www.youtube.com/watch?v=' + video.video_id
    });
  }
  console.error(weekNumber + '주차 개념 클립 후보 ' + conceptClipCandidates.length + '개');

  // 노기(No-Gi) 전용 영상 후보: 메인 영상과 다른 별도의 노기 영상을 찾습니다.
  let nogiVideo = null;
  const nogiQueries = uniqueQueries([
    coreEnglishPhrase(coreTopic) + ' no gi bjj',
    weekFocusEn ? weekFocusEn + ' no gi bjj' : '',
    coreEnglishPhrase(coreTopic) + ' nogi guard pass'
  ]);
  for (const query of nogiQueries) {
    if (nogiVideo) break;
    try {
      for (const video of await searchYouTube(query)) {
        if (!video?.video_id || video.video_id === mainVideo.video_id || video.is_membership) continue;
        if (!/no[\s-]?gi|노기/i.test(video.title || '')) continue;
        try {
          const verified = await verifyYouTube(video);
          nogiVideo = {
            video_id: video.video_id,
            title: verified.title,
            channel: verified.channel,
            url: 'https://www.youtube.com/watch?v=' + video.video_id
          };
          break;
        } catch {}
      }
    } catch (error) {
      console.error('노기 영상 검색 경고: ' + error.message);
    }
  }
  console.error(weekNumber + '주차 노기 전용 영상: ' + (nogiVideo ? nogiVideo.video_id + ' (' + nogiVideo.title + ')' : '없음'));

  const sourceSites = ['grapplearts.com', 'bjjee.com', 'jiujitsutimes.com', 'bjjfanatics.com/blogs/news'];
  const sourceQueries = uniqueQueries([
    ...(weekPrimaryEn ? sourceSites.map((site) => `site:${site} ${weekFocusEn || weekPrimaryEn} bjj`) : []),
    ...sourceSites.map((site) => `site:${site} "${coreTopic}" jiu jitsu`),
    weekFocusEn ? `${coreTopic} ${weekFocusEn} jiu jitsu` : '',
    `"${coreTopic}" jiu jitsu guard passing`,
    weekFocusEn ? `${weekFocusEn} passing jiu jitsu` : ''
  ]);
  // 주짓수 사이트의 공개 검색을 먼저 사용하고, 부족하면 기존 웹 검색으로 채운다.
  let blogSources = await selectDirectSources({
    topic: coreTopic,
    weekTerms: englishTerms.filter((term) => term !== coreEnglishPhrase(coreTopic).toLowerCase()),
    count: 3,
    excluded: used.sources,
    excludeNoGi: giFocused
  });
  if (blogSources.length < 3) {
    console.error('직접 검색 원문이 부족해 웹 검색으로 추가 확보합니다.');
    const excludedSources = new Set([...used.sources, ...blogSources.map((source) => source.url)]);
    try {
      const extra = await selectSources(sourceQueries, 3 - blogSources.length, excludedSources, { excludeNoGi: giFocused, maxPerDomain: 1 });
      blogSources = [...blogSources, ...extra];
    } catch (error) {
      console.error('웹 검색 원문 경고: ' + error.message);
      blogSources = await selectDirectSources({
        topic: coreTopic, weekTerms: englishTerms, count: 3, excluded: used.sources,
        excludeNoGi: giFocused, allowReuse: true
      });
      if (blogSources.length < 3) throw error;
    }
  }
  const sources = blogSources;
  const previousShorts = new Set();
  for (const week of month.weeks || []) {
    if (args.force && Number(week.week_number) >= weekNumber) continue;
    for (const short of week.mat_briefing?.shorts || []) if (short?.video_id) previousShorts.add(short.video_id);
  }
  for (const saved of savedSelections) {
    for (const short of saved.briefing_shorts || []) if (short?.video_id) previousShorts.add(short.video_id);
  }
  // 실제 Shorts만, 이전 주차와 겹치지 않게. 맞는 쇼츠가 없으면 비워 둔다.
  const briefingShorts = await discoverBriefingShorts(coreTopic, koreanTopic, learningChannels, weekNumber, previousShorts);
  const earlierMembers = earlierMembershipUses(monthId);
  const memberTerms = techniqueTerms(technique, []);
  const weekMemberTerms = [...memberTerms, subtopic, ...(Array.isArray(target.planned_focus) ? target.planned_focus : [])].filter(Boolean);
  let selectedMembership = (Array.isArray(target.membership_candidates) ? [...target.membership_candidates] : [])
    .filter((v) => {
      if (v?.video_id && earlierMembers.has(v.video_id)) {
        console.log('멤버십 후보 제외 (이전 달 사용: ' + earlierMembers.get(v.video_id).join(', ') + '): ' + v.video_id + ' ' + (v.title || ''));
        return false;
      }
      return true;
    });
  const coreMembership = technique.membership_core_video && !earlierMembers.has(technique.membership_core_video.video_id)
    ? technique.membership_core_video
    : null;
  if (technique.membership_core_video?.video_id && !coreMembership) {
    console.log('월 핵심 멤버십 영상 제외 (이전 달 사용): ' + technique.membership_core_video.video_id);
  }
  if (!selectedMembership.length) {
    const pool = await buildMembershipCandidates(learningChannels, coreTopic, koreanTopic);
    const ranked = pool
      .filter((v) => v.video_id && !earlierMembers.has(v.video_id))
      .map((v) => ({ v, score: membershipTitleScore(v.title, weekMemberTerms) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);
    if (ranked.length) {
      selectedMembership = ranked.slice(0, 2).map((x) => ({
        video_id: x.v.video_id,
        title: x.v.title,
        channel: x.v.channel,
        url: x.v.url || ('https://www.youtube.com/watch?v=' + x.v.video_id),
        playlist_title: x.v.playlist_title,
        playlist_url: x.v.playlist_url,
        is_membership: true,
        exact_match: true
      }));
      console.log('이전 달에 쓰지 않은 멤버십 영상으로 교체: ' + selectedMembership.map((v) => v.video_id + ' ' + v.title).join(' | '));
    } else {
      console.log('이전 달에 쓰지 않았고 제목이 맞는 멤버십 영상이 없어 이번 주 멤버십 과제를 비웁니다.');
    }
  }
  if (coreMembership?.video_id && !selectedMembership.some((v) => v.video_id === coreMembership.video_id)) {
    selectedMembership.push({
      video_id: coreMembership.video_id,
      title: coreMembership.title,
      channel: coreMembership.channel,
      url: coreMembership.url,
      is_membership: true,
      exact_match: Boolean(coreMembership.exact_match)
    });
  }
  let membershipCandidates;
  if (Array.isArray(target.membership_candidates)) {
    membershipCandidates = selectedMembership.map((v, i) => ({
      ...v,
      selected_for_week: i < target.membership_candidates.length
    }));
  } else {
    membershipCandidates = await buildMembershipCandidates(learningChannels, coreTopic, koreanTopic);
  }

  const membershipContext = (membershipCandidates || []).slice(0, 30).map((item) => ({
    title: item.title,
    video_id: item.video_id || '',
    playlist_title: item.playlist_title || ''
  }));
  // 영상 선택은 코드가 합니다. 참고 영상 모델 점검은 호출하지 않습니다.
  try {
    const checked = null && await checkReferencesWithModel({
      weekNumber,
      coreTopic,
      koreanTopic,
      main: weekly[0],
      references: weekly.slice(1),
      pool: rankedVideos,
      membershipContext
    });
    if (checked) {
      weekly = checked;
      const ids = new Set(weekly.map((video) => video.video_id));
      principle = rankedVideos.filter((video) => !ids.has(video.video_id)).slice(0, 4);
      if (principle.length < 4) {
        const extra = rankedVideos.filter((video) => !ids.has(video.video_id) && !principle.some((item) => item.video_id === video.video_id));
        principle = [...principle, ...extra].slice(0, 4);
      }
    }
  } catch (error) {
    console.error('참고 영상 모델 점검 경고: ' + error.message);
  }

  // 제목이 아니라 설명·챕터에 이번 주 부제목 디테일이 있는지로 후보를 점수화합니다. 설명이 없으면 자막 확인 대상으로 표시합니다.
  const requiredText = [subtopic, coreTopic, koreanTopic].filter(Boolean).join(' ');
  const scoreCandidate = (video, role) => {
    const cov = descriptionCoverage(video, requiredText);
    return {
      video_id: video.video_id,
      role,
      description_score: Number(cov.score.toFixed(2)),
      has_description: cov.hasDescription,
      matched: cov.matched,
      needs_transcript_check: !cov.hasDescription || cov.score < (role === 'main' ? 0.5 : 0.25),
      note: !cov.hasDescription ? '설명 없음 — 제목만으로 확정하지 말고 자막으로 확인' : (cov.score < 0.25 ? '설명에 이번 주 디테일이 부족함 — 자막으로 확인' : '설명·챕터에서 디테일 확인')
    };
  };
  const contentSelection = [
    ...weekly.map((video, index) => scoreCandidate(video, index === 0 ? 'main' : 'reference')),
    ...principle.map((video) => scoreCandidate(video, 'principle')),
    ...(briefingShorts || []).map((video) => scoreCandidate(video, 'short'))
  ];
  for (const row of contentSelection) {
    if (row.needs_transcript_check) console.error('내용 확인 필요: ' + row.role + ' ' + row.video_id + ' — ' + row.note);
  }

  const input = {
    month_id: monthId,
    week_number: weekNumber,
    label: target.label || `${weekNumber}주차`,
    date_range: target.date_range || '',
    subtopic,
    tags,
    briefing_shorts: briefingShorts,
    membership_candidates: membershipCandidates,
    membership_context: membershipContext,
    videos: weekly.map((video, index) => ({
      ...videoInput(video, monthId, weekNumber, index, 'yt', learningChannels),
      role: index === 0 ? 'main' : 'reference',
      is_primary: index === 0,
      tags
    })),
    nogi_video: nogiVideo,
    concept_clip_candidates: conceptClipCandidates,
    principle_videos: principle.map((video, index) => {
      const member = membershipCandidates.filter((v) => v.selected_for_week)[0];
      if (index === 0 && member && member.exact_match !== false) {
        return {
          id: 'principle-' + monthId + '-w' + weekNumber + '-1',
          video_id: member.video_id,
          title: member.title,
          title_ko: member.title,
          channel: member.channel,
          language: '한국어',
          url: member.url,
          start: 0,
          is_membership: true,
          tags
        };
      }
      return {
        ...videoInput(video, monthId, weekNumber, index, 'principle', learningChannels),
        start: 0,
        tags
      };
    }),
    content_selection: contentSelection,
    sources: sources.map((source, index) => ({
      id: `src-${monthId}-w${weekNumber}-${index + 1}`,
      source: source.domain === 'reddit.com' ? 'Reddit · r/bjj' : SOURCE_NAMES[source.domain],
      source_type: source.domain === 'reddit.com' ? 'reddit' : 'blog',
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

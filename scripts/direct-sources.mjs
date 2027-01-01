// Search the public article APIs and sitemaps of BJJ sites directly.
// Used because general web search engines may return no results to automated runners.
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; bjj-study-discovery/1.0)',
  Accept: 'application/json,text/html,application/xml;q=0.9,*/*;q=0.8'
};

function decodeEntities(value) {
  return String(value || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function plain(html) {
  return decodeEntities(String(html || '').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ').trim();
}

async function get(url) {
  const response = await fetch(url, { headers: HEADERS, redirect: 'follow', signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error('HTTP ' + response.status + ': ' + url);
  return response.text();
}

export function coreEnglishPhrase(topic) {
  return String(topic || '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/\b(bjj|jiu[ -]?jitsu)\b/gi, ' ')
    .replace(/\s+(guard\s+)?pass(es|ing)?\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function phraseMatcher(topic) {
  const en = coreEnglishPhrase(topic).toLowerCase();
  if (/knee[\s-]*(slice|cut|slide)/.test(en)) return /knee[\s-]*(slice|cut|slide)s?/gi;
  const escape = (s) => [...s].map((c) => (/[a-z0-9]/.test(c) ? c : '\\' + c)).join('');
  const parts = en.split(/[\s-]+/).filter(Boolean).map(escape);
  if (!parts.length) return /$a/gi;
  return new RegExp(parts.join('[\\s-]*'), 'gi');
}

export function countMatches(text, regex) {
  return (String(text || '').match(new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : regex.flags + 'g')) || []).length;
}

function isDefense(title) {
  return /\b(defend|defending|defense|defence|counter|counters|countering)\b|방어/i.test(title);
}

async function fanatics(queries, matcher) {
  const out = new Map();
  const add = (url, title, extra = {}) => {
    try {
      const u = new URL(url, 'https://bjjfanatics.com');
      u.search = '';
      u.hash = '';
      if (!/^\/blogs\//.test(u.pathname)) return;
      const key = u.href;
      if (!out.has(key) || (extra.text && !out.get(key).text)) out.set(key, { title, url: key, domain: 'bjjfanatics.com', ...extra });
    } catch { /* ignore invalid URL */ }
  };

  for (const q of queries) {
    try {
      const url = 'https://bjjfanatics.com/search/suggest.json?q=' + encodeURIComponent(q) +
        '&resources[type]=article&resources[limit]=10&resources[options][fields]=title,body';
      const data = JSON.parse(await get(url));
      for (const a of data?.resources?.results?.articles || []) {
        const text = plain(a.body);
        add(a.url, plain(a.title), text.length >= 500 ? { text: text.slice(0, 7000), published: String(a.published_at || '').slice(0, 10) } : {});
      }
    } catch (error) {
      console.error('BJJ Fanatics 검색 경고: ' + error.message);
    }
  }

  try {
    const index = await get('https://bjjfanatics.com/sitemap.xml');
    const maps = [...index.matchAll(/<loc>([^<]*sitemap_articles[^<]*)<\/loc>/g)].map((m) => decodeEntities(m[1]));
    const results = await Promise.allSettled(maps.map((m) => get(m)));
    for (const result of results) {
      if (result.status !== 'fulfilled') continue;
      for (const m of result.value.matchAll(/<loc>([^<]+)<\/loc>/g)) {
        const url = decodeEntities(m[1]);
        const slug = url.split('/').pop().replace(/-/g, ' ');
        if (countMatches(slug, matcher) > 0 && !out.has(url)) add(url, slug);
      }
    }
  } catch (error) {
    console.error('BJJ Fanatics 사이트맵 경고: ' + error.message);
  }
  return [...out.values()];
}

async function wordpress(base, domain, phrase) {
  try {
    const url = base + '/wp-json/wp/v2/posts?search=' + encodeURIComponent(phrase) +
      '&per_page=100&_fields=link,title,content,date';
    const data = JSON.parse(await get(url));
    if (!Array.isArray(data)) return [];
    return data.map((p) => ({
      title: plain(p.title?.rendered),
      url: p.link,
      domain,
      text: plain(p.content?.rendered).slice(0, 7000),
      published: String(p.date || '').slice(0, 10),
      fullTextMentions: countMatches(plain(p.content?.rendered), phraseMatcher(phrase))
    }));
  } catch (error) {
    console.error(domain + ' 직접 검색 경고: ' + error.message);
    return [];
  }
}

async function readFanaticsArticle(item) {
  const html = await get(item.url);
  const title = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]*)"/i)?.[1] ||
    html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || item.title;
  const body = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1];
  if (!body) throw new Error('본문을 찾지 못했습니다.');
  return { ...item, title: plain(title), text: plain(body).slice(0, 7000) };
}

export async function selectDirectSources({ topic, weekTerms = [], count, excluded = [], excludeNoGi = false, allowReuse = false }) {
  const phrase = coreEnglishPhrase(topic);
  const matcher = phraseMatcher(phrase);
  const focus = weekTerms.filter(Boolean).slice(0, 2);
  const queries = [...new Set([
    ...(focus.length ? [phrase + ' ' + focus[0]] : []),
    phrase,
    phrase + ' details',
    phrase + 's'
  ])];

  const groups = await Promise.all([
    wordpress('https://www.grapplearts.com', 'grapplearts.com', phrase),
    wordpress('https://www.bjjee.com', 'bjjee.com', phrase),
    fanatics(queries, matcher),
    wordpress('https://bjjtribes.com', 'bjjtribes.com', phrase)
  ]);

  const normalize = (url) => String(url || '').replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();
  const weekWords = focus.join(' ').toLowerCase().split(/\s+/).filter((w) => w.length > 2);
  const defenseTopic = isDefense(topic);
  const candidates = groups.flat().filter((item) => {
    if (!item.url || !item.title) return false;
    if (excludeNoGi && /\bno[\s-]?gi\b/i.test(item.title)) return false;
    if (/\b(podcast|interview|now available|giveaway)\b/i.test(item.title)) return false;
    return true;
  }).map((item) => {
    const titleHits = countMatches(item.title, matcher);
    const bodyHits = item.fullTextMentions ?? countMatches(item.text, matcher);
    const hay = (item.title + ' ' + (item.text || '')).toLowerCase();
    const focusHits = weekWords.reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0);
    const score = Math.min(titleHits, 1) * 40 + Math.min(bodyHits, 10) + focusHits * 2 -
      (!defenseTopic && isDefense(item.title) ? 10 : 0);
    return { ...item, score, relevant: Boolean(titleHits) || bodyHits >= 3 };
  }).filter((item) => item.relevant).sort((a, b) => b.score - a.score);

  const selected = [];
  const excludedSet = new Set([...excluded].map(normalize));
  const urls = new Set();
  const domains = new Map();

  const collect = async (enforceDomainCap, reuse) => {
    for (let item of candidates) {
      if (selected.length >= count) return;
      const key = normalize(item.url);
      if (urls.has(key)) continue;
      if (!reuse && excludedSet.has(key)) continue;
      if (enforceDomainCap && (domains.get(item.domain) || 0) >= 1) continue;
      if (enforceDomainCap && !reuse && item.score < 25) continue;
      try {
        if (!item.text && item.domain === 'bjjfanatics.com') item = await readFanaticsArticle(item);
        if (!item.text || item.text.length < 500) continue;
        if (!countMatches(item.text, matcher) && !countMatches(item.title, matcher)) continue;
      } catch (error) {
        console.error('원문 후보 제외 (' + item.url + '): ' + error.message);
        continue;
      }
      urls.add(key);
      domains.set(item.domain, (domains.get(item.domain) || 0) + 1);
      selected.push({
        title: item.title,
        url: item.url,
        domain: item.domain,
        text: item.text,
        published: item.published || ''
      });
      console.error('원문 선택 (사이트 직접 검색' + (reuse ? ', 이전 주 원문 재사용' : '') + '): ' + item.title + ' — ' + item.domain);
    }
  };

  await collect(true, false);
  await collect(false, false);
  if (allowReuse && selected.length < count) await collect(false, true);
  return selected;
}

// YouTube evidence helpers: real chapters, descriptions, captions when obtainable,
// and a strict check that a video is an actual YouTube Short.

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9'
};

function extractAssignment(html, marker) {
  const start = html.indexOf(marker);
  if (start < 0) return null;
  const i = html.indexOf('{', start);
  if (i < 0) return null;
  let depth = 0, str = false, esc = false;
  for (let j = i; j < html.length; j += 1) {
    const c = html[j];
    if (str) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') str = false;
      continue;
    }
    if (c === '"') str = true;
    else if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) {
        try { return JSON.parse(html.slice(i, j + 1)); } catch { return null; }
      }
    }
  }
  return null;
}

export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? h + ':' + String(m).padStart(2, '0') + ':' + sec : m + ':' + sec;
}

export function timeToSeconds(time) {
  const parts = String(time || '').trim().split(':').map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return null;
  return parts.reduce((total, n) => total * 60 + n, 0);
}

function cleanLabel(label) {
  return String(label || '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
}

export function chaptersFromDescription(description) {
  const out = [];
  const seen = new Set();
  for (const raw of String(description || '').split(/\r?\n/)) {
    const line = raw.trim();
    // "0:21 Leg Drag Mechanics", "(0:21) ...", "Leg Drag Mechanics 0:21", "0:21 - ..."
    let m = line.match(/^[\[(]?(\d{1,2}:\d{2}(?::\d{2})?)[\])]?\s*[-–—:|.)]*\s*(.{2,120})$/);
    if (!m) {
      const tail = line.match(/^(.{2,120}?)\s*[-–—:|(]*\s*[\[(]?(\d{1,2}:\d{2}(?::\d{2})?)[\])]?$/);
      if (tail) m = [tail[0], tail[2], tail[1]];
    }
    if (!m) continue;
    const label = cleanLabel(m[2]);
    if (!label || seen.has(m[1]) || /^https?:/.test(label)) continue;
    seen.add(m[1]);
    out.push({ time: m[1], seconds: timeToSeconds(m[1]), label });
  }
  return out.length >= 2 ? out : [];
}

export function chaptersFromData(data) {
  const out = [];
  const seen = new Set();
  (function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (node.chapterRenderer) {
      const c = node.chapterRenderer;
      const seconds = Math.round(Number(c.timeRangeStartMillis || 0) / 1000);
      const label = cleanLabel(c.title?.simpleText || c.title?.runs?.map((r) => r.text).join(''));
      if (label && !seen.has(seconds)) {
        seen.add(seconds);
        out.push({ time: formatTime(seconds), seconds, label });
      }
    }
    for (const key of Object.keys(node)) walk(node[key]);
  })(data);
  return out.sort((a, b) => a.seconds - b.seconds);
}

async function getText(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...HEADERS, ...(options.headers || {}) },
    redirect: options.redirect || 'follow',
    signal: AbortSignal.timeout(options.timeoutMs || 20000)
  });
  return { status: response.status, ok: response.ok, url: response.url, location: response.headers.get('location'), text: options.headOnly ? '' : await response.text() };
}

function captionText(body) {
  try {
    const data = JSON.parse(body);
    return (data.events || [])
      .map((e) => (e.segs || []).map((s) => s.utf8 || '').join(''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  } catch {
    return String(body || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
}

async function fetchCaptions(player) {
  const tracks = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
  if (!tracks.length) return '';
  const ordered = [
    ...tracks.filter((t) => t.languageCode === 'en' && t.kind !== 'asr'),
    ...tracks.filter((t) => t.languageCode === 'en'),
    ...tracks.filter((t) => t.languageCode === 'ko'),
    ...tracks
  ];
  const tried = new Set();
  for (const track of ordered) {
    if (!track?.baseUrl || tried.has(track.baseUrl)) continue;
    tried.add(track.baseUrl);
    for (const suffix of ['&fmt=json3', '']) {
      try {
        const res = await getText(track.baseUrl + suffix, { timeoutMs: 15000 });
        if (!res.ok) continue;
        const text = captionText(res.text);
        if (text.length > 200) return text.slice(0, 9000);
      } catch { /* try next */ }
    }
    if (tried.size >= 3) break;
  }
  return '';
}

/** Full evidence for one video. Never throws. */
export async function fetchVideoEvidence(videoId, { captions = false } = {}) {
  const empty = { video_id: videoId, available: false, title: '', description: '', chapters: [], transcript: '', length_seconds: 0, playability: 'unknown' };
  try {
    const res = await getText('https://www.youtube.com/watch?v=' + encodeURIComponent(videoId));
    if (!res.ok) return empty;
    const player = extractAssignment(res.text, 'var ytInitialPlayerResponse = ');
    const data = extractAssignment(res.text, 'var ytInitialData = ');
    if (!player) return empty;
    const description = String(player?.videoDetails?.shortDescription || '');
    let chapters = chaptersFromDescription(description);
    const panel = chaptersFromData(data);
    if (panel.length > chapters.length) chapters = panel;
    const transcript = captions ? await fetchCaptions(player) : '';
    return {
      video_id: videoId,
      available: true,
      title: String(player?.videoDetails?.title || ''),
      channel: String(player?.videoDetails?.author || ''),
      description: description.replace(/https?:\/\/\S+/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, 2500),
      chapters: chapters.slice(0, 24),
      transcript,
      length_seconds: Number(player?.videoDetails?.lengthSeconds || 0),
      playability: player?.playabilityStatus?.status || 'unknown'
    };
  } catch {
    return empty;
  }
}

const shortCache = new Map();

/** True only when https://www.youtube.com/shorts/ID stays on /shorts (HTTP 200, no redirect to watch). */
export async function isRealShort(videoId) {
  if (shortCache.has(videoId)) return shortCache.get(videoId);
  let real = false;
  try {
    const res = await getText('https://www.youtube.com/shorts/' + encodeURIComponent(videoId), { redirect: 'manual', headOnly: true, timeoutMs: 15000 });
    real = res.status === 200;
  } catch {
    real = false;
  }
  shortCache.set(videoId, real);
  return real;
}

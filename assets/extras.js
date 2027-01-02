(function () {
  'use strict';

  const LOG_KEY = 'bjj-class-logs';
  const REVIEW_KEY = 'bjj-review';
  const HINT_KEY = 'bjj-install-hint';
  const INTERVALS = [0, 1, 3, 7, 14];
  const DAYS = ['일', '월', '화', '수', '목', '금', '토'];

  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
  const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
  const clip = (v, n) => {
    const s = clean(v);
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  };

  const store = {
    gameplan: null,
    index: null,
    roadmap: null,
    months: new Map(),
    nodeId: null,
    path: [],
    quiz: [],
    quizIndex: 0,
    quizRevealed: false,
    quizChoice: null,
    deferredPrompt: null
  };

  function today() {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date());
    const get = (t) => parts.find((x) => x.type === t).value;
    return get('year') + '-' + get('month') + '-' + get('day');
  }
  function ymNow() { return today().slice(0, 7); }
  function weekday() {
    const [y, m, d] = today().split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  }
  function addDays(s, n) {
    const d = new Date(s + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function validDate(s) {
    return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  }
  function monthLabel(id) {
    const hit = (store.index?.months || []).find((m) => m.id === id);
    if (hit?.label) return hit.label;
    const m = String(id || '').match(/^(\d{4})-(\d{2})$/);
    return m ? m[1] + '년 ' + Number(m[2]) + '월' : id;
  }
  function monthKnown(id) {
    return (store.index?.months || []).some((m) => m.id === id);
  }
  function statusOf(month) {
    const now = ymNow();
    if (!month) return 'upcoming';
    if (month < now) return 'learned';
    if (month === now) return 'current';
    return 'upcoming';
  }
  function statusLabel(status) {
    return status === 'learned' ? '배움' : status === 'current' ? '이번 달' : '예정';
  }
  function monthHref(month, week) {
    if (!monthKnown(month)) return '';
    const w = Number(week) || 1;
    return './?month=' + encodeURIComponent(month) + '&week=' + w;
  }

  function readJSON(key, fallback) {
    try {
      const value = JSON.parse(localStorage.getItem(key) || 'null');
      return value ?? fallback;
    } catch (error) {
      return fallback;
    }
  }
  function writeJSON(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  async function fetchJSON(path) {
    const response = await fetch(path, { cache: 'no-cache' });
    if (!response.ok) throw new Error(path);
    return response.json();
  }

  async function loadMonth(id) {
    if (store.months.has(id)) return store.months.get(id);
    const meta = (store.index?.months || []).find((m) => m.id === id);
    if (!meta?.file) {
      store.months.set(id, null);
      return null;
    }
    try {
      const data = await fetchJSON(meta.file);
      store.months.set(id, data);
      return data;
    } catch (error) {
      store.months.set(id, null);
      return null;
    }
  }

  /* ---------- sync ---------- */
  function readLogs() {
    const raw = readJSON(LOG_KEY, {});
    const entries = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw.entries || raw) : {};
    const out = {};
    Object.entries(entries || {}).forEach(([id, item]) => {
      if (!/^[\w-]+$/.test(id) || !item || typeof item !== 'object') return;
      out[id] = item;
    });
    return out;
  }
  function writeLogs(entries) {
    writeJSON(LOG_KEY, { version: 1, entries });
  }
  function readReview() {
    const raw = readJSON(REVIEW_KEY, {});
    const cards = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw.cards || raw) : {};
    return cards && typeof cards === 'object' ? cards : {};
  }
  function writeReview(cards) {
    writeJSON(REVIEW_KEY, { version: 1, cards });
  }

  function exportSync() {
    const logs = readLogs();
    const cards = readReview();
    const out = {};
    if (Object.keys(logs).length) out.classLogs = { version: 1, entries: logs };
    if (Object.keys(cards).length) out.review = { version: 1, cards };
    return out;
  }

  function mergeGroup(local, remoteMap, localClock, remoteClock) {
    const out = { ...local };
    const clock = { ...(localClock || {}) };
    const remote = remoteMap && typeof remoteMap === 'object' ? remoteMap : {};
    const keys = new Set([...Object.keys(remote), ...Object.keys(remoteClock || {})]);
    keys.forEach((key) => {
      if (!/^[\w:-]+$/.test(key) || ['__proto__', 'constructor', 'prototype'].includes(key)) return;
      const lt = Number(clock[key]) || 0;
      const rt = Number(remoteClock?.[key]) || 0;
      if (rt > lt) {
        if (Object.prototype.hasOwnProperty.call(remote, key)) out[key] = remote[key];
        else delete out[key];
        clock[key] = rt;
      } else if (rt === lt && rt === 0 && Object.prototype.hasOwnProperty.call(remote, key) && !Object.prototype.hasOwnProperty.call(out, key)) {
        out[key] = remote[key];
      }
    });
    return { data: out, clock };
  }

  function mergeExtras(remote, clock) {
    if (!remote || typeof remote !== 'object') return;
    if (remote.classLogs && typeof remote.classLogs === 'object') {
      const incoming = remote.classLogs.entries && typeof remote.classLogs.entries === 'object'
        ? remote.classLogs.entries : remote.classLogs;
      const merged = mergeGroup(readLogs(), incoming, clock.classLogs, remote.clock?.classLogs);
      writeLogs(merged.data);
      clock.classLogs = merged.clock;
    }
    if (remote.review && typeof remote.review === 'object') {
      const incoming = remote.review.cards && typeof remote.review.cards === 'object'
        ? remote.review.cards : remote.review;
      const merged = mergeGroup(readReview(), incoming, clock.review, remote.clock?.review);
      writeReview(merged.data);
      clock.review = merged.clock;
    }
  }

  function touch(group, key) {
    try {
      const clock = readJSON('bjj-sync-clock', {});
      clock[group] = clock[group] && typeof clock[group] === 'object' ? clock[group] : {};
      clock[group][key] = Date.now();
      writeJSON('bjj-sync-clock', clock);
    } catch (error) { /* 저장 실패해도 기록 자체는 유지 */ }
    try {
      if (typeof scheduleGistPush === 'function') scheduleGistPush();
    } catch (error) { /* app.js가 아직 준비되지 않은 경우 */ }
  }

  /* ---------- game plan ---------- */
  function nodeById(id) {
    return (store.gameplan?.nodes || []).find((n) => n.id === id) || null;
  }

  function nodeCard(node, open) {
    if (!node) return '';
    const status = statusOf(node.month);
    const href = monthHref(node.month, node.week);
    const branches = Array.isArray(node.branches) ? node.branches : [];
    return '<article class="gp-card status-' + status + '" data-node="' + esc(node.id) + '">' +
      '<div class="gp-card-top"><h3>' + esc(node.title) + '</h3><span class="gp-status">' + statusLabel(status) + '</span></div>' +
      '<p class="gp-cue">' + esc(node.cue) + '</p>' +
      '<p class="gp-month">' + esc(monthLabel(node.month)) + (node.week ? ' · ' + Number(node.week) + '주차' : '') +
      (href ? ' · <a href="' + esc(href) + '">해당 수업 보기</a>' : ' · 아직 사이트에 없는 달입니다') + '</p>' +
      (open && branches.length ? '<div class="gp-branches">' + branches.map((b) =>
        '<button type="button" class="gp-branch" data-gp-to="' + esc(b.to) + '" data-gp-from="' + esc(node.id) + '">' +
        '<span>' + esc(b.when) + '</span><b>→ ' + esc(nodeById(b.to)?.title || b.to) + '</b></button>'
      ).join('') + '</div>' : '') +
      '</article>';
  }

  function renderGameplan() {
    const mount = $('#gpMount');
    if (!mount || !store.gameplan) return;
    const current = nodeById(store.nodeId || store.gameplan.start);
    const crumbs = store.path.map((id, i) => {
      const n = nodeById(id);
      return '<button type="button" class="gp-crumb" data-gp-back="' + i + '">' + esc(n?.title || id) + '</button>';
    }).join('<span aria-hidden="true">›</span>');
    const top = (store.gameplan.top_choices || []).map((b) => {
      const n = nodeById(b.to);
      return '<button type="button" class="gp-branch" data-gp-to="' + esc(b.to) + '" data-gp-top="1">' +
        '<span>' + esc(b.when) + '</span><b>→ ' + esc(n?.title || b.to) + '</b></button>';
    }).join('');
    const tops = (store.gameplan.nodes || []).filter((n) => n.group === 'top').map((n) => nodeCard(n, false)).join('');
    const subs = (store.gameplan.nodes || []).filter((n) => n.group === 'submission').map((n) => nodeCard(n, false)).join('');
    mount.innerHTML =
      '<p class="ex-note">' + esc(store.gameplan.intro) + '</p>' +
      '<div class="gp-path">' + (crumbs || '<span>시작</span>') +
      (store.path.length ? '<button type="button" class="btn" data-gp-reset>처음으로</button>' : '') + '</div>' +
      nodeCard(current, true) +
      '<details class="ex-details"><summary>위에서 패스하기 · 니 슬라이스, 레그 드래그, 스매쉬</summary><div class="ex-details-body">' +
      '<p class="ex-note">' + esc(store.gameplan.top_intro || '') + '</p>' +
      '<div class="gp-branches">' + top + '</div>' + tops + '</div></details>' +
      '<details class="ex-details"><summary>서브미션</summary><div class="ex-details-body">' + subs + '</div></details>';
  }

  /* ---------- class log ---------- */
  function chipCatalog() {
    const chips = [];
    const monthId = ymNow();
    const month = store.months.get(monthId) || null;
    const weeks = (month?.weeks || []).filter((w) => w.status !== 'planned');
    weeks.forEach((week) => {
      (week.action_guide?.steps || []).forEach((step, i) => {
        const title = clean(step.title || ('단계 ' + (i + 1)));
        chips.push({
          id: 'step:' + monthId + ':' + week.week_number + ':' + i,
          label: week.week_number + '주차 · ' + clip(title.replace(/^\d+단계\s*[·.]\s*/, ''), 42),
          kind: 'step'
        });
      });
    });
    (store.gameplan?.nodes || []).forEach((node) => {
      if (statusOf(node.month) === 'upcoming') return;
      chips.push({ id: 'node:' + node.id, label: node.title, kind: 'node' });
    });
    (store.gameplan?.caught || []).forEach((item) => {
      chips.push({ id: item.id, label: item.label, kind: 'caught' });
    });
    return chips;
  }

  function chipButtons(group, chips) {
    const button = (c) => '<button type="button" class="cl-chip" data-cl-chip="' + esc(c.id) + '" aria-pressed="false">' + esc(c.label) + '</button>';
    const steps = chips.filter((c) => c.kind === 'step');
    const rest = chips.filter((c) => c.kind !== 'step');
    const weeks = {};
    steps.forEach((c) => {
      const w = (c.id.split(':')[2] || '1');
      (weeks[w] ||= []).push(c);
    });
    const weekBlocks = Object.keys(weeks).sort().map((w, i) =>
      '<details class="cl-week"' + (i === 0 ? ' open' : '') + '><summary>' + w + '주차 단계</summary><div class="cl-chips">' + weeks[w].map(button).join('') + '</div></details>'
    ).join('');
    return '<div data-cl-group="' + group + '">' + weekBlocks +
      (rest.length ? '<div class="cl-chips">' + rest.map(button).join('') + '</div>' : '') + '</div>';
  }

  function selectedChips(group) {
    return $$('[data-cl-group="' + group + '"] .cl-chip[aria-pressed="true"]').map((b) => b.dataset.clChip);
  }

  function labelOf(id, chips) {
    const hit = chips.find((c) => c.id === id);
    if (hit) return hit.label;
    const node = nodeById(String(id).replace(/^node:/, ''));
    if (node) return node.title;
    const caught = (store.gameplan?.caught || []).find((c) => c.id === id);
    return caught ? caught.label : id;
  }

  function liveLogs() {
    return Object.values(readLogs()).filter((item) => item && !item.deleted && validDate(item.date));
  }

  function recentSummary() {
    const from = addDays(today(), -13);
    const logs = liveLogs().filter((item) => item.date >= from && item.date <= today());
    const count = (field) => {
      const map = new Map();
      logs.forEach((item) => {
        (Array.isArray(item[field]) ? item[field] : []).forEach((id) => {
          const label = item.labels?.[id] || labelOf(id, chipCatalog());
          const prev = map.get(id) || { id, label, count: 0 };
          prev.count += 1;
          map.set(id, prev);
        });
      });
      return Array.from(map.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ko'));
    };
    return { logs, stuck: count('stuck'), caught: count('caught'), worked: count('worked') };
  }

  function renderClassLog() {
    const mount = $('#clMount');
    if (!mount) return;
    const chips = chipCatalog();
    const stepChips = chips.filter((c) => c.kind !== 'caught');
    const caughtChips = chips.filter((c) => c.kind === 'caught' || c.kind === 'node');
    const summary = recentSummary();
    const list = (items) => items.length
      ? '<ol>' + items.slice(0, 3).map((x) => '<li>' + esc(x.label) + ' <b>' + x.count + '회</b></li>').join('') + '</ol>'
      : '<p class="ex-note">아직 기록이 없습니다.</p>';
    const recent = summary.logs.slice().sort((a, b) => (b.date + b.updated).localeCompare(a.date + a.updated)).slice(0, 6);
    mount.innerHTML =
      '<form id="clForm" class="cl-form">' +
      '<div class="cl-row">' +
      '<label>날짜<input type="date" id="clDate" required></label>' +
      '<fieldset><legend>복장</legend>' +
      '<label class="cl-radio"><input type="radio" name="clMode" value="gi" checked> 도복</label>' +
      '<label class="cl-radio"><input type="radio" name="clMode" value="nogi"> 노기</label>' +
      '</fieldset></div>' +
      '<p class="ex-note">월·수·금 수업 뒤에 적으면 좋습니다. 다른 날도 기록할 수 있습니다.</p>' +
      '<h3>된 것</h3>' + chipButtons('worked', stepChips) +
      '<h3>막힌 것</h3>' + chipButtons('stuck', stepChips) +
      '<h3>당한 것</h3>' + chipButtons('caught', caughtChips) +
      '<label class="cl-note">한 줄 메모 (선택)<input type="text" id="clNote" maxlength="140" placeholder="예: 언더훅을 잡기 전에 상대가 먼저 눌렀습니다"></label>' +
      '<div class="cl-row">' +
      '<label>롤링 횟수<input type="number" id="clRolls" min="0" max="20" inputmode="numeric" value="0"></label>' +
      '<fieldset><legend>에너지 1–5</legend><div class="cl-energy" id="clEnergy">' +
      [1, 2, 3, 4, 5].map((n) => '<button type="button" class="cl-chip" data-energy="' + n + '" aria-pressed="' + (n === 3 ? 'true' : 'false') + '">' + n + '</button>').join('') +
      '</div></fieldset></div>' +
      '<button class="btn primary" type="submit">기록 저장</button>' +
      '<p id="clStatus" class="ex-note" role="status"></p>' +
      '</form>' +
      '<div class="cl-summary"><h3>최근 수업 기록 · 최근 2주</h3>' +
      '<p class="ex-note">' + summary.logs.length + '회 기록</p>' +
      '<div class="cl-sum-grid"><div><b>자주 막힌 것</b>' + list(summary.stuck) + '</div>' +
      '<div><b>자주 당한 것</b>' + list(summary.caught) + '</div></div>' +
      (recent.length ? '<ul class="cl-recent">' + recent.map((item) =>
        '<li><span>' + esc(item.date) + ' · ' + (item.mode === 'nogi' ? '노기' : '도복') +
        ' · 롤 ' + (Number(item.rolls) || 0) + ' · 에너지 ' + (Number(item.energy) || '-') + '</span>' +
        (item.note ? '<small>' + esc(item.note) + '</small>' : '') +
        '<button type="button" class="btn" data-cl-del="' + esc(item.id) + '">삭제</button></li>'
      ).join('') + '</ul>' : '') +
      '</div>';
    const date = $('#clDate');
    if (date) {
      date.value = today();
      date.max = today();
    }
  }

  function saveClassLog(event) {
    event.preventDefault();
    const date = $('#clDate')?.value;
    const status = $('#clStatus');
    if (!validDate(date) || date > today()) {
      if (status) status.textContent = '오늘 또는 이전 날짜를 선택해 주세요.';
      return;
    }
    const chips = chipCatalog();
    const pack = (ids) => ids;
    const worked = pack(selectedChips('worked'));
    const stuck = pack(selectedChips('stuck'));
    const caught = pack(selectedChips('caught'));
    const labels = {};
    [...worked, ...stuck, ...caught].forEach((id) => { labels[id] = labelOf(id, chips); });
    const energyBtn = $('#clEnergy .cl-chip[aria-pressed="true"]');
    const id = 'cl-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
    const entry = {
      id,
      date,
      mode: $('input[name="clMode"]:checked')?.value === 'nogi' ? 'nogi' : 'gi',
      worked,
      stuck,
      caught,
      labels,
      note: clean($('#clNote')?.value || '').slice(0, 140),
      rolls: Math.max(0, Math.min(20, Number($('#clRolls')?.value) || 0)),
      energy: Math.max(1, Math.min(5, Number(energyBtn?.dataset.energy) || 3)),
      created: Date.now(),
      updated: Date.now()
    };
    const logs = readLogs();
    logs[id] = entry;
    writeLogs(logs);
    touch('classLogs', id);
    renderClassLog();
    injectWeakness();
    renderToday();
    const again = $('#clStatus');
    if (again) again.textContent = '수업 기록을 저장했습니다.';
  }

  function weaknessItems() {
    const summary = recentSummary();
    const items = [];
    summary.stuck.slice(0, 2).forEach((x) => items.push({ kind: '막힌 것', label: x.label, count: x.count }));
    summary.caught.slice(0, 2).forEach((x) => items.push({ kind: '당한 것', label: x.label, count: x.count }));
    return items;
  }

  function injectWeakness() {
    const items = weaknessItems();
    $$('.ex-log-weak, .ex-focus').forEach((el) => el.remove());
    if (!items.length) return;
    const rows = items.map((x) => '<li><b>' + esc(x.kind) + '</b> ' + esc(x.label) + ' · ' + x.count + '회</li>').join('');
    const block = $('.weak-block, .weak-note');
    const html = '<div class="ex-log-weak"><b>최근 2주 수업 기록에서 반복된 약점</b><ul>' + rows + '</ul></div>';
    if (block) block.insertAdjacentHTML('beforeend', html);
    else {
      const program = $('.program-card');
      if (program) program.insertAdjacentHTML('afterbegin', '<section class="weak-block ex-log-weak-host" aria-label="지난달 약점 보충"><div class="weak-head"><span class="eyebrow">지난달 약점 보충</span><b>최근 수업 기록에서 반복된 항목</b></div>' + html + '</section>');
    }
    const weekSection = $('#summarySection .program-card') || $('#briefingMount');
    const focus = '<aside class="ex-focus"><span class="eyebrow">이번 주 집중 보완</span><p>최근 2주 수업 기록에서 가장 자주 나온 항목입니다. 이번 주 드릴에서 이 지점을 먼저 확인하세요.</p><ul>' + rows + '</ul></aside>';
    if (weekSection) weekSection.insertAdjacentHTML('afterbegin', focus);
  }

  /* ---------- quiz ---------- */
  function sentences(text) {
    return clean(text);
  }

  function buildCards() {
    const now = ymNow();
    const cards = [];
    const ids = (store.index?.months || []).map((m) => m.id).filter((id) => id <= now).sort();
    ids.forEach((monthId) => {
      const month = store.months.get(monthId);
      if (!month) return;
      const tech = month.technique?.name_ko || monthId;
      (month.technique?.key_concepts || []).forEach((concept, i) => {
        const text = clean(concept);
        if (!text) return;
        const split = text.split(/[:：]/);
        const front = split.length > 1 ? split[0] : tech + ' 핵심 개념';
        const back = split.length > 1 ? split.slice(1).join(':').trim() : text;
        cards.push({
          id: 'concept:' + monthId + ':' + i,
          month: monthId,
          type: '핵심 개념',
          prompt: tech + ' · ' + front,
          answer: back,
          choices: null
        });
      });
      (month.weeks || []).forEach((week) => {
        if (week.status === 'planned') return;
        const ag = week.action_guide || {};
        const steps = Array.isArray(ag.steps) ? ag.steps : [];
        steps.forEach((step, i) => {
          if (i < steps.length - 1) {
            const next = steps[i + 1];
            const choices = steps.map((s) => clean(s.title)).filter(Boolean);
            cards.push({
              id: 'order:' + monthId + ':' + week.week_number + ':' + i,
              month: monthId,
              type: '단계 순서',
              prompt: tech + ' ' + week.week_number + '주차 · 「' + clean(step.title) + '」 다음에 오는 단계는?',
              answer: clean(next.title),
              choices
            });
          }
          const text = String(step.text || '');
          const react = text.match(/(.+?)\s*→\s*([^흔]+?)(?=흔한 실수:|$)/);
          if (react) {
            cards.push({
              id: 'react:' + monthId + ':' + week.week_number + ':' + i,
              month: monthId,
              type: '상대 반응 → 내 대응',
              prompt: clip(react[1], 160),
              answer: clean(react[2]),
              choices: null
            });
          }
          const miss = text.match(/흔한 실수:\s*(.+?)\s*고치기:\s*(.+)$/);
          if (miss) {
            cards.push({
              id: 'mistake:' + monthId + ':' + week.week_number + ':' + i,
              month: monthId,
              type: '흔한 실수 → 고치기',
              prompt: '흔한 실수: ' + clip(miss[1], 140),
              answer: clean(miss[2]),
              choices: null
            });
          }
        });
        (ag.reactions || []).forEach((r, i) => {
          if (!r?.if || !r?.then) return;
          cards.push({
            id: 'reaction:' + monthId + ':' + week.week_number + ':' + i,
            month: monthId,
            type: '상대 반응 → 내 대응',
            prompt: clean(r.if),
            answer: clean(r.then),
            choices: null
          });
        });
        const mistakes = week.ai_summary?.common_mistakes || [];
        mistakes.forEach((m, i) => {
          const text = clean(typeof m === 'string' ? m : (m.text || m.mistake || ''));
          if (!text) return;
          const fix = clean(typeof m === 'object' ? (m.fix || m.correction || '') : '');
          const principle = clean((week.ai_summary?.core_principles || [])[i] || '');
          cards.push({
            id: 'common:' + monthId + ':' + week.week_number + ':' + i,
            month: monthId,
            type: '흔한 실수 → 고치기',
            prompt: '흔한 실수: ' + text,
            answer: fix || principle || '이 실수를 피하는 기준을 해당 주차 단계에서 다시 확인하세요.',
            choices: null
          });
        });
      });
    });
    return cards;
  }

  function cardState(id) {
    const saved = readReview()[id];
    return saved && typeof saved === 'object' ? saved : { box: 0, due: '1970-01-01', seen: 0, correct: 0, wrong: 0 };
  }

  function dueCards(all) {
    const now = today();
    const due = all.filter((c) => (cardState(c.id).due || '1970-01-01') <= now);
    const later = all.filter((c) => (cardState(c.id).due || '1970-01-01') > now);
    const rank = (c) => {
      const st = cardState(c.id);
      return (Number(st.box) || 0) * 1000 + (Number(st.wrong) || 0) * -1;
    };
    due.sort((a, b) => rank(a) - rank(b));
    later.sort((a, b) => String(cardState(a.id).due).localeCompare(String(cardState(b.id).due)));
    return due.concat(later).slice(0, 5);
  }

  function shuffle(list, seed) {
    const arr = list.slice();
    let s = seed;
    for (let i = arr.length - 1; i > 0; i--) {
      s = (s * 1664525 + 1013904223) % 4294967296;
      const j = s % (i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function choicesFor(card) {
    if (!card.choices || card.choices.length < 2) return null;
    const unique = Array.from(new Set(card.choices));
    if (!unique.includes(card.answer)) unique.push(card.answer);
    const others = unique.filter((x) => x !== card.answer);
    const picked = shuffle(others, card.id.length + card.answer.length).slice(0, 3);
    return shuffle([card.answer, ...picked], card.prompt.length + 7);
  }

  function renderQuiz(target) {
    const mount = typeof target === 'string' ? $(target) : target;
    if (!mount) return;
    const all = buildCards();
    if (!store.quiz.length || store.quiz.some((c) => c.month > ymNow())) {
      store.quiz = dueCards(all);
      store.quizIndex = 0;
      store.quizRevealed = false;
      store.quizChoice = null;
    }
    if (!all.length) {
      mount.innerHTML = '<p class="ex-note">복습할 지난 기술이 아직 없습니다.</p>';
      return;
    }
    if (store.quizIndex >= store.quiz.length) {
      mount.innerHTML = '<p>오늘의 복습 ' + store.quiz.length + '문제를 마쳤습니다. 틀린 문제는 더 빨리 다시 나옵니다.</p>' +
        '<button type="button" class="btn" data-quiz-restart>다시 5문제</button>';
      return;
    }
    const card = store.quiz[store.quizIndex];
    const choices = choicesFor(card);
    let body = '';
    if (choices && !store.quizRevealed) {
      body = '<div class="qz-choices">' + choices.map((c) =>
        '<button type="button" class="qz-choice" data-quiz-choice="' + esc(c) + '">' + esc(c) + '</button>'
      ).join('') + '</div>';
    } else if (!store.quizRevealed) {
      body = '<button type="button" class="btn primary" data-quiz-reveal>답 보기</button>';
    } else {
      const ok = store.quizChoice == null ? null : store.quizChoice === card.answer;
      body = '<p class="qz-answer"><b>답</b> ' + esc(card.answer) + '</p>' +
        (ok === true ? '<p class="qz-ok">맞았습니다.</p>' : ok === false ? '<p class="qz-bad">다시 볼 문제입니다.</p>' : '') +
        '<div class="qz-grade">' +
        '<button type="button" class="btn" data-quiz-grade="wrong">틀림 · 곧 다시</button>' +
        '<button type="button" class="btn primary" data-quiz-grade="right">맞음</button>' +
        '</div>';
    }
    mount.innerHTML =
      '<div class="qz-meta"><span>' + esc(card.type) + '</span><span>' + esc(monthLabel(card.month)) + '</span><span>' + (store.quizIndex + 1) + ' / ' + store.quiz.length + '</span></div>' +
      '<p class="qz-prompt">' + esc(card.prompt) + '</p>' + body;
  }

  function gradeCard(card, right) {
    const cards = readReview();
    const prev = cardState(card.id);
    const box = right ? Math.min(4, (Number(prev.box) || 0) + 1) : 0;
    const due = addDays(today(), right ? INTERVALS[box] : 0);
    cards[card.id] = {
      box,
      due: right ? due : today(),
      seen: (Number(prev.seen) || 0) + 1,
      correct: (Number(prev.correct) || 0) + (right ? 1 : 0),
      wrong: (Number(prev.wrong) || 0) + (right ? 0 : 1),
      updated: Date.now()
    };
    if (!right) cards[card.id].due = today();
    writeReview(cards);
    touch('review', card.id);
  }

  function refreshQuizzes() {
    renderQuiz('#reviewMount');
    renderQuiz('#todayQuiz');
  }

  /* ---------- today ---------- */
  function currentWeekOf(month) {
    if (!month?.weeks?.length) return null;
    const day = Number(today().slice(8, 10));
    if (month.month_id === ymNow()) {
      for (const week of month.weeks) {
        const m = String(week.date_range || '').match(/(\d{1,2})\.(\d{1,2})\s*[–\-~]\s*(?:(\d{1,2})\.)?(\d{1,2})/);
        if (m && day >= Number(m[2]) && day <= Number(m[4])) return week;
      }
    }
    const published = month.weeks.filter((w) => w.status !== 'planned');
    return published[published.length - 1] || month.weeks[0];
  }

  function sidePlan(day, week) {
    const cond = week?.conditioning_program || {};
    const strength = (cond.strength || []).map((x) => clean(x.name)).filter(Boolean).slice(0, 3);
    const warmup = (cond.warmup || []).map((x) => clean(x.name)).filter(Boolean).slice(0, 2);
    if (day === 2) {
      return {
        title: '화요일 · 하체·고관절·무릎 근력',
        time: '약 30~40분',
        items: strength.length ? strength : ['스플릿 스쿼트', '내전근 스퀴즈 글루트 브리지', '한 발 루마니안 데드리프트']
      };
    }
    if (day === 4) {
      return {
        title: '목요일 · 등·그립·목·후면 사슬',
        time: '약 30~40분',
        items: ['도복·수건 그립 로우', '수건 홀드', '목 등척성 운동', '사이드 플랭크']
      };
    }
    if (day === 6) {
      return {
        title: '토요일 · 솔로 드릴과 모빌리티',
        time: '약 20~30분',
        items: ['하프가드에서 일어나 Z가드처럼 무릎 세우기', '이번 주 동작 순서를 말로 복습', '고관절·허벅지 안쪽 스트레칭'].concat(warmup.slice(0, 1))
      };
    }
    return {
      title: '일요일 · 휴식',
      time: '회복',
      items: ['근력운동은 쉬어도 됩니다.', '원하면 가볍게 산책하세요.', '다음 수업에서 확인할 목표 하나를 정하세요.']
    };
  }

  function renderToday() {
    const mount = $('#todayMount');
    if (!mount) return;
    if (window.BJJCoachHome && typeof window.BJJCoachHome.renderToday === 'function') {
      try { window.BJJCoachHome.renderToday(mount); return; } catch (error) { console.error('코치 홈을 표시하지 못했습니다.', error); }
    }
    const day = weekday();
    const classDay = day === 1 || day === 3 || day === 5;
    const month = store.months.get(ymNow()) || store.months.get(store.index?.default_month) || null;
    const week = currentWeekOf(month);
    const tech = month?.technique?.name_ko || '이번 달 기술';
    const steps = (week?.action_guide?.steps || []).slice(0, 4);
    const drill = week?.practice_program?.drills?.[0];
    const mission = week?.practice_program?.sparring_mission || week?.mat_briefing?.sparring_cue || '';
    const plan = sidePlan(day, week);
    const head = '<p class="ex-note">' + esc(today()) + ' (' + DAYS[day] + ') · ' + esc(monthLabel(month?.month_id || ymNow())) + ' · ' + esc(tech) + (week ? ' · ' + esc(week.label || '') : '') + '</p>';
    if (classDay) {
      mount.innerHTML = head +
        '<h3>오늘 수업에서 볼 것</h3>' +
        (steps.length ? '<ol>' + steps.map((s) => '<li><b>' + esc(s.title) + '</b><p>' + esc(clip(s.text, 180)) + '</p></li>').join('') + '</ol>' : '<p>이번 주 단계가 아직 없습니다.</p>') +
        (drill ? '<div class="td-goal"><b>오늘 드릴</b><p>' + esc(drill.title) + '</p><p>' + esc(clip(drill.detail, 220)) + '</p></div>' : '') +
        (mission ? '<div class="td-goal"><b>스파링 과제</b><p>' + esc(mission) + '</p></div>' : '') +
        '<button type="button" class="btn primary" data-go-log>수업 후 기록</button>';
    } else {
      mount.innerHTML = head +
        '<h3>' + esc(plan.title) + '</h3><p class="ex-note">' + esc(plan.time) + '</p>' +
        '<ul>' + plan.items.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' +
        '<h3>오늘의 복습</h3><div id="todayQuiz"></div>';
      renderQuiz('#todayQuiz');
    }
  }

  function showToday(scroll) {
    const panel = $('#today') || $('#todaySection');
    if (!panel) return;
    panel.hidden = false;
    renderToday();
    if (scroll) panel.scrollIntoView({ block: 'start' });
  }

  /* ---------- install ---------- */
  function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }
  function isIOS() {
    return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  function renderInstall() {
    const box = $('#installHint');
    if (!box) return;
    if (isStandalone() || readJSON(HINT_KEY, false) === true) {
      box.hidden = true;
      return;
    }
    const ios = isIOS();
    box.hidden = false;
    box.innerHTML = '<div><b>홈 화면에 추가</b><p>' +
      (ios
        ? '아이폰 Safari에서는 아래 공유 버튼을 누른 뒤 「홈 화면에 추가」를 선택하세요.'
        : '안드로이드 Chrome에서는 메뉴(⋮)를 누른 뒤 「홈 화면에 추가」 또는 「앱 설치」를 선택하세요.') +
      '</p></div>' +
      '<div class="install-actions">' +
      (!ios && store.deferredPrompt ? '<button type="button" class="btn primary" data-install>설치</button>' : '') +
      '<button type="button" class="btn" data-install-close>닫기</button></div>';
  }

  /* ---------- mount ---------- */
  function ensureNav() {
    const nav = $('.td-nav');
    if (!nav || nav.dataset.extras === '1') return;
    nav.dataset.extras = '1';
    const links = [
      ['#today', '오늘'],
      ['#gameplanSection', '게임플랜'],
      ['#classLogSection', '수업·스파링 기록'],
      ['#reviewSection', '복습 퀴즈']
    ];
    if (nav) {
      links.forEach(([href, label]) => {
        const a = document.createElement('a');
        a.href = href;
        a.textContent = label;
        nav.appendChild(a);
      });
      nav.classList.add('ex-nav');
    }

  }

  function mountUI() {
    if ($('#gameplanSection')) { ensureNav(); return; }
    ensureNav();
    const main = $('#main');
    const wrap = document.createElement('div');
    wrap.id = 'extrasMount';
    wrap.innerHTML =
      '<section class="section ex-section" id="today" aria-labelledby="todayHeading">' +
      '<div class="section-head"><h2 id="todayHeading">오늘</h2><p>수업일 목표와 쉬는 날 운동</p></div>' +
      '<div class="ex-card" id="todayMount"></div></section>' +
      '<section class="section ex-section" id="reviewSection" aria-labelledby="reviewHeading">' +
      '<div class="section-head"><h2 id="reviewHeading">오늘의 복습 5문제</h2><p>지난 기술 · 틀린 문제는 더 빨리</p></div>' +
      '<div class="ex-card" id="reviewMount"></div></section>' +
      '<section class="section ex-section" id="gameplanSection" aria-labelledby="gameplanHeading">' +
      '<div class="section-head"><h2 id="gameplanHeading">하프가드 게임플랜 지도</h2><p>상대 반응에 따른 다음 선택</p></div>' +
      '<div id="gpMount"></div></section>' +
      '<section class="section ex-section" id="classLogSection" aria-labelledby="classLogHeading">' +
      '<div class="section-head"><h2 id="classLogHeading">수업 후 30초 기록</h2><p>된 것 · 막힌 것 · 당한 것</p></div>' +
      '<div class="ex-card" id="clMount"></div></section>' +
      '<aside class="install-hint" id="installHint" hidden></aside>';

    const overview = $('#overviewSection');
    if (overview) overview.before(wrap);
    else main?.prepend(wrap);

    document.addEventListener('click', (event) => {
      const navLink = event.target.closest('.td-nav a[href="#today"], .td-nav a[href="#gameplanSection"], .td-nav a[href="#classLogSection"], .td-nav a[href="#reviewSection"]');
      if (navLink) {
        event.preventDefault();
        const id = navLink.getAttribute('href').slice(1);
        if (id === 'today') {
          history.replaceState(null, '', '#today');
          showToday(true);
        } else {
          document.getElementById(id)?.scrollIntoView({ block: 'start' });
          history.replaceState(null, '', '#' + id);
        }
        return;
      }
      const branch = event.target.closest('[data-gp-to]');
      if (branch) {
        const to = branch.dataset.gpTo;
        if (branch.dataset.gpTop) store.path = [to];
        else {
          if (!store.path.length) store.path = [store.gameplan.start];
          store.path.push(to);
        }
        store.nodeId = to;
        renderGameplan();
        return;
      }
      const back = event.target.closest('[data-gp-back]');
      if (back) {
        const i = Number(back.dataset.gpBack);
        store.path = store.path.slice(0, i + 1);
        store.nodeId = store.path[store.path.length - 1] || store.gameplan.start;
        renderGameplan();
        return;
      }
      if (event.target.closest('[data-gp-reset]')) {
        store.path = [];
        store.nodeId = store.gameplan.start;
        renderGameplan();
        return;
      }
      const chip = event.target.closest('.cl-chip[data-cl-chip]');
      if (chip) {
        chip.setAttribute('aria-pressed', chip.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
        return;
      }
      const energy = event.target.closest('[data-energy]');
      if (energy) {
        $$('#clEnergy [data-energy]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
        energy.setAttribute('aria-pressed', 'true');
        return;
      }
      const del = event.target.closest('[data-cl-del]');
      if (del) {
        const id = del.dataset.clDel;
        const logs = readLogs();
        if (logs[id]) {
          logs[id] = { ...logs[id], deleted: true, updated: Date.now() };
          writeLogs(logs);
          touch('classLogs', id);
          renderClassLog();
          injectWeakness();
        }
        return;
      }
      if (event.target.closest('[data-go-log]')) {
        $('#classLogSection')?.scrollIntoView({ block: 'start' });
        return;
      }
      const choice = event.target.closest('[data-quiz-choice]');
      if (choice) {
        store.quizChoice = choice.dataset.quizChoice;
        store.quizRevealed = true;
        refreshQuizzes();
        return;
      }
      if (event.target.closest('[data-quiz-reveal]')) {
        store.quizRevealed = true;
        store.quizChoice = null;
        refreshQuizzes();
        return;
      }
      const grade = event.target.closest('[data-quiz-grade]');
      if (grade) {
        const card = store.quiz[store.quizIndex];
        if (card) gradeCard(card, grade.dataset.quizGrade === 'right');
        store.quizIndex += 1;
        store.quizRevealed = false;
        store.quizChoice = null;
        refreshQuizzes();
        return;
      }
      if (event.target.closest('[data-quiz-restart]')) {
        store.quiz = [];
        store.quizIndex = 0;
        refreshQuizzes();
        return;
      }
      if (event.target.closest('[data-install]')) {
        const prompt = store.deferredPrompt;
        if (prompt) prompt.prompt();
        return;
      }
      if (event.target.closest('[data-install-close]')) {
        writeJSON(HINT_KEY, true);
        renderInstall();
      }
    });

    document.addEventListener('submit', (event) => {
      if (event.target && event.target.id === 'clForm') saveClassLog(event);
    });

    window.addEventListener('hashchange', () => {
      if (location.hash === '#today') showToday(false);
    });
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      store.deferredPrompt = event;
      renderInstall();
    });
  }

  async function boot() {
    mountUI();
    try {
      const [gameplan, index, roadmap] = await Promise.all([
        fetchJSON('data/gameplan.json'),
        fetchJSON('data/months/index.json'),
        fetchJSON('data/roadmaps/2027.json').catch(() => null)
      ]);
      store.gameplan = gameplan;
      store.index = index;
      store.roadmap = roadmap;
      const ids = (index.months || []).map((m) => m.id);
      await Promise.all(ids.map((id) => loadMonth(id)));
      store.nodeId = gameplan.start;
      renderGameplan();
      renderClassLog();
      refreshQuizzes();
      renderInstall();
      if (location.hash === '#today') showToday(false);
      injectWeakness();
    } catch (error) {
      console.error('추가 학습 기능을 불러오지 못했습니다.', error);
    }
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  window.BJJExtras = {
    exportSync,
    mergeExtras,
    refresh() {
      ensureNav();
      renderGameplan();
      renderClassLog();
      injectWeakness();
      renderToday();
      refreshQuizzes();
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

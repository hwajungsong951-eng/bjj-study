'use strict';

const TZ = 'Asia/Seoul';
const STORAGE = {
  theme: 'bjj-theme',
  drills: 'bjj-drills',
  diagnostic: 'bjj-diagnostic',
  sparring: 'bjj-sparring',
  ytMode: 'bjj-yt-mode',
  sparringLogs: 'bjj-sparring-logs',
  selftest: 'bjj-selftest',
  syncClock: 'bjj-sync-clock',
  gist: 'bjj-sync-gist',
  briefing: 'bjj-briefing-open',
  membershipNotes: 'bjj-membership-notes'
};

const state = {
  config: null,
  monthIndex: null,
  month: null,
  monthId: null,
  weekNumber: 1,
  type: 'all',
  query: '',
  tag: null,
  openSources: new Set(),
  diagnosticDraft: null,
  nextConfig: null,
  mode: 'all'
};

const els = {};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const escapeHTML = (value = '') => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[character]));

function cacheElements() {
  els.updated = $('#updated');
  els.countPill = $('#countPill');
  els.levelPill = $('#levelPill');
  els.themeBtn = $('#themeBtn');
  els.diagnosticNotice = $('#diagnosticNotice');
  els.noticeText = $('#noticeText');
  els.noticeBtn = $('#noticeBtn');
  els.monthFilters = $('#monthFilters');
  els.typeTabs = $('#typeTabs');
  els.search = $('#search');
  els.tagFilters = $('#tagFilters');
  els.main = $('#main');
  els.appError = $('#appError');
  els.appErrorText = $('#appErrorText');
  els.overviewDate = $('#overviewDate');
  els.statGrid = $('#statGrid');
  els.weekCount = $('#weekCount');
  els.weekTabs = $('#weekTabs');
  els.summarySection = $('#summarySection');
  els.summaryMount = $('#summaryMount');
  els.videoSection = $('#videoSection');
  els.videoCount = $('#videoCount');
  els.videoGrid = $('#videoGrid');
  els.ytMode = $('#ytMode');
  els.sourceSection = $('#sourceSection');
  els.sourceCount = $('#sourceCount');
  els.sourceList = $('#sourceList');
  els.plannedSection = $('#plannedSection');
  els.filterEmpty = $('#filterEmpty');
  els.resetFilters = $('#resetFilters');
  els.diagnosticPanel = $('#diagnosticPanel');
  els.diagNext = $('#diagNext');
  els.diagDday = $('#diagDday');
  els.diagToggle = $('#diagToggle');
  els.diagFormWrap = $('#diagFormWrap');
  els.diagForm = $('#diagnosticForm');
  els.diagBelt = $('#diagBelt');
  els.diagStripes = $('#diagStripes');
  els.diagResult = $('#diagResult');
  els.diagSavedAt = $('#diagSavedAt');
  els.diagJson = $('#diagJson');
  els.downloadConfig = $('#downloadConfig');
  els.copyConfig = $('#copyConfig');
  els.copyCommand = $('#copyCommand');
  els.toast = $('#toast');
  els.modeFilters = $('#modeFilters');
  els.briefingSection = $('#briefingSection');
  els.briefingMount = $('#briefingMount');
  els.sparringLogMount = $('#sparringLogMount');
  els.selfTestSection = $('#selfTestSection');
  els.selfTestMount = $('#selfTestMount');
  els.fillBlockedFromLogs = $('#fillBlockedFromLogs');
  els.syncBtn = $('#syncBtn');
  els.syncModal = $('#syncModal');
  els.syncClose = $('#syncClose');
  els.gistToken = $('#gistToken');
  els.gistId = $('#gistId');
  els.gistConnect = $('#gistConnect');
  els.gistSyncNow = $('#gistSyncNow');
  els.gistDisconnect = $('#gistDisconnect');
  els.gistStatus = $('#gistStatus');
  els.copySyncLink = $('#copySyncLink');
  els.exportState = $('#exportState');
  els.importState = $('#importState');
}

function init() {
  cacheElements();
  bindTheme();
  bindEvents();

  Promise.all([
    fetchJSON('data/config.json'),
    fetchJSON('data/months/index.json')
  ]).then(([config, monthIndex]) => {
    state.config = config;
    state.monthIndex = monthIndex;

    applyStoredDiagnostic();
    importSyncFromHash();
    renderHeader();
    renderMonthChips();
    renderDiagnostic();
    renderDiagnosticMeta();

    const params = new URLSearchParams(window.location.search);
    const requested = params.get('month');
    const known = monthIndex.months.some((month) => month.id === requested);
    const seoulYm = getSeoulDateParts().ym;
    const hasCurrentMonth = monthIndex.months.some((month) => month.id === seoulYm);
    const initialMonth = known ? requested : (hasCurrentMonth ? seoulYm : monthIndex.default_month);
    return loadMonth(initialMonth, false);
  }).then(() => {
    renderSparringLogs();
    bindSync();
    paintYouTubeMode();
    pullGistOnLoad();
  }).catch(showError);
}

async function fetchJSON(path) {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) {
    throw new Error(`${path} 파일을 불러오지 못했습니다. (HTTP ${response.status})`);
  }
  return response.json();
}

function bindTheme() {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const apply = (theme, persist) => {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0d1117' : '#0a4d9c');
    const isDark = theme === 'dark';
    els.themeBtn.setAttribute('aria-label', isDark ? '라이트 모드로 전환' : '다크 모드로 전환');
    els.themeBtn.setAttribute('title', isDark ? '라이트 모드로 전환' : '다크 모드로 전환');
    if (persist) {
      try { localStorage.setItem(STORAGE.theme, theme); } catch (error) { /* storage unavailable */ }
    }
  };

  apply(document.documentElement.getAttribute('data-theme') || 'light', false);

  els.themeBtn.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    apply(next, true);
  });

  const onSchemeChange = (event) => {
    let saved = null;
    try { saved = localStorage.getItem(STORAGE.theme); } catch (error) { /* ignore */ }
    if (!saved) apply(event.matches ? 'dark' : 'light', false);
  };

  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', onSchemeChange);
  } else if (typeof media.addListener === 'function') {
    media.addListener(onSchemeChange);
  }
}

function bindEvents() {
  els.modeFilters.addEventListener('click', (event) => {
    const button = event.target.closest('[data-mode]');
    if (!button) return;
    state.mode = button.dataset.mode || 'all';
    $$('[data-mode]', els.modeFilters).forEach((chip) => {
      const active = chip.dataset.mode === state.mode;
      chip.classList.toggle('active', active);
      chip.setAttribute('aria-pressed', String(active));
    });
    renderContent();
  });

  els.briefingMount.addEventListener('click', (event) => {
    const shortBtn = event.target.closest('[data-short-play]');
    if (shortBtn) {
      playShortVideo(shortBtn);
      return;
    }
    const toggle = event.target.closest('[data-briefing-toggle]');
    if (!toggle) return;
    const body = $('#briefingBody');
    if (!body) return;
    const open = body.hidden;
    body.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    try { localStorage.setItem(STORAGE.briefing, open ? '1' : '0'); } catch (error) { /* ignore */ }
  });

  els.monthFilters.addEventListener('click', (event) => {
    const button = event.target.closest('[data-month]');
    if (!button) return;
    if (button.dataset.month === state.monthId) return;
    loadMonth(button.dataset.month, true);
  });

  els.typeTabs.addEventListener('click', (event) => {
    const button = event.target.closest('[data-type]');
    if (!button) return;
    setActiveType(button.dataset.type);
    renderContent();
  });

  els.search.addEventListener('input', () => {
    state.query = els.search.value.trim();
    renderContent();
  });

  els.search.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      els.search.value = '';
      state.query = '';
      renderContent();
    }
  });

  els.tagFilters.addEventListener('click', (event) => {
    const button = event.target.closest('[data-tag]');
    if (!button) return;
    const tag = button.dataset.tag || null;
    state.tag = state.tag === tag ? null : tag;
    renderContent();
  });

  els.weekTabs.addEventListener('click', (event) => {
    const button = event.target.closest('[data-week]');
    if (!button) return;
    selectWeek(Number(button.dataset.week));
  });

  els.ytMode?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-yt-mode]');
    if (!button) return;
    setYouTubeMode(button.dataset.ytMode);
  });

  els.videoGrid.addEventListener('click', (event) => {
    if (event.target.closest('a')) return;
    const card = event.target.closest('.video-card');
    if (!card) return;
    const startButton = event.target.closest('[data-start]');
    if (startButton) {
      if (youtubeAppMode()) {
        openYouTube(card.dataset.videoId, Number(startButton.dataset.start || 0));
        return;
      }
      playVideo(card, Number(startButton.dataset.start || 0), { seek: true });
      return;
    }
    if (event.target.closest('[data-play]')) {
      if (youtubeAppMode()) {
        openYouTube(card.dataset.videoId, 0);
        return;
      }
      playVideo(card);
    }
  });

  els.sourceList.addEventListener('click', (event) => {
    const toggle = event.target.closest('[data-expand-toggle]');
    if (!toggle) return;
    const card = toggle.closest('[data-expand]');
    if (!card) return;
    const open = !card.classList.contains('open');
    card.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
    if (open) state.openSources.add(card.dataset.sourceId);
    else state.openSources.delete(card.dataset.sourceId);
  });

  els.summaryMount.addEventListener('click', (event) => {
    const guide = event.target.closest('.action-guide');
    if (guide) {
      const modeButton = event.target.closest('[data-yt-mode]');
      if (modeButton) {
        setYouTubeMode(modeButton.dataset.ytMode);
        document.getElementById('guideMainVideo')?.scrollIntoView({ block: 'start' });
        return;
      }
      const card = guide.querySelector('.guide-main-video .video-card');
      const stepTime = event.target.closest('[data-step-start]');
      if (stepTime && card) {
        if (youtubeAppMode()) openYouTube(card.dataset.videoId, Number(stepTime.dataset.stepStart || 0));
        else {
          playVideo(card, Number(stepTime.dataset.stepStart || 0), { seek: true });
          card.querySelector('.video-frame')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
        }
        return;
      }
      if (card && event.target.closest('.guide-main-video')) {
        if (event.target.closest('a')) return;
        const startButton = event.target.closest('[data-start]');
        if (startButton) {
          if (youtubeAppMode()) openYouTube(card.dataset.videoId, Number(startButton.dataset.start || 0));
          else playVideo(card, Number(startButton.dataset.start || 0), { seek: true });
          return;
        }
        if (event.target.closest('[data-play]')) {
          if (youtubeAppMode()) openYouTube(card.dataset.videoId, 0);
          else playVideo(card);
        }
        return;
      }
    }
    const principleMainTime = event.target.closest('[data-principle-main-start]');
    if (principleMainTime) {
      const seconds = Number(principleMainTime.dataset.principleMainStart || 0);
      const card = document.querySelector('#guideMainVideo .video-card');
      if (youtubeAppMode() || !card) {
        const weeks = state.month?.weeks || [];
        const main = weekMainVideo(weeks.find((w) => Number(w.week_number) === Number(state.weekNumber)) || weeks[0] || {});
        if (main?.video_id) openYouTube(main.video_id, seconds);
      } else {
        playVideo(card, seconds, { seek: true });
        card.querySelector('.video-frame')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
      }
      return;
    }
    const button = event.target.closest('[data-principle-play]');
    if (button) {
      if (youtubeAppMode()) openYouTube(button.dataset.videoId, Number(button.dataset.start || 0));
      else playPrincipleVideo(button);
      return;
    }
    const counter = event.target.closest('[data-sparring-step]');
    if (counter) {
      updateSparringCount(counter.dataset.sparringStep);
      return;
    }
    if (event.target.closest('[data-sparring-reset]')) updateSparringCount('reset');
  });

  els.summaryMount.addEventListener('input', (event) => {
    const note = event.target.closest('[data-sparring-note]');
    if (!note) return;
    saveSparringNote(note.value);
  });

  els.summaryMount.addEventListener('change', (event) => {
    const input = event.target.closest('input[data-drill]');
    if (!input) return;
    const week = getWeek();
    if (!week || !week.practice_program) return;
    const pp = week.practice_program;
    let drill = (Array.isArray(pp.drills) ? pp.drills : []).find((item) => String(item.id) === input.dataset.drill);
    if (!drill && Array.isArray(pp.isolated_drills)) {
      const idx = pp.isolated_drills.findIndex((item, i) => 'w' + week.week_number + '-drill-' + (i + 1) === input.dataset.drill);
      if (idx >= 0) drill = { id: input.dataset.drill };
    }
    if (!drill) return;
    const store = readDrills();
    const key = drillKey(week, drill);
    if (input.checked) store[key] = true;
    else delete store[key];
    writeDrills(store);
    touchClock('drills', key);
    updateDrillProgressUI();
    renderStatus();
  });

  els.plannedSection.addEventListener('click', (event) => {
    const button = event.target.closest('[data-go-week]');
    if (!button) return;
    selectWeek(Number(button.dataset.goWeek));
  });

  els.resetFilters.addEventListener('click', resetFilters);
  bindHelperEvents();

  els.diagToggle.addEventListener('click', () => toggleDiagnostic());
  els.noticeBtn.addEventListener('click', () => toggleDiagnostic(true));
  els.diagForm.addEventListener('submit', saveDiagnostic);
  els.downloadConfig.addEventListener('click', downloadConfig);
  els.copyConfig.addEventListener('click', () => {
    if (!state.nextConfig) {
      toast('먼저 진단을 저장해 주세요.');
      return;
    }
    copyText(JSON.stringify(state.nextConfig, null, 2));
  });
  els.copyCommand.addEventListener('click', () => copyText('node scripts/generate-quarter.mjs'));

  document.addEventListener('keydown', (event) => {
    const tag = document.activeElement?.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (event.key === '/' && !typing) {
      event.preventDefault();
      els.search.focus();
    }
  });
}

function getSeoulDateParts() {
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
  const [year, month, day] = formatted.split('-').map(Number);
  return {
    ym: `${year}-${String(month).padStart(2, '0')}`,
    year,
    month,
    day
  };
}

function detectCurrentWeekNumber(month) {
  if (!month || !Array.isArray(month.weeks) || !month.weeks.length) return null;
  const seoul = getSeoulDateParts();
  if (month.month_id !== seoul.ym) return null;

  for (const week of month.weeks) {
    const range = String(week.date_range || '');
    const m = range.match(/(\d{1,2})\.(\d{1,2})\s*[–\-~]\s*(?:(\d{1,2})\.)?(\d{1,2})/);
    if (m) {
      const startDay = Number(m[2]);
      const endDay = Number(m[4]);
      if (seoul.day >= startDay && seoul.day <= endDay) return week.week_number;
    }
  }
  const fallbackWeek = seoul.day <= 7 ? 1 : seoul.day <= 14 ? 2 : seoul.day <= 21 ? 3 : 4;
  const matched = month.weeks.find((w) => w.week_number === fallbackWeek);
  return matched ? matched.week_number : month.weeks[month.weeks.length - 1].week_number;
}

async function loadMonth(monthId, updateUrl) {
  const meta = state.monthIndex.months.find((month) => month.id === monthId) || state.monthIndex.months[0];
  if (!meta) throw new Error('등록된 월간 커리큘럼이 없습니다.');

  els.main.setAttribute('aria-busy', 'true');
  try {
    const month = await fetchJSON(meta.file);
    state.month = month;
    state.monthId = meta.id;
    const requestedWeek = Number(new URLSearchParams(window.location.search).get('week'));
    const requestedValid = month.weeks.some((week) => week.week_number === requestedWeek);
    const currentWeekNum = detectCurrentWeekNumber(month);
    const currentWeekObj = month.weeks.find((week) => week.week_number === currentWeekNum && week.status !== 'planned');
    const publishedWeeks = month.weeks.filter((week) => week.status !== 'planned');
    const fallbackWeek = publishedWeeks[publishedWeeks.length - 1] || month.weeks[0];
    state.weekNumber = requestedValid
      ? requestedWeek
      : (currentWeekObj ? currentWeekObj.week_number : (fallbackWeek ? fallbackWeek.week_number : 1));
    state.type = 'all';
    state.query = '';
    state.tag = null;
    state.openSources.clear();
    els.search.value = '';
    setActiveType('all');

    renderMonthChips();
    renderRoadmap();
    renderWeekTabs();
    renderStatus();
    renderContent();
    renderSelfTest();
    ensurePreviousMonthLoaded();

    document.title = `${meta.label} · ${state.config.site_title}`;
    if (updateUrl) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('month', meta.id);
        history.replaceState(null, '', url);
      } catch (error) { /* file:// or restricted history */ }
    }
  } catch (error) {
    showError(error);
  } finally {
    els.main.removeAttribute('aria-busy');
  }
}

function beltColor(name) {
  const key = String(name || '').toLowerCase();
  const found = (state.config?.belt_options || []).find((belt) => (
    belt.id === key || String(belt.label).toLowerCase() === key
  ));
  return found?.color || '#1d4ed8';
}

function beltBarHTML(belt, stripes) {
  const count = Math.max(0, Math.min(4, Number(stripes) || 0));
  const marks = [0, 1, 2, 3].map((index) => `<i class="${index < count ? 'on' : ''}"></i>`).join('');
  const rank = String(belt || '').toLowerCase() === 'black' ? ' belt-rank-red' : '';
  return `<span class="belt-bar" style="--belt:${escapeHTML(beltColor(belt))}" aria-hidden="true"><span class="belt-rank${rank}">${marks}</span></span>`;
}

function beltKoName(belt, stripes) {
  const key = String(belt || '').toLowerCase();
  const found = (state.config?.belt_options || []).find((item) => (
    item.id === key || String(item.label).toLowerCase() === key
  ));
  const ko = found?.ko || beltLabel(belt);
  const count = Number(stripes) || 0;
  return `${ko}벨트 ${count === 0 ? '무그랄' : `${count}그랄`}`;
}

function renderHeader() {
  const profile = state.config.profile;
  const stripes = Number(profile.current_stripes) || 0;
  const from = `${beltLabel(profile.current_belt)} ${stripes}`;
  const targetStripes = profile.target_stripes ?? (stripes + 1);
  const to = `${profile.target_belt || 'Blue'} ${targetStripes}`;
  els.levelPill.innerHTML = `${beltBarHTML(profile.current_belt, stripes)}<span class="level-from">${escapeHTML(from)}</span><span class="level-arrow" aria-hidden="true">→</span><span class="level-to">${escapeHTML(to)}</span>`;
  els.levelPill.title = `${beltKoName(profile.current_belt, stripes)} · 다음 목표 ${profile.target_belt || 'Blue'} ${targetStripes}그랄`;
  els.updated.textContent = `최종 업데이트 ${formatKST(state.config.updated_at)}`;
}

function renderMonthChips() {
  if (!state.monthIndex) return;
  els.monthFilters.innerHTML = state.monthIndex.months.map((month) => {
    const active = month.id === state.monthId;
    return `<button class="month-chip${active ? ' active' : ''}" type="button" data-month="${escapeHTML(month.id)}" aria-pressed="${active}">
      <span class="chip-dot" aria-hidden="true"></span>${escapeHTML(month.label)} · ${escapeHTML(month.technique_ko)}
    </button>`;
  }).join('');
}

function renderWeekTabs() {
  const month = state.month;
  if (!month) return;
  const published = month.weeks.filter((week) => week.status !== 'planned').length;
  els.weekCount.textContent = `${published} / ${month.weeks.length}주 공개`;
  els.overviewDate.textContent = `${month.month_id} · ${month.weeks.length}주 커리큘럼`;

  const currentWeekNum = detectCurrentWeekNumber(month);
  els.weekTabs.innerHTML = month.weeks.map((week) => {
    const active = week.week_number === state.weekNumber;
    const planned = week.status === 'planned';
    const isNow = currentWeekNum === week.week_number;
    return `<button class="week-tab${active ? ' active' : ''}${planned ? ' planned' : ''}${isNow ? ' is-current' : ''}" type="button" role="tab" aria-selected="${active}" data-week="${week.week_number}">
      <span class="week-tab-top">
        <b>${escapeHTML(week.label)}</b>
        <span class="week-badges">${isNow ? '<span class="week-now-badge">이번 주</span>' : ''}<span class="week-status">${planned ? '예정' : '공개'}</span></span>
      </span>
      <span class="week-tab-sub">${escapeHTML(week.date_range)}</span>
      <span class="week-tab-topic">${escapeHTML(week.subtopic)}</span>
    </button>`;
  }).join('');
}

function selectWeek(number) {
  if (!state.month || state.weekNumber === number) return;
  if (!state.month.weeks.some((week) => week.week_number === number)) return;
  state.weekNumber = number;
  state.tag = null;
  renderWeekTabs();
  renderStatus();
  renderContent();
}

function renderStatus() {
  if (!state.config || !state.month) return;
  const profile = state.config.profile;
  const month = state.month;
  const week = getWeek();
  const target = profile.promotion_target_date;
  const targetDiff = daysUntil(target);
  const nextDiagDiff = daysUntil(profile.next_diagnostic_date);

  const drills = week?.practice_program?.drills || [];
  const store = readDrills();
  const done = week ? drills.filter((drill) => store[drillKey(week, drill)]).length : 0;
  const progress = drills.length ? Math.round((done / drills.length) * 100) : 0;

  const stripes = Number(profile.current_stripes) || 0;
  const promotedAt = profile.promoted_to_blue_at || target;
  const promotedDiff = daysUntil(promotedAt);
  const sincePromotion = promotedDiff === null ? '' : (promotedDiff > 0 ? `승급 D-${promotedDiff}` : `승급 +${Math.abs(promotedDiff)}일`);
  const targetStripes = profile.target_stripes ?? (stripes + 1);
  const modeText = giPreferenceLabel(profile.gi_preference);

  els.statGrid.innerHTML = `
    <article class="stat-card belt-card">
      <div class="stat-top">
        <span class="stat-label">현재 벨트</span>
        <span class="stat-tag">${escapeHTML(sincePromotion || ddayLabel(promotedAt))}</span>
      </div>
      <div class="stat-value belt-value">${beltBarHTML(profile.current_belt, stripes)}<span>${escapeHTML(beltKoName(profile.current_belt, stripes))}</span></div>
      <p class="stat-sub">${escapeHTML(formatDateKo(promotedAt))} 승급<br>다음 목표 ${escapeHTML(profile.target_belt || 'Blue')} ${escapeHTML(String(targetStripes))}그랄</p>
      <div class="stat-foot"><span>${escapeHTML(modeText)}</span><span>${escapeHTML(profile.focus_area || '가드 패스')}</span></div>
    </article>

    <article class="stat-card">
      <div class="stat-top">
        <span class="stat-label">이번 달 기술</span>
        <span class="stat-tag">${escapeHTML(month.technique.category)}</span>
      </div>
      <div class="stat-value">${escapeHTML(month.technique.name_ko)}</div>
      <p class="stat-sub">${escapeHTML(month.technique.name_en)}</p>
      <div class="stat-foot"><span>${escapeHTML(month.technique.target_level)}</span><span>${month.weeks.length}주 커리큘럼</span></div>
    </article>

    <article class="stat-card hot">
      <div class="stat-top">
        <span class="stat-label">이번 주 학습</span>
        <span class="stat-tag${nextDiagDiff !== null && nextDiagDiff <= 0 ? ' hot' : ''}">다음 진단 ${escapeHTML(ddayLabel(profile.next_diagnostic_date))}</span>
      </div>
      <div class="stat-value">${done} <span class="arrow" aria-hidden="true">/</span> ${drills.length} 드릴</div>
      <div class="mini-progress" aria-hidden="true"><span style="width:${progress}%"></span></div>
      <p class="stat-sub">${week ? `${escapeHTML(week.label)} · ${escapeHTML(week.subtopic)}` : '주차 데이터를 불러오는 중입니다.'}</p>
      <div class="stat-foot"><span>${progress}% 완료</span><span>${escapeHTML(formatDateKo(profile.next_diagnostic_date))}</span></div>
    </article>
  `;
}

function renderContent() {
  const week = getWeek();
  if (!week) return;
  window.BJJTraining?.update({ month: state.month, week, sync: (date) => touchClock('weights', date) });
  window.setTimeout(() => window.BJJExtras?.refresh(), 0);

  renderLearningChannels();
  renderBriefing(week);
  renderTags(week);
  updateTypeCounts(week);

  if (week.status === 'planned') {
    renderPlanned(week);
    return;
  }

  const query = state.query.toLowerCase();
  const tag = state.tag;
  const showSummary = state.type === 'all' || state.type === 'summary';
  const showVideos = state.type === 'all' || state.type === 'video';
  const showSources = state.type === 'all' || state.type === 'source';

  const summaryVisible = showSummary && matchesSummary(week, query, tag);
  const videos = (week.videos || []).filter((video) => matchesVideo(video, query, tag) && matchesMode(video));
  const sources = (week.translated_sources || []).filter((source) => matchesSource(source, query, tag) && matchesMode(source));

  els.summarySection.hidden = !summaryVisible;
  if (summaryVisible) renderSummary(week);

  const movedMain = state.type === 'all' && summaryVisible && hasActionGuide(week) ? weekMainVideo(week) : null;
  const listedVideos = movedMain ? videos.filter((v) => v !== movedMain) : videos;
  if (movedMain && showVideos && !listedVideos.length) {
    els.videoGrid.innerHTML = '';
    els.videoSection.hidden = true;
  } else if (showVideos) {
    els.videoSection.hidden = state.type === 'all' && videos.length === 0;
    renderVideos(listedVideos, Boolean(movedMain));
  } else {
    els.videoSection.hidden = true;
  }

  if (showSources) {
    els.sourceSection.hidden = state.type === 'all' && sources.length === 0;
    renderSources(sources);
  } else {
    els.sourceSection.hidden = true;
  }

  els.plannedSection.hidden = true;

  const hasAny = summaryVisible || videos.length > 0 || sources.length > 0;
  const allMode = state.type === 'all';
  els.filterEmpty.hidden = !(allMode ? !hasAny : state.type === 'summary' && !summaryVisible);

  els.videoCount.textContent = `${videos.length} / ${(week.videos || []).length}개`;
  els.sourceCount.textContent = `${sources.length} / ${(week.translated_sources || []).length}개`;

  let count = 0;
  if (state.type === 'all') count = (summaryVisible ? 1 : 0) + videos.length + sources.length;
  else if (state.type === 'summary') count = summaryVisible ? 1 : 0;
  else if (state.type === 'video') count = videos.length;
  else if (state.type === 'source') count = sources.length;
  els.countPill.textContent = `${count}개 자료`;
}

function renderPlanned(week) {
  els.summarySection.hidden = true;
  els.videoSection.hidden = true;
  els.sourceSection.hidden = true;
  els.filterEmpty.hidden = true;
  els.videoCount.textContent = '–';
  els.sourceCount.textContent = '–';
  els.countPill.textContent = '업데이트 예정';

  const firstPublished = state.month.weeks.find((item) => item.status !== 'planned');
  const tags = (week.tags || []).map((tag) => `<span class="pill">#${escapeHTML(tag)}</span>`).join('');
  const focus = (week.planned_focus || []).map((item) => `<li>${escapeHTML(item)}</li>`).join('');

  els.plannedSection.innerHTML = `
    <div class="planned-card">
      <span class="eyebrow">다음 업데이트 · ${escapeHTML(week.label)}</span>
      <h2>${escapeHTML(week.subtopic)}</h2>
      <p>이번 주 콘텐츠는 주간 업데이트로 채워집니다. 아래 학습 포인트를 미리 확인하고, 공개된 1주차 루틴을 먼저 소화해 보세요.</p>
      <div class="planned-tags">${tags}</div>
      <ul class="planned-focus">${focus}</ul>
      ${firstPublished ? `<button class="btn ghost" type="button" data-go-week="${firstPublished.week_number}">공개된 ${escapeHTML(firstPublished.label)} 보기 →</button>` : ''}
    </div>
  `;
  els.plannedSection.hidden = false;
}

function lessonText(value) {
  const lines = String(value ?? '').split('\n').filter((line) => line.trim());
  if (lines.length < 2) return escapeHTML(value ?? '');
  return lines.map((line) => {
    const cls = /^이유\s*:/.test(line) ? ' lesson-reason' : /^확인\s*:/.test(line) ? ' lesson-check' : '';
    return `<span class="lesson-line${cls}">${escapeHTML(line)}</span>`;
  }).join('');
}

function renderMonthlyMembershipCore(compact = false) {
  const mv = state.month?.technique?.membership_core_video;
  if (!mv || typeof mv !== 'object') return '';
  const id = String(mv.video_id || '');
  const href = mv.url || (id ? youtubeWatchURL(id, 0) : '');
  if (!href) return '';
  const title = mv.title_ko || mv.title || '멤버십 핵심 원리 강의';
  const thumb = id && !id.includes('PLACEHOLDER')
    ? `<img class="member-core-thumb" src="https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg" alt="" loading="lazy" onerror="this.classList.add('is-broken')">`
    : '';
  const playlists = Array.isArray(mv.related_playlists) ? mv.related_playlists.filter((p) => p?.url && p?.title) : [];
  const exactTag = mv.exact_match === false
    ? '<span class="member-match-note">인접 연관 강의</span>'
    : '<span class="member-match-note is-exact">이번 달 기술 직결</span>';

  return `<div class="monthly-member-core${compact ? ' is-compact' : ''}">
    <div class="member-core-head">
      <span class="member-badge">회원 전용</span>
      <strong>이번 달 멤버십 핵심 원리 영상 · ${escapeHTML(mv.channel || '김관장박사장')}</strong>
      ${exactTag}
    </div>
    <a class="member-core-link" href="${escapeHTML(href)}" target="_blank" rel="noopener noreferrer">
      ${thumb}
      <span class="member-core-copy">
        <b>${escapeHTML(title)}</b>
        ${mv.why ? `<small>${escapeHTML(mv.why)}</small>` : ''}
        <span class="member-core-cta">YouTube 앱에서 회원 전용 열기 ↗</span>
      </span>
    </a>
    ${playlists.length ? `<div class="member-core-playlists">
      <span>이번 달 멤버십 재생목록:</span>
      ${playlists.map((p) => `<a href="${escapeHTML(p.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(p.title.replace(/\(★멤버십 전용\)/, '').trim())} ↗</a>`).join('')}
    </div>` : ''}
  </div>`;
}

function renderMonthlyOverview() {
  const t = state.month?.technique;
  if (!t) return '';
  const concepts = Array.isArray(t.key_concepts) ? t.key_concepts.filter((x) => typeof x === 'string' && x.trim()) : [];
  if (!t.selection_rationale && !t.monthly_goal && !concepts.length) return '';
  return `<details class="monthly-overview">
    <summary>이번 달 기술 한눈에 보기 · ${escapeHTML(t.name_ko || '')}</summary>
    <div class="monthly-overview-body">
      ${t.selection_rationale ? `<p>${lessonText(t.selection_rationale)}</p>` : ''}
      ${t.monthly_goal ? `<p><b>이번 달 목표</b> ${lessonText(t.monthly_goal)}</p>` : ''}
      ${concepts.length ? `<ol>${concepts.map((x) => `<li>${lessonText(x)}</li>`).join('')}</ol>` : ''}
      ${t.nogi_note ? `<p><b>노기에서는</b> ${lessonText(t.nogi_note)}</p>` : ''}
      ${renderMonthlyMembershipCore(true)}
    </div>
  </details>`;
}

function weekMainVideo(week) {
  const videos = Array.isArray(week?.videos) ? week.videos : [];
  return videos.find((v) => v.is_primary || v.role === 'main') || videos[0] || null;
}

function hasActionGuide(week) {
  const g = week?.action_guide;
  if (!g || typeof g !== 'object' || Array.isArray(g)) return false;
  return (Array.isArray(g.steps) && g.steps.some((x) => x && typeof x.text === 'string'))
    || (Array.isArray(g.reactions) && g.reactions.some((x) => x && typeof x.if === 'string' && typeof x.then === 'string'))
    || (Array.isArray(g.most_important) && g.most_important.some((x) => typeof x === 'string' && x.trim()));
}

function stepTextWithTimestamps(value, main) {
  const text = String(value || '');
  const id = String(main?.video_id || '');
  if (!id || id.includes('PLACEHOLDER')) return escapeHTML(text);
  const re = /(^|[^\d:#])((?:\d{1,2}:)?\d{1,2}:[0-5]\d)(?![\d:])/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    const prefix = m[1];
    const stamp = m[2];
    const seconds = parseTimestamp(stamp);
    const start = m.index + prefix.length;
    out += escapeHTML(text.slice(last, start));
    if (main.is_membership || youtubeAppMode()) {
      out += '<a class="step-ts" href="' + escapeHTML(youtubeWatchURL(id, seconds)) + '" target="_blank" rel="noopener noreferrer" title="' + escapeHTML('YouTube에서 ' + stamp + '부터 열기') + '">' + escapeHTML(stamp) + '</a>';
    } else {
      out += '<button class="step-ts" type="button" data-step-start="' + seconds + '" title="' + escapeHTML('메인 영상 ' + stamp + '부터 재생') + '">' + escapeHTML(stamp) + '</button>';
    }
    last = start + stamp.length;
  }
  return out + escapeHTML(text.slice(last));
}

function renderGuideMainVideo(week) {
  const main = weekMainVideo(week);
  if (!main) return '';
  if (main.is_membership) {
    return '<div class="guide-main-video" id="guideMainVideo"><a class="video-link" href="' + escapeHTML(youtubeWatchURL(main.video_id, 0)) + '" target="_blank" rel="noopener noreferrer">' + escapeHTML(main.title_ko || main.title) + ' · YouTube 앱에서 회원 전용 열기 ↗</a></div>';
  }
  const app = youtubeAppMode();
  return '<div class="guide-main-video" id="guideMainVideo">' + renderVideoCardHTML(main, true, true)
    + '<div class="guide-yt-mode yt-mode" role="group" aria-label="메인 영상 재생 방식">'
    + '<button class="yt-mode-btn' + (app ? '' : ' active') + '" type="button" data-yt-mode="embed" aria-pressed="' + (!app) + '">페이지 내 재생</button>'
    + '<button class="yt-mode-btn' + (app ? ' active' : '') + '" type="button" data-yt-mode="app" aria-pressed="' + app + '">YouTube 앱으로 열기 (프리미엄 무광고)</button>'
    + '</div></div>';
}

function renderCoachBrief(week) {
  const cb = week.coach_brief;
  if (!cb || typeof cb !== 'object') return '';
  const ww = cb.when_and_why;
  const fund = Array.isArray(cb.fundamentals) ? cb.fundamentals : [];
  const lg = cb.level_guide;
  return `<div class="action-guide-part">
    ${ww ? `<div class="concept-card">
      <h4 class="concept-title">언제·왜 이 기술을 쓰는가</h4>
      ${ww.situation ? `<p class="concept-feel"><b>롤링 상황</b> ${escapeHTML(ww.situation)}</p>` : ''}
      ${ww.trigger ? `<p class="concept-feel"><b>시작 신호</b> ${escapeHTML(ww.trigger)}</p>` : ''}
      ${ww.why_choose_over_alternatives ? `<p class="concept-steps"><b>다른 선택지 대신 고르는 이유</b> ${escapeHTML(ww.why_choose_over_alternatives)}</p>` : ''}
    </div>` : ''}
    ${fund.length ? `<div class="concept-card">
      <h4 class="concept-title">기초와 기본 먼저 확인하기</h4>
      ${fund.map((f) => `<p class="concept-feel"><b>${escapeHTML(f.skill)}</b> ${escapeHTML(f.why_needed)}</p>
        <p class="concept-steps"><b>확인법</b> ${escapeHTML(f.check)} · <b>다지기</b> ${escapeHTML(f.build)}</p>`).join('')}
    </div>` : ''}
    ${lg ? `<div class="concept-card">
      <h4 class="concept-title">화중 님 수준 맞춤 (블루 0그랄 · 하프가드)</h4>
      ${lg.half_guard_link ? `<p class="concept-feel"><b>하프가드 게임 연계</b> ${escapeHTML(lg.half_guard_link)}</p>` : ''}
      ${lg.master_now ? `<p class="concept-steps"><b>지금 익힐 것</b> ${escapeHTML(lg.master_now)}</p>` : ''}
      ${lg.postpone ? `<p class="concept-misread"><b>나중에 미뤄도 될 것</b> ${escapeHTML(lg.postpone)}</p>` : ''}
    </div>` : ''}
  </div>`;
}

function renderActionGuide(week) {
  const guide = week.action_guide;
  if (!guide || typeof guide !== 'object' || Array.isArray(guide)) return '';
  const steps = Array.isArray(guide.steps) ? guide.steps.filter((x) => x && typeof x.text === 'string') : [];
  const reactions = Array.isArray(guide.reactions) ? guide.reactions.filter((x) => x && typeof x.if === 'string' && typeof x.then === 'string') : [];
  const important = Array.isArray(guide.most_important) ? guide.most_important.filter((x) => typeof x === 'string' && x.trim()) : [];
  if (!steps.length && !reactions.length && !important.length) return '';
  return `<section class="action-guide" aria-label="단계별 실행 가이드">
    <div class="action-guide-head">
      <div class="action-guide-top">
        <span class="eyebrow">단계별 실행 가이드</span>
        ${guide.reference_video_title ? `<span class="action-ref-badge">기준 영상: ${escapeHTML(guide.reference_video_title)}</span>` : ''}
      </div>
      <h3>동작 순서 · 상대 반응별 대응 · 핵심 포인트</h3>
      ${renderGuideMainVideo(week)}
      ${guide.start ? `<p class="action-guide-start">${stepTextWithTimestamps(guide.start, weekMainVideo(week))}</p>` : ''}
      ${renderCoachBrief(week)}
    </div>
    ${steps.length ? `<div class="action-guide-part">
      <h4>1. 실행 순서 (Step-by-Step)</h4>
      <ol class="action-steps">${steps.map((step) => {
        const main = weekMainVideo(week);
        const cue = step.video_cue && step.video_cue.time ? `<p class="step-video-cue"><b>이 장면을 보세요</b> ${stepTextWithTimestamps(step.video_cue.time, main)}${step.video_cue.label ? ' · ' + escapeHTML(step.video_cue.label) : ''}</p>` : '';
        return `<li><b>${stepTextWithTimestamps(step.title || '', main)}</b><p>${stepTextWithTimestamps(step.text, main)}</p>${cue}</li>`;
      }).join('')}</ol>
    </div>` : ''}
    ${reactions.length ? `<div class="action-guide-part">
      <h4>2. 상대 반응별 대응 (If → Then)</h4>
      <div class="action-reactions">${reactions.map((r) => `<div class="action-reaction">
        <p class="action-if"><b>상대 반응</b> ${escapeHTML(r.if)}</p>
        <div class="action-then"><b>내 대응</b><div>${lessonText(String(r.then).replace(/\s+(?=[2-9]\.\s)/g, '\n'))}</div></div>
        ${r.why ? `<p class="action-why"><b>핵심 이유</b> ${escapeHTML(r.why)}</p>` : ''}
      </div>`).join('')}</div>
    </div>` : ''}
    ${important.length ? `<div class="action-important">
      <h4>3. 반드시 기억할 핵심</h4>
      <ul>${important.map((x) => `<li>${escapeHTML(x)}</li>`).join('')}</ul>
    </div>` : ''}
  </section>`;
}

function renderConditioningProgram(week) {
  const cond = week.conditioning_program;
  if (!cond || typeof cond !== 'object') return '';
  const warmup = Array.isArray(cond.warmup) ? cond.warmup : [];
  const strength = Array.isArray(cond.strength) ? cond.strength : [];
  if (!warmup.length && !strength.length) return '';

  const renderList = (items) => items.map((item) => `
    <li class="cond-item">
      <div class="cond-item-head">
        <b>${escapeHTML(item.name || '')}</b>
        <span class="cond-rx">${escapeHTML(item.prescription || '')}</span>
      </div>
      ${item.purpose ? `<p>${escapeHTML(item.purpose)}</p>` : ''}
    </li>`).join('');

  return `<section class="conditioning-card" aria-label="주차별 몸풀기 및 근력운동 프로그램">
    <div class="conditioning-head">
      <span class="eyebrow">주차별 피지컬 루틴 · 몸풀기 &amp; 근력운동</span>
      <h3>${escapeHTML(cond.title || '몸풀기 및 기술 특화 근력 프로그램')}</h3>
    </div>
    <div class="conditioning-grid">
      ${warmup.length ? `<div class="cond-col">
        <h4>🔥 몸풀기 · 워밍업 (모빌리티 / 솔로 드릴)</h4>
        <ul class="cond-list">${renderList(warmup)}</ul>
      </div>` : ''}
      ${strength.length ? `<div class="cond-col">
        <h4>💪 기술 특화 근력운동</h4>
        <ul class="cond-list">${renderList(strength)}</ul>
      </div>` : ''}
    </div>
    ${cond.recovery_tip ? `<p class="cond-recovery"><b>쿨다운 · 회복 팁</b> ${escapeHTML(cond.recovery_tip)}</p>` : ''}
  </section>`;
}

// 핵심 원리 글 속 시간은 메인 영상 기준입니다. "메인 영상 0:45"처럼 표시하고, 누르면 메인 영상의 그 장면으로 갑니다.
function principleTextWithMainTimes(value, main) {
  const text = String(value ?? '');
  const lines = text.split('\n').filter((line) => line.trim());
  if (lines.length >= 2) return lessonText(value);
  const id = String(main?.video_id || '');
  const re = /(^|[^\d:#])((?:\d{1,2}:)?\d{1,2}:[0-5]\d)(?![\d:])/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    const prefix = m[1];
    const stamp = m[2];
    const seconds = parseTimestamp(stamp);
    const start = m.index + prefix.length;
    out += escapeHTML(text.slice(last, start));
    const before = text.slice(Math.max(0, start - 6), start);
    const label = /메인 영상\s*$/.test(before) ? '' : '<span class="principle-main-label">메인 영상</span> ';
    if (!id || id.includes('PLACEHOLDER')) {
      out += label + escapeHTML(stamp);
    } else if (main.is_membership || youtubeAppMode()) {
      out += '<a class="step-ts" href="' + escapeHTML(youtubeWatchURL(id, seconds)) + '" target="_blank" rel="noopener noreferrer" title="' + escapeHTML('메인 영상을 ' + stamp + '부터 열기') + '">' + label + escapeHTML(stamp) + '</a>';
    } else {
      out += '<button class="step-ts" type="button" data-principle-main-start="' + seconds + '" title="' + escapeHTML('메인 영상 ' + stamp + '부터 재생') + '">' + label + escapeHTML(stamp) + '</button>';
    }
    last = start + stamp.length;
  }
  return out + escapeHTML(text.slice(last));
}

// 핵심 원리: 단계 순서가 아니라 기술이 통하는 이유를 개념으로 설명하고, 주차마다 공용 클립 2~3개를 붙입니다.
function conceptClipURL(clip, start) {
  const id = String(clip.video_id || '');
  if (clip.is_short || String(clip.url || '').includes('/shorts/')) return 'https://www.youtube.com/shorts/' + encodeURIComponent(id);
  return youtubeWatchURL(id, start);
}

function renderConceptSection(week) {
  const summary = week.ai_summary || {};
  const concepts = Array.isArray(summary.concepts) ? summary.concepts : [];
  const cards = concepts.map((concept, index) => {
    const steps = Array.isArray(concept.steps) && concept.steps.length
      ? `<p class="concept-steps"><b>이번 주 단계와 연결</b> ${concept.steps.map((n) => escapeHTML(String(n)) + '단계').join(', ')}</p>`
      : '';
    return `<li class="concept-card">
      <h4 class="concept-title"><span class="concept-number">개념 ${index + 1}</span>${escapeHTML(concept.title || '')}</h4>
      <p class="concept-explanation">${escapeHTML(concept.explanation || '')}</p>
      ${concept.feel_check ? `<p class="concept-feel"><b>매트에서 확인</b> ${escapeHTML(concept.feel_check)}</p>` : ''}
      ${concept.misunderstanding ? `<p class="concept-misread"><b>흔한 오해</b> ${escapeHTML(concept.misunderstanding)}</p>` : ''}
      ${steps}
    </li>`;
  }).join('');
  const clips = (Array.isArray(summary.concept_clips) ? summary.concept_clips : []).filter((clip) => clip?.video_id).map((clip) => {
    const id = String(clip.video_id);
    const start = Math.max(0, Number(clip.start) || 0);
    const timeText = formatPlaybackTime(start);
    const title = clip.title_ko || clip.title || 'YouTube 영상';
    const label = `${clip.is_short ? '쇼츠' : '영상'} · 이 영상 ${timeText}부터`;
    return `<div class="concept-clip">
      <button class="principle-video" type="button" data-principle-play data-video-id="${escapeHTML(id)}" data-video-title="${escapeHTML(title)}" data-start="${start}" aria-label="${escapeHTML(title)} ${timeText}부터 재생">
        <img class="principle-thumb" src="https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg" alt="" loading="lazy" onerror="this.classList.add('is-broken')">
        <span class="principle-video-copy">
          <b>${label}</b>
          <small>${escapeHTML(clip.channel || 'YouTube')} · ${escapeHTML(title)}</small>
          ${clip.note_ko ? `<span class="principle-shows">${escapeHTML(clip.note_ko)}</span>` : ''}
        </span>
        <span class="principle-play" aria-hidden="true">▶</span>
      </button>
      <a class="principle-yt-link" href="${escapeHTML(conceptClipURL(clip, start))}" target="_blank" rel="noopener noreferrer">YouTube에서 ${timeText}부터 열기 ↗</a>
    </div>`;
  }).join('');
  return `<ol class="concept-list">${cards}</ol>
    ${clips ? `<div class="concept-clips"><h4 class="concept-clips-title">개념을 보여 주는 영상</h4>${clips}</div>` : ''}`;
}

function renderSummary(week) {
  const summary = week.ai_summary || {};
  const program = week.practice_program || { title: '연습 프로그램 준비 중', duration_min: 0, drills: [], sparring_mission: '' };
  const store = readDrills();
  const drills = program.drills || [];
  const done = drills.filter((drill) => store[drillKey(week, drill)]).length;
  const progress = drills.length ? Math.round((done / drills.length) * 100) : 0;
  const sparring = readSparringEntry(week);
  const keyGrips = Array.isArray(summary.key_grips)
    ? summary.key_grips.filter((grip) => typeof grip === 'string' && grip.trim())
    : [];

  const principleVideos = Array.isArray(summary.principle_videos) ? summary.principle_videos : [];
  const principleMain = weekMainVideo(week);
  const principleMainId = String(principleMain?.video_id || '');
  const principles = (summary.core_principles || []).map((item, index) => {
    const video = principleVideos[index];
    const text = principleTextWithMainTimes(item, principleMain);
    if (!video?.video_id) return `<li><span class="principle-text">${text}</span></li>`;

    const id = String(video.video_id);
    const placeholder = id.includes('PLACEHOLDER');
    const start = Math.max(0, Number(video.start) || 0);
    const title = video.title_ko || video.title || 'YouTube 영상';
    const isMember = Boolean(video.is_membership);
    const isMain = Boolean(principleMainId) && id === principleMainId;
    const timeText = formatPlaybackTime(start);
    const cardLabel = isMember
      ? `<span class="member-badge">회원 전용</span> 원리 영상 · 이 영상 ${timeText}부터 · YouTube 앱 열기 ↗`
      : `${isMain ? '원리 장면 · 메인 영상' : '원리 영상 · 이 영상'} ${timeText}부터`;
    const shows = typeof video.shows_ko === 'string' && video.shows_ko.trim()
      ? `<span class="principle-shows">${escapeHTML(video.shows_ko.trim())}</span>`
      : '';
    const thumbnail = placeholder
      ? '<span class="principle-thumb principle-thumb-fallback"><b>ID 미확정</b></span>'
      : `<img class="principle-thumb" src="https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg" alt="" loading="lazy" onerror="this.classList.add('is-broken')">`;

    if (isMember && !placeholder) {
      return `<li>
        <span class="principle-text">${text}
          <a class="principle-video principle-video-member" href="${escapeHTML(youtubeWatchURL(id, start))}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHTML(title)} 회원 전용 영상 YouTube에서 ${timeText}부터 열기">
            ${thumbnail}
            <span class="principle-video-copy">
              <b>${cardLabel}</b>
              <small>${escapeHTML(video.channel || '김관장박사장')} · ${escapeHTML(title)}</small>
              ${shows}
            </span>
            <span class="principle-play is-member" aria-hidden="true">↗</span>
          </a>
        </span>
      </li>`;
    }

    return `<li>
      <span class="principle-text">${text}
        <button class="principle-video" type="button" data-principle-play data-video-id="${escapeHTML(id)}" data-video-title="${escapeHTML(title)}" data-start="${start}" aria-label="${escapeHTML(title)} 영상 ${timeText}부터 재생">
          ${thumbnail}
          <span class="principle-video-copy">
            <b>${cardLabel}</b>
            <small>${escapeHTML(video.channel || 'YouTube')} · ${escapeHTML(title)}</small>
            ${shows}
          </span>
          <span class="principle-play" aria-hidden="true">▶</span>
        </button>
        ${placeholder ? '' : `<a class="principle-yt-link" href="${escapeHTML(youtubeWatchURL(id, start))}" target="_blank" rel="noopener noreferrer">YouTube에서 ${timeText}부터 열기 ↗</a>`}
      </span>
    </li>`;
  }).join('');
  const mistakes = (summary.common_mistakes || []).map((item) => `<li>${escapeHTML(item)}</li>`).join('');
  const transitions = (summary.transition_links || []).map((link) => `
    <div class="transition ifthen">
      <div class="ifthen-row">
        <span class="ifthen-side">
          <span class="ifthen-label if">IF</span>
          <span class="from"><small>상대 반응</small>${escapeHTML(link.from)}</span>
        </span>
        <span class="arrow" aria-hidden="true">→</span>
        <span class="ifthen-side">
          <span class="ifthen-label then">THEN</span>
          <span class="to"><small>내 대응</small>${escapeHTML(link.to)}</span>
        </span>
      </div>
      <span class="note">${lessonText(link.note)}</span>
    </div>
  `).join('');

  const drillItems = drills.map((drill) => {
    const checked = Boolean(store[drillKey(week, drill)]);
    const drillMode = contentMode(drill);
    const dimmed = state.mode !== 'all' && drillMode !== 'both' && drillMode !== state.mode;
    return `<li class="drill${checked ? ' done' : ''}${dimmed ? ' mode-dim' : ''}">
      <label>
        <input type="checkbox" data-drill="${escapeHTML(drill.id)}" ${checked ? 'checked' : ''}>
        <span><b>${escapeHTML(drill.title)} ${modeBadge(drillMode)}</b><small>${lessonText(drill.detail)}</small></span>
      </label>
    </li>`;
  }).join('');

  const tags = (week.tags || []).map((tag) => `<span class="pill">#${escapeHTML(tag)}</span>`).join('');
  const giPref = String(state.config?.profile?.gi_preference || 'Gi');
  const gripHeading = /no[\s-]?gi|노기|병행/i.test(giPref) ? '주요 그립·컨트롤' : '도복 주요 그립';
  const gripGuide = keyGrips.length
    ? `<div class="summary-block">
            <h3>${escapeHTML(gripHeading)}</h3>
            <ul class="grip-list">${keyGrips.map((grip) => `<li>${escapeHTML(grip)}</li>`).join('')}</ul>
          </div>`
    : '';

  els.summaryMount.innerHTML = `
    <div class="feature-card">
      <div class="feature-head">
        <div>
          <span class="eyebrow">AI 통합 요약 · 주간 연습</span>
          <h2>${escapeHTML(week.subtopic)}</h2>
          <div class="meta-row">
            <span class="pill accent">${escapeHTML(week.label)}</span>
            <span class="pill">${escapeHTML(week.date_range)}</span>
            ${tags}
          </div>
        </div>
        <div class="feature-week" aria-hidden="true">
          <b>W${week.week_number}</b>
          <small>${escapeHTML((week.date_range || '').split('–')[0].trim())}</small>
        </div>
      </div>

      ${renderMonthlyOverview()}
      ${renderActionGuide(week)}

      <div class="summary-grid">
        <div class="summary-main">
          <div class="summary-block">
            <h3>핵심 원리</h3>
            ${renderMonthlyMembershipCore(false)}
            ${Array.isArray(summary.concepts) && summary.concepts.length ? renderConceptSection(week) : `<ol class="principle-list">${principles}</ol>`}
          </div>
          ${gripGuide}
          ${renderNogiAdaptation(week)}
          <div class="summary-block">
            <h3>흔한 실수</h3>
            <ul class="mistake-list">${mistakes}</ul>
          </div>
          <div class="summary-block">
            <h3>${week.action_guide ? '상황에 따라 다음 동작으로 연결하기' : '상대 반응 → 내 대응'} <span class="h3-sub">If-Then</span></h3>
            <div class="transition-list">${transitions}</div>
          </div>
        </div>

        <aside class="program-card">
          <div class="program-head">
            <div>
              <span class="eyebrow">주간 연습 프로그램</span>
              <h3>${escapeHTML(program.title)}</h3>
            </div>
            <span class="duration">${Number(program.duration_min) || 0}분</span>
          </div>
          <div class="progress-row">
            <div class="progress" aria-hidden="true"><span style="width:${progress}%"></span></div>
            <b>${done}/${drills.length}</b>
          </div>
          ${renderWeakPointBlock(week)}
          ${Array.isArray(program.isolated_drills) && program.isolated_drills.length ? `<ul class="drill-list">${program.isolated_drills.map((d, idx) => {
            const compat = drills[idx] || { id: `w${week.week_number}-drill-${idx + 1}` };
            const checked = Boolean(store[drillKey(week, compat)]);
            const sv = d.source_video && d.source_video.video_id ? d.source_video : null;
            const svLink = sv ? `<p class="concept-steps"><b>참고 장면</b> <a href="${escapeHTML(youtubeWatchURL(sv.video_id, sv.start || 0))}" target="_blank" rel="noopener noreferrer">${escapeHTML(sv.title_ko || '영상')} ${formatPlaybackTime(sv.start || 0)}부터 ↗</a>${sv.note ? ' · ' + escapeHTML(sv.note) : ''}</p>` : '';
            return `<li class="drill drill-item${checked ? ' done' : ''}">
              <label>
                <input type="checkbox" data-drill="${escapeHTML(compat.id)}" ${checked ? 'checked' : ''}>
                <span class="drill-copy">
                  <strong>${escapeHTML(d.title)}${d.reps ? ' · ' + escapeHTML(d.reps) : ''}</strong>
                  <span>${escapeHTML(d.setup)}</span>
                  ${d.resistance ? `<span><b>저항 단계</b> ${escapeHTML(d.resistance)}</span>` : ''}
                  ${d.feel_cue ? `<span><b>느낄 기준</b> ${escapeHTML(d.feel_cue)}</span>` : ''}
                  ${svLink}
                </span>
              </label>
            </li>`;
          }).join('')}</ul>` : `<ul class="drill-list">${drillItems}</ul>`}
          ${program.situational_sparring ? `<div class="concept-card">
            <h4 class="concept-title">상황 스파링 (${escapeHTML(program.situational_sparring.rounds || '')})</h4>
            <p class="concept-feel"><b>시작 포지션</b> ${escapeHTML(program.situational_sparring.start_position || '')}</p>
            <p class="concept-feel"><b>목표</b> ${escapeHTML(program.situational_sparring.goal || '')}</p>
            <p class="concept-steps"><b>위쪽 승리</b> ${escapeHTML(program.situational_sparring.top_win || '')} · <b>아래쪽 승리</b> ${escapeHTML(program.situational_sparring.bottom_win || '')}</p>
          </div>` : ''}
          ${Array.isArray(program.troubleshooting) && program.troubleshooting.length ? `<div class="concept-card">
            <h4 class="concept-title">실전 문제 해결</h4>
            ${program.troubleshooting.map((t) => `<p class="concept-feel"><b>${escapeHTML(t.issue)}</b></p>
              <p class="concept-misread"><b>강사 경고</b> ${escapeHTML(t.instructor_warning)}</p>
              <p class="concept-steps"><b>고수의 습관</b> ${escapeHTML(t.top_player_habit)}</p>
              <p class="concept-feel"><b>상대 대응·해결</b> ${escapeHTML(t.counter_and_fix)}</p>`).join('')}
          </div>` : ''}
          ${program.progression ? `<p class="concept-steps"><b>주차별 확장·게임플랜 연계</b> ${escapeHTML(program.progression)}</p>` : ''}
          ${program.self_check ? `<p class="concept-feel"><b>다음 단계 승급 자가점검</b> ${escapeHTML(program.self_check)}</p>` : ''}
          ${timerHTML()}
          <div class="mission">
            <span class="mission-label">스파링 미션</span>
            <p>${lessonText(program.sparring_mission)}</p>
            <div class="sparring-log" data-sparring-log data-sparring-key="${escapeHTML(sparringKey(week))}">
              <div class="sparring-count-row">
                <span class="sparring-count-label">이번 주 시도 횟수</span>
                <div class="sparring-count-controls" role="group" aria-label="이번 주 스파링 시도 횟수">
                  <button class="sparring-btn" type="button" data-sparring-step="-1" aria-label="시도 횟수 1회 줄이기">−</button>
                  <output class="sparring-count" data-sparring-count aria-live="polite" aria-atomic="true">${sparring.attempts}</output>
                  <button class="sparring-btn" type="button" data-sparring-step="1" aria-label="시도 횟수 1회 추가">+1</button>
                  <button class="sparring-reset" type="button" data-sparring-reset aria-label="시도 횟수 초기화">리셋</button>
                </div>
              </div>
              <label class="sparring-note">
                <span class="sparring-note-label">스파링 복기 메모 <small data-sparring-saved>자동 저장</small></span>
                <textarea data-sparring-note rows="3" maxlength="1000" placeholder="시도한 진입, 상대 반응, 다음 라운드에서 바꿀 점을 기록하세요.">${escapeHTML(sparring.note)}</textarea>
              </label>
            </div>
          </div>
        </aside>
      </div>
      ${renderConditioningProgram(week)}
    </div>
  `;
  paintTimer();
}

function renderVideoCardHTML(video, isMain, inGuide = false) {
  const id = String(video.video_id || '');
  const placeholder = !id || id.includes('PLACEHOLDER');
  const thumbnail = placeholder
    ? `<span class="thumb-fallback"><b>PLACEHOLDER</b><small>영상 ID 미확정</small></span>`
    : `<img src="https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg" alt="" loading="lazy" onerror="this.classList.add('is-broken')">`;

  const timestamps = (video.timestamps || []).map((stamp) => {
    if (placeholder) {
      return `<span class="ts"><span>${escapeHTML(stamp.time)}</span>${escapeHTML(stamp.label)}</span>`;
    }
    return `<button class="ts" type="button" data-start="${parseTimestamp(stamp.time)}" title="${escapeHTML(stamp.label)}부터 재생"><span>${escapeHTML(stamp.time)}</span>${escapeHTML(stamp.label)}</button>`;
  }).join('');

  const roleBadge = isMain
    ? '<span class="video-role-badge is-main">메인 기준 영상</span>'
    : '<span class="video-role-badge is-ref">참고 영상</span>';

  const refNote = !isMain && video.reference_note
    ? `<p class="ref-note"><strong>보충 포인트</strong> ${escapeHTML(video.reference_note)}</p>`
    : '';

  return `<article class="video-card${isMain ? ' video-card-main' : ' video-card-ref'}" data-video-id="${escapeHTML(id)}" data-video-title="${escapeHTML(video.title_ko || video.title)}">
    <button class="video-frame" type="button" data-play aria-label="${escapeHTML(video.title_ko || video.title)} 영상 재생">
      ${thumbnail}
      <span class="play-btn" aria-hidden="true">▶</span>
      <span class="duration-badge">${escapeHTML(video.duration || '–')}</span>
    </button>
    <div class="video-body">
      <div class="video-meta">
        ${roleBadge}
        <span class="channel">${escapeHTML(video.channel)}</span>
        <span class="lang">${escapeHTML(video.language || '영어')}</span>
        ${modeBadge(contentMode(video))}
      </div>
      <h3>${escapeHTML(video.title_ko || video.title)}</h3>
      <p class="video-original" lang="en">${escapeHTML(video.title)}</p>
      ${refNote}
      ${inGuide ? `<details class="guide-video-details"><summary>구간별 타임스탬프 · 선정 이유</summary><div class="timestamps">${timestamps}</div><p class="why"><strong>기준 선정 이유</strong> ${escapeHTML(video.reason)}</p></details>` : `<div class="timestamps">${timestamps}</div><p class="why"><strong>${isMain ? '기준 선정 이유' : '선정 이유'}</strong> ${escapeHTML(video.reason)}</p>`}
      ${placeholder ? '' : `<a class="video-link" href="${escapeHTML(youtubeWatchURL(id, 0))}" target="_blank" rel="noopener noreferrer">YouTube에서 열기 ↗</a>`}
    </div>
  </article>`;
}

function renderVideos(videos, mainMoved = false) {
  if (!videos.length) {
    els.videoGrid.innerHTML = `<div class="empty inline"><strong>조건에 맞는 영상이 없습니다</strong><p>검색어나 태그를 바꿔 보세요.</p></div>`;
    return;
  }

  const mainVideo = mainMoved ? null : (videos.find((v) => v.is_primary || v.role === 'main') || videos[0]);
  const refVideos = videos.filter((v) => v !== mainVideo);

  const mainBlock = mainVideo ? `
    <div class="video-main-wrap">
      <div class="video-group-head">
        <span class="eyebrow">메인 기준 영상 · 1개 집중</span>
        <p>위 브리핑과 단계별 실행 가이드는 이 메인 영상 1개에 맞춰 작성되었습니다.</p>
      </div>
      ${renderVideoCardHTML(mainVideo, true)}
    </div>` : '';

  const refBlock = refVideos.length ? `
    <div class="video-ref-wrap">
      <div class="video-group-head">
        <span class="eyebrow">참고 영상 (${refVideos.length}개) · 보충 디테일 · 다른 각도 · 노기 변형</span>
        <p>메인 영상을 익힌 뒤 막히는 부분만 골라 보충하세요.</p>
      </div>
      <div class="video-ref-grid">
        ${refVideos.map((v) => renderVideoCardHTML(v, false)).join('')}
      </div>
    </div>` : '';

  els.videoGrid.innerHTML = mainBlock + refBlock;
}

function renderSources(sources) {
  if (!sources.length) {
    els.sourceList.innerHTML = `<div class="empty inline"><strong>조건에 맞는 번역 소스가 없어요</strong><p>검색어나 태그를 바꿔 보세요.</p></div>`;
    return;
  }

  els.sourceList.innerHTML = sources.map((source) => {
    const open = state.openSources.has(source.id);
    const paragraphs = Array.isArray(source.translation_ko)
      ? source.translation_ko
      : [source.translation_ko].filter(Boolean);
    const translation = paragraphs.map((paragraph) => `<p>${escapeHTML(paragraph)}</p>`).join('');
    const comments = (source.key_comments || []).map((comment) => {
      const label = comment.label ? `<b>${escapeHTML(comment.label)}</b>` : '';
      return `<li>${label}${escapeHTML(comment.text)}</li>`;
    }).join('');
    const tags = (source.tags || []).map((tag) => `<span class="pill">#${escapeHTML(tag)}</span>`).join('');
    const badgeClass = source.source_type === 'reddit' ? 'reddit' : 'blog';

    return `<article class="card${open ? ' open' : ''}" data-expand data-source-id="${escapeHTML(source.id)}">
      <button class="card-head" type="button" data-expand-toggle aria-expanded="${open}" aria-controls="source-body-${escapeHTML(source.id)}">
        <span class="source-badge ${badgeClass}">${escapeHTML(source.source)}</span>
        ${modeBadge(contentMode(source))}
        <span class="chev" aria-hidden="true">⌄</span>
        <span class="card-title">${escapeHTML(source.title_ko)}</span>
        <span class="card-original-title" lang="en">${escapeHTML(source.title)}</span>
        <span class="card-meta">
          <span>${escapeHTML(source.author || '작성자 미상')}</span>
          <span>${escapeHTML(source.language || '영어')}</span>
          ${source.published ? `<span>${escapeHTML(source.published)}</span>` : ''}
        </span>
      </button>
      <div class="card-body" id="source-body-${escapeHTML(source.id)}">
        ${source.original_excerpt ? `<div class="original"><span class="mini-label">원문 발췌</span><p lang="en">${escapeHTML(source.original_excerpt)}</p></div>` : ''}
        <div class="translation">
          <span class="mini-label">한국어 번역</span>
          ${translation}
        </div>
        ${comments ? `<div class="key-comments"><span class="mini-label">핵심 코멘트</span><ul>${comments}</ul></div>` : ''}
        ${tags ? `<div class="source-tags">${tags}</div>` : ''}
        <a class="source-link" href="${escapeHTML(source.original_url)}" target="_blank" rel="noopener noreferrer">원문 전체 보기 ↗</a>
      </div>
    </article>`;
  }).join('');
}

function renderTags(week) {
  const tags = new Set(week.tags || []);
  (week.videos || []).forEach((video) => (video.tags || []).forEach((tag) => tags.add(tag)));
  (week.ai_summary?.principle_videos || []).forEach((video) => (video.tags || []).forEach((tag) => tags.add(tag)));
  (week.translated_sources || []).forEach((source) => (source.tags || []).forEach((tag) => tags.add(tag)));

  const list = Array.from(tags);
  if (state.tag && !list.includes(state.tag)) state.tag = null;

  const allActive = !state.tag;
  const chips = [`<button class="tag-chip${allActive ? ' active' : ''}" type="button" data-tag="" aria-pressed="${allActive}">전체</button>`]
    .concat(list.map((tag) => {
      const active = state.tag === tag;
      return `<button class="tag-chip${active ? ' active' : ''}" type="button" data-tag="${escapeHTML(tag)}" aria-pressed="${active}"><span class="hash">#</span>${escapeHTML(tag)}</button>`;
    }));

  els.tagFilters.innerHTML = chips.join('');
}

function updateTypeCounts(week) {
  const planned = week.status === 'planned';
  const summary = planned ? 0 : 1;
  const videos = planned ? 0 : (week.videos || []).length;
  const sources = planned ? 0 : (week.translated_sources || []).length;
  const counts = { all: summary + videos + sources, summary, video: videos, source: sources };
  $$('[data-count]', els.typeTabs).forEach((element) => {
    element.textContent = counts[element.dataset.count] ?? 0;
  });
}

function setActiveType(type) {
  state.type = type;
  $$('[data-type]', els.typeTabs).forEach((button) => {
    const active = button.dataset.type === type;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

function resetFilters() {
  state.type = 'all';
  state.query = '';
  state.tag = null;
  state.mode = 'all';
  els.search.value = '';
  setActiveType('all');
  $$('[data-mode]', els.modeFilters).forEach((chip) => {
    const active = chip.dataset.mode === 'all';
    chip.classList.toggle('active', active);
    chip.setAttribute('aria-pressed', String(active));
  });
  renderContent();
}

function matchesSummary(week, query, tag) {
  const summary = week.ai_summary || {};
  const principleVideos = summary.principle_videos || [];
  if (tag && !(week.tags || []).includes(tag) && !principleVideos.some((video) => (video.tags || []).includes(tag))) {
    return false;
  }
  if (!query) return true;
  const haystack = [
    week.subtopic,
    ...(week.tags || []),
    ...(summary.core_principles || []),
    ...principleVideos.flatMap((video) => [video.title, video.title_ko, video.channel, ...(video.tags || [])]),
    ...(summary.common_mistakes || []),
    ...(summary.key_grips || []),
    ...(summary.transition_links || []).flatMap((link) => [link.from, link.to, link.note]),
    week.practice_program?.title,
    week.practice_program?.sparring_mission,
    week.action_guide?.start,
    ...(Array.isArray(week.action_guide?.steps) ? week.action_guide.steps.flatMap((x) => [x?.title, x?.text]) : []),
    ...(Array.isArray(week.action_guide?.reactions) ? week.action_guide.reactions.flatMap((x) => [x?.if, x?.then, x?.why]) : []),
    ...(Array.isArray(week.action_guide?.most_important) ? week.action_guide.most_important : [])
  ].join(' ').toLowerCase();
  return haystack.includes(query);
}

function matchesVideo(video, query, tag) {
  if (tag && !(video.tags || []).includes(tag)) return false;
  if (!query) return true;
  const haystack = [
    video.title,
    video.title_ko,
    video.channel,
    video.reason,
    ...(video.tags || []),
    ...(video.timestamps || []).flatMap((stamp) => [stamp.time, stamp.label])
  ].join(' ').toLowerCase();
  return haystack.includes(query);
}

function matchesSource(source, query, tag) {
  if (tag && !(source.tags || []).includes(tag)) return false;
  if (!query) return true;
  const translation = Array.isArray(source.translation_ko) ? source.translation_ko : [source.translation_ko];
  const haystack = [
    source.title,
    source.title_ko,
    source.source,
    source.author,
    ...(source.tags || []),
    ...translation,
    ...(source.key_comments || []).flatMap((comment) => [comment.label, comment.text])
  ].join(' ').toLowerCase();
  return haystack.includes(query);
}

function playVideo(card, start = 0, { seek = false } = {}) {
  const frame = card.querySelector('.video-frame');
  if (!frame) return;
  const id = card.dataset.videoId || '';
  if (!id || id.includes('PLACEHOLDER')) {
    toast('영상 ID가 아직 확정되지 않았습니다. PLACEHOLDER를 실제 YouTube ID로 바꿔 주세요.');
    return;
  }

  const seconds = Math.max(0, Math.floor(Number(start) || 0));
  const embedURL = `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0${seconds ? `&start=${seconds}` : ''}`;

  // 이미 재생 중이면 재생 버튼 재클릭은 무시하고, 타임스탬프 클릭만 새 시작 지점으로 이동시킨다.
  if (frame.classList.contains('is-playing')) {
    if (!seek) return;
    const current = frame.querySelector('iframe');
    if (!current) return;
    // 같은 타임스탬프를 다시 눌러도 확실히 그 지점부터 재생되도록 iframe을 새로 만들어 교체한다.
    const iframe = document.createElement('iframe');
    iframe.src = embedURL;
    iframe.title = current.title || card.dataset.videoTitle || 'YouTube 영상';
    iframe.allow = current.allow;
    iframe.allowFullscreen = true;
    iframe.loading = 'lazy';
    current.replaceWith(iframe);
    return;
  }

  const wrapper = document.createElement('div');
  wrapper.className = 'video-frame is-playing';
  const iframe = document.createElement('iframe');
  iframe.src = embedURL;
  iframe.title = card.dataset.videoTitle || 'YouTube 영상';
  iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
  iframe.allowFullscreen = true;
  iframe.loading = 'lazy';
  wrapper.appendChild(iframe);
  frame.replaceWith(wrapper);
}

function playShortVideo(button) {
  const id = button.dataset.videoId || '';
  if (!id || id.includes('PLACEHOLDER')) return;
  const wrapper = document.createElement('div');
  wrapper.className = 'short-player is-playing';
  const iframe = document.createElement('iframe');
  iframe.src = `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0`;
  iframe.title = button.dataset.videoTitle || 'YouTube 쇼츠';
  iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
  iframe.allowFullscreen = true;
  iframe.loading = 'lazy';
  wrapper.appendChild(iframe);
  button.replaceWith(wrapper);
}

function playPrincipleVideo(button) {
  const id = button.dataset.videoId || '';
  if (!id || id.includes('PLACEHOLDER')) {
    toast('영상 ID가 아직 확정되지 않았습니다. PLACEHOLDER를 실제 YouTube ID로 바꿔 주세요.');
    return;
  }

  const start = Math.max(0, Number(button.dataset.start) || 0);
  const wrapper = document.createElement('div');
  wrapper.className = 'principle-video is-playing';
  const iframe = document.createElement('iframe');
  iframe.src = `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0${start ? `&start=${start}` : ''}`;
  iframe.title = button.dataset.videoTitle || 'YouTube 영상';
  iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
  iframe.allowFullscreen = true;
  iframe.loading = 'lazy';
  wrapper.appendChild(iframe);
  button.replaceWith(wrapper);
}

function updateDrillProgressUI() {
  const boxes = $$('#summaryMount input[data-drill]');
  const done = boxes.filter((box) => box.checked).length;
  const total = boxes.length;
  const progress = total ? Math.round((done / total) * 100) : 0;
  const bar = $('#summaryMount .progress > span');
  if (bar) bar.style.width = `${progress}%`;
  const label = $('#summaryMount .progress-row b');
  if (label) label.textContent = `${done}/${total}`;
  boxes.forEach((box) => box.closest('.drill')?.classList.toggle('done', box.checked));
}

function readDrills() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE.drills) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch (error) {
    return {};
  }
}

function writeDrills(value) {
  try {
    localStorage.setItem(STORAGE.drills, JSON.stringify(value));
  } catch (error) {
    toast('브라우저 저장 공간을 사용할 수 없습니다.');
  }
}

function drillKey(week, drill) {
  return `${state.monthId}:${week.week_number}:${drill.id}`;
}

function sparringKey(week) {
  return `${state.monthId}:${week.week_number}`;
}

function readSparringEntry(week) {
  try {
    const store = JSON.parse(localStorage.getItem(STORAGE.sparring) || '{}');
    const entry = store && typeof store === 'object' && !Array.isArray(store) ? store[sparringKey(week)] || {} : {};
    return {
      attempts: Math.max(0, Math.floor(Number(entry.attempts) || 0)),
      note: typeof entry.note === 'string' ? entry.note : ''
    };
  } catch (error) {
    return { attempts: 0, note: '' };
  }
}

function writeSparringEntry(week, entry) {
  let store = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE.sparring) || '{}');
    store = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (error) {
    store = {};
  }
  store[sparringKey(week)] = entry;
  touchClock('sparring', sparringKey(week));
  try {
    localStorage.setItem(STORAGE.sparring, JSON.stringify(store));
  } catch (error) {
    toast('브라우저 저장 공간을 사용할 수 없습니다.');
  }
}

function updateSparringCount(action) {
  const week = getWeek();
  if (!week) return;
  const entry = readSparringEntry(week);
  const step = Number(action);
  const attempts = action === 'reset' ? 0 : Math.max(0, entry.attempts + (step < 0 ? -1 : 1));
  writeSparringEntry(week, { ...entry, attempts });
  const output = els.summaryMount.querySelector('[data-sparring-count]');
  if (output) output.textContent = String(attempts);
  setSparringSavedHint(action === 'reset' ? '초기화됨' : '저장됨');
}

function saveSparringNote(value) {
  const week = getWeek();
  if (!week) return;
  const entry = readSparringEntry(week);
  writeSparringEntry(week, { ...entry, note: String(value || '') });
  setSparringSavedHint('자동 저장됨');
}

function setSparringSavedHint(text) {
  const hint = els.summaryMount.querySelector('[data-sparring-saved]');
  if (!hint) return;
  hint.textContent = text;
  window.clearTimeout(setSparringSavedHint.timer);
  setSparringSavedHint.timer = window.setTimeout(() => {
    if (hint.isConnected) hint.textContent = '자동 저장';
  }, 1600);
}

function renderDiagnostic() {
  const profile = state.config.profile;
  const latest = state.diagnosticDraft || profile.latest_diagnostic || {};

  els.diagBelt.innerHTML = (state.config.belt_options || []).map((belt) => (
    `<option value="${escapeHTML(belt.id)}">${escapeHTML(belt.label)} (${escapeHTML(belt.ko)})</option>`
  )).join('');

  setSelectValue(els.diagBelt, latest.belt || String(profile.current_belt || 'white').toLowerCase());
  setSelectValue(els.diagStripes, String(latest.stripes ?? profile.current_stripes ?? 0));
  setSelectValue(els.diagForm.elements.gi, latest.gi_preference || profile.gi_preference || 'Gi');
  setSelectValue(els.diagForm.elements.style, latest.sparring_style || profile.sparring_style || '밸런스형');
  els.diagForm.elements.blocked.value = latest.blocked_area || '';
  els.diagForm.elements.notes.value = latest.notes || '';
}

function renderDiagnosticMeta() {
  const profile = state.config.profile;
  const diff = daysUntil(profile.next_diagnostic_date);
  els.diagNext.textContent = `마지막 진단 ${formatDateKo(profile.last_diagnostic_date)} · 다음 진단 ${formatDateKo(profile.next_diagnostic_date)} (${profile.diagnostic_interval_months}개월 주기)`;
  els.diagDday.textContent = ddayLabel(profile.next_diagnostic_date);
  els.diagDday.classList.toggle('due', diff !== null && diff <= 0);

  if (diff !== null && diff <= 0) {
    els.diagnosticNotice.hidden = false;
    els.noticeText.textContent = `3개월 진단 시기가 지났습니다 (${ddayLabel(profile.next_diagnostic_date)}). 다음 커리큘럼을 갱신하세요.`;
  } else {
    els.diagnosticNotice.hidden = true;
  }
}

function toggleDiagnostic(forceOpen) {
  const open = typeof forceOpen === 'boolean' ? forceOpen : els.diagFormWrap.hidden;
  els.diagFormWrap.hidden = !open;
  els.diagToggle.setAttribute('aria-expanded', String(open));
  els.diagToggle.textContent = open ? '진단 닫기' : '진단 열기';
  if (open) {
    setTimeout(() => {
      els.diagnosticPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 30);
  }
}

function saveDiagnostic(event) {
  event.preventDefault();
  const form = els.diagForm;
  const data = new FormData(form);
  const beltId = String(data.get('belt') || '');
  const belt = (state.config.belt_options || []).find((option) => option.id === beltId);
  const blocked = String(data.get('blocked') || '').trim();
  if (!blocked) {
    toast('막히는 영역을 한 줄이라도 적어 주세요.');
    form.elements.blocked.focus();
    return;
  }

  const profile = state.config.profile;
  const interval = Number(profile.diagnostic_interval_months) || 3;
  const date = todayKST();
  const nextDate = addMonths(date, interval);
  const diagnostic = {
    date,
    belt: beltId,
    belt_label: belt?.label || beltId,
    stripes: Number(data.get('stripes') || 0),
    gi_preference: String(data.get('gi') || 'Gi'),
    blocked_area: blocked,
    sparring_style: String(data.get('style') || '밸런스형'),
    notes: String(data.get('notes') || '').trim(),
    next_diagnostic_date: nextDate
  };

  state.diagnosticDraft = diagnostic;
  try {
    localStorage.setItem(STORAGE.diagnostic, JSON.stringify(diagnostic));
    touchClock('diagnostic', 'latest');
  } catch (error) {
    toast('진단은 화면에 저장됐지만 브라우저 저장소에는 기록하지 못했습니다.');
  }

  const nextConfig = JSON.parse(JSON.stringify(state.config));
  nextConfig.updated_at = new Date().toISOString();
  nextConfig.profile.current_belt = diagnostic.belt_label;
  nextConfig.profile.current_stripes = diagnostic.stripes;
  nextConfig.profile.last_diagnostic_date = diagnostic.date;
  nextConfig.profile.next_diagnostic_date = diagnostic.next_diagnostic_date;
  nextConfig.profile.gi_preference = diagnostic.gi_preference;
  nextConfig.profile.sparring_style = diagnostic.sparring_style;
  nextConfig.profile.latest_diagnostic = diagnostic;
  nextConfig.profile.diagnostic_history = Array.isArray(nextConfig.profile.diagnostic_history)
    ? nextConfig.profile.diagnostic_history
    : [];
  nextConfig.profile.diagnostic_history.unshift({
    date: diagnostic.date,
    belt: diagnostic.belt,
    stripes: diagnostic.stripes,
    gi_preference: diagnostic.gi_preference,
    blocked_area: diagnostic.blocked_area,
    sparring_style: diagnostic.sparring_style,
    notes: diagnostic.notes
  });
  nextConfig.profile.diagnostic_history = nextConfig.profile.diagnostic_history.slice(0, 6);

  state.nextConfig = nextConfig;
  state.config = nextConfig;

  renderHeader();
  renderStatus();
  renderDiagnosticMeta();
  renderDiagnosticResult();

  toast(`진단을 저장했습니다. 다음 진단은 ${formatDateKo(nextDate)}입니다.`);
}

function renderDiagnosticResult() {
  if (!state.nextConfig) return;
  const profile = state.nextConfig.profile;
  els.diagSavedAt.textContent = `${formatDateKo(profile.last_diagnostic_date)} 저장 · 다음 진단 ${formatDateKo(profile.next_diagnostic_date)}`;
  els.diagJson.textContent = JSON.stringify(state.nextConfig, null, 2);
  els.diagResult.hidden = false;
}

function downloadConfig() {
  if (!state.nextConfig) {
    toast('먼저 진단을 저장해 주세요.');
    return;
  }
  const blob = new Blob([`${JSON.stringify(state.nextConfig, null, 2)}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'config.json';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('data/config.json에 덮어쓸 config.json을 다운로드했습니다.');
}

function applyStoredDiagnostic() {
  let stored = null;
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE.diagnostic) || 'null');
  } catch (error) {
    return;
  }
  if (!stored || !stored.date) return;
  const profile = state.config.profile;
  if (profile.last_diagnostic_date && stored.date < profile.last_diagnostic_date) return;

  state.diagnosticDraft = stored;
  profile.current_belt = stored.belt_label || beltLabel(stored.belt);
  profile.current_stripes = Number(stored.stripes ?? profile.current_stripes);
  profile.last_diagnostic_date = stored.date;
  profile.next_diagnostic_date = stored.next_diagnostic_date || profile.next_diagnostic_date;
  profile.gi_preference = stored.gi_preference || profile.gi_preference;
  profile.sparring_style = stored.sparring_style || profile.sparring_style;
  profile.latest_diagnostic = stored;
}

function showError(error) {
  console.error(error);
  els.appError.hidden = false;
  const hint = window.location.protocol === 'file:'
    ? ' file://로 열면 fetch가 차단됩니다. 프로젝트 폴더에서 python -m http.server 8080을 실행한 뒤 http://localhost:8080으로 접속해 주세요.'
    : ' 잠시 후 새로고침하거나 data/ 폴더의 JSON 경로를 확인해 주세요.';
  els.appErrorText.textContent = `${error.message || error}${hint}`;
  els.updated.textContent = '데이터 로드 실패';
  els.countPill.textContent = '–';
  $$('.section', els.main).forEach((section) => { section.hidden = true; });
}

function toast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('show');
  window.clearTimeout(toast.timer);
  toast.timer = window.setTimeout(() => els.toast.classList.remove('show'), 2800);
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      fallbackCopy(text);
    }
    toast('클립보드에 복사했습니다.');
  } catch (error) {
    try {
      fallbackCopy(text);
      toast('클립보드에 복사했습니다.');
    } catch (fallbackError) {
      toast('복사하지 못했습니다. 미리보기에서 직접 선택해 주세요.');
    }
  }
}

function fallbackCopy(text) {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  const copied = document.execCommand('copy');
  textarea.remove();
  if (!copied) throw new Error('copy failed');
}

function getWeek() {
  if (!state.month) return null;
  return state.month.weeks.find((week) => week.week_number === state.weekNumber) || null;
}

function setSelectValue(select, value) {
  if (!select) return;
  const stringValue = String(value ?? '');
  const exists = Array.from(select.options).some((option) => option.value === stringValue);
  if (!exists) {
    const option = document.createElement('option');
    option.value = stringValue;
    option.textContent = stringValue;
    select.appendChild(option);
  }
  select.value = stringValue;
}

function beltShort(name) {
  const key = String(name || '').toLowerCase();
  return { white: 'W', blue: 'B', purple: 'P', brown: 'Br', black: 'K' }[key]
    || String(name || 'W').slice(0, 1).toUpperCase();
}

function beltLabel(name) {
  const key = String(name || '').toLowerCase();
  const found = (state.config?.belt_options || []).find((belt) => (
    belt.id === key || String(belt.label).toLowerCase() === key
  ));
  return found?.label || name || 'White';
}

function parseDateUTC(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return NaN;
  const [year, month, day] = String(value).split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

function todayKST() {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date()).split('-');
    return `${parts[0]}-${parts[1]}-${parts[2]}`;
  } catch (error) {
    const now = new Date();
    const local = new Date(now.getTime() + (9 * 60 * 60 * 1000));
    return local.toISOString().slice(0, 10);
  }
}

function daysUntil(value) {
  const target = parseDateUTC(value);
  const today = parseDateUTC(todayKST());
  if (Number.isNaN(target) || Number.isNaN(today)) return null;
  return Math.round((target - today) / 86400000);
}

function ddayLabel(value) {
  const diff = daysUntil(value);
  if (diff === null) return '–';
  if (diff === 0) return 'D-DAY';
  return diff > 0 ? `D-${diff}` : `D+${Math.abs(diff)}`;
}

function ddayText(value, noun = '목표') {
  const diff = daysUntil(value);
  if (diff === null) return '날짜 미정';
  if (diff === 0) return `오늘이 ${noun}일입니다`;
  return diff > 0 ? `${noun}까지 ${diff}일` : `${noun}일로부터 ${Math.abs(diff)}일 경과`;
}

function formatDateKo(value) {
  if (!value) return '–';
  const timestamp = parseDateUTC(value);
  if (Number.isNaN(timestamp)) return String(value);
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  }).format(new Date(timestamp));
}

function formatKST(value) {
  if (!value) return '날짜 미정';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const text = new Intl.DateTimeFormat('ko-KR', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(date);
  return `${text} KST`;
}

function addMonths(value, months) {
  const [year, month, day] = String(value).split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(target.getUTCDate()).padStart(2, '0')}`;
}

function formatPlaybackTime(value) {
  const total = Math.max(0, Number(value) || 0);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function parseTimestamp(value) {
  const parts = String(value || '0:00').split(':').map(Number);
  if (parts.length === 3) return (parts[0] * 3600) + (parts[1] * 60) + parts[2];
  if (parts.length === 2) return (parts[0] * 60) + parts[1];
  return parts[0] || 0;
}


/* ======================================================================
   Blue belt / Gi·No-Gi helpers, training tools, and device sync
   ====================================================================== */

function giPreferenceLabel(value) {
  const text = String(value || '').trim();
  if (/병행|both/i.test(text)) return '도복·노기 병행';
  if (/no[\s-]?gi|노기/i.test(text)) return '노기(No-Gi) 중심';
  return '도복(Gi) 중심';
}

function contentMode(item) {
  const explicit = String(item?.gi_mode || item?.mode || '').toLowerCase().replace(/[\s_-]/g, '');
  if (explicit === 'gi' || explicit === '도복') return 'gi';
  if (explicit === 'nogi' || explicit === '노기') return 'nogi';
  if (explicit === 'both' || explicit === '공통' || explicit === '병행') return 'both';
  const text = [
    item?.title, item?.title_ko, item?.detail, item?.reason,
    ...(Array.isArray(item?.tags) ? item.tags : [])
  ].filter(Boolean).join(' ');
  const nogi = /no[\s-]?gi|노기/i.test(text);
  const gi = /(^|[^\w-])gi\b|도복/i.test(text.replace(/no[\s-]?gi/ig, ' '));
  if (nogi && !gi) return 'nogi';
  if (gi && !nogi) return 'gi';
  return 'both';
}

function matchesMode(item) {
  if (state.mode === 'all') return true;
  const mode = contentMode(item);
  return mode === 'both' || mode === state.mode;
}

function modeBadge(mode) {
  const label = mode === 'gi' ? '도복' : mode === 'nogi' ? '노기' : '공통';
  return `<span class="mode-badge mode-${mode}">${label}</span>`;
}

function renderNogiAdaptation(week) {
  const adaptation = week.nogi_adaptation;
  if (!adaptation || typeof adaptation !== 'object') return '';
  if (state.mode === 'gi') return '';
  const swaps = (adaptation.grip_swaps || []).map((swap) => `
    <li class="swap-row">
      <span class="swap-gi"><b>도복</b>${escapeHTML(swap.gi)}</span>
      <span class="swap-arrow" aria-hidden="true">→</span>
      <span class="swap-nogi"><b>노기</b>${escapeHTML(swap.nogi)}</span>
    </li>`).join('');
  const tips = (adaptation.tips || []).map((tip) => `<li>${escapeHTML(tip)}</li>`).join('');
  const v = adaptation.video && adaptation.video.video_id ? adaptation.video : null;
  const vStart = v ? Math.max(0, Number(v.start) || 0) : 0;
  const vTime = v ? formatPlaybackTime(vStart) : '';
  const vTitle = v ? (v.title_ko || v.title || '노기 참고 영상') : '';
  const vUrl = v ? (v.is_short || String(v.url || '').includes('/shorts/') ? 'https://www.youtube.com/shorts/' + encodeURIComponent(v.video_id) : youtubeWatchURL(v.video_id, vStart)) : '';
  const videoBlock = v ? `<div class="concept-clip">
    <button class="principle-video" type="button" data-principle-play data-video-id="${escapeHTML(v.video_id)}" data-video-title="${escapeHTML(vTitle)}" data-start="${vStart}" aria-label="${escapeHTML(vTitle)} ${vTime}부터 재생">
      <img class="principle-thumb" src="https://i.ytimg.com/vi/${encodeURIComponent(v.video_id)}/hqdefault.jpg" alt="" loading="lazy" onerror="this.classList.add('is-broken')">
      <span class="principle-video-copy">
        <b>노기 영상 · 이 영상 ${vTime}부터</b>
        <small>${escapeHTML(v.channel || 'YouTube')} · ${escapeHTML(vTitle)}</small>
      </span>
      <span class="principle-play" aria-hidden="true">▶</span>
    </button>
    <a class="principle-yt-link" href="${escapeHTML(vUrl)}" target="_blank" rel="noopener noreferrer">YouTube에서 ${vTime}부터 열기 ↗</a>
  </div>` : '';
  return `<div class="summary-block nogi-block">
    <h3>노기(No-Gi) 적용 <span class="mode-badge mode-nogi">노기</span></h3>
    ${adaptation.summary ? `<p class="nogi-summary">${escapeHTML(adaptation.summary)}</p>` : ''}
    ${videoBlock}
    ${swaps ? `<ul class="swap-list">${swaps}</ul>` : ''}
    ${adaptation.reaction_changes ? `<p class="concept-feel"><b>상대 반응 변화</b> ${escapeHTML(adaptation.reaction_changes)}</p>` : ''}
    ${adaptation.stays_same ? `<p class="concept-steps"><b>변하지 않는 원리</b> ${escapeHTML(adaptation.stays_same)}</p>` : ''}
    ${tips ? `<ul class="nogi-tips">${tips}</ul>` : ''}
  </div>`;
}

/* ---------- 1분 매트 브리핑 ---------- */

function renderCompactBriefing(briefing, mission) {
  const items = [
    ['오늘 기억할 느낌', briefing.body_cue],
    ['피할 실수', briefing.avoid_mistake],
    ['스파링 미션', mission],
    ...(!briefing.mental_image ? [['머릿속 그림', briefing.mental_picture]] : []),
    ['도복·노기 차이', briefing.entry_note]
  ].filter((item) => item[1]);
  const mi = briefing.mental_image && typeof briefing.mental_image === 'object' ? briefing.mental_image : null;
  const miHTML = mi ? '<div class="briefing-mental"><b>머릿속 이미지 (쇼츠 기준)</b>' +
    (mi.short_explains ? '<p><strong>쇼츠 내용</strong> ' + escapeHTML(mi.short_explains) + '</p>' : '') +
    (mi.hold_picture ? '<p><strong>머릿속에 담을 그림</strong> ' + escapeHTML(mi.hold_picture) + '</p>' : '') +
    (mi.watch_points ? '<p><strong>집중해서 볼 포인트</strong> ' + escapeHTML(mi.watch_points) + '</p>' : '') +
    '</div>' : '';
  return '<ol class="briefing-list briefing-compact">' + items.map((item, index) =>
    '<li><span class="briefing-num">' + (index + 1) + '</span><div><b>' + item[0] + '</b><p>' + escapeHTML(item[1]) + '</p></div></li>'
  ).join('') + '</ol>' + miHTML;
}

function renderBriefing(week) {
  if (!week || week.status === 'planned') {
    els.briefingSection.hidden = true;
    return;
  }
  const briefing = week.mat_briefing || {};
  const grips = week.ai_summary?.key_grips || [];
  const entryGi = briefing.entry_gi || grips[0] || week.subtopic;
  const entryNogi = briefing.entry_nogi || week.nogi_adaptation?.grip_swaps?.[0]?.nogi || '언더훅과 손목 컨트롤로 같은 진입을 만든다';
  const detail = briefing.key_detail || week.ai_summary?.core_principles?.[0] || '';
  const mission = briefing.sparring_cue || week.practice_program?.sparring_mission || '';
  const compactBriefing = Boolean(briefing.body_cue && briefing.avoid_mistake);
  let open = true;
  try {
    const saved = localStorage.getItem(STORAGE.briefing);
    if (saved === '0') open = false;
  } catch (error) { /* ignore */ }

  const showGi = state.mode !== 'nogi';
  const showNogi = state.mode !== 'gi';
  els.briefingMount.innerHTML = `
    <div class="briefing-card">
      <button class="briefing-toggle" type="button" data-briefing-toggle aria-expanded="${open}" aria-controls="briefingBody">
        <span class="briefing-title">
          <span class="eyebrow">도장 가기 전 · 1분 매트 브리핑</span>
          <strong id="briefingHeading">${escapeHTML(week.label)} · ${escapeHTML(week.subtopic)}</strong>
        </span>
        <span class="briefing-chev" aria-hidden="true">⌄</span>
      </button>
      <div class="briefing-body" id="briefingBody" ${open ? '' : 'hidden'}>
        ${briefing.goal ? `<div class="briefing-goal"><b>이번 주 한 줄 목표</b><p>${escapeHTML(briefing.goal)}</p></div>` : ''}
        ${compactBriefing ? renderCompactBriefing(briefing, mission) : `
        ${briefing.mental_picture ? `<div class="briefing-mental"><b>머릿속 그림 (시작 → 이동 → 끝)</b><p>${escapeHTML(briefing.mental_picture)}</p></div>` : ''}
        ${Array.isArray(briefing.flow_steps) && briefing.flow_steps.length ? `<div class="briefing-flow">
          <b>동작 흐름 3단계</b>
          <ol class="briefing-flow-list">${briefing.flow_steps.map((s) => `<li>${escapeHTML(s)}</li>`).join('')}</ol>
        </div>` : ''}
        <ol class="briefing-list">
          <li>
            <span class="briefing-num">1</span>
            <div><b>진입 · 그립</b>
              ${showGi ? `<p><span class="mode-badge mode-gi">도복</span> ${escapeHTML(entryGi)}</p>` : ''}
              ${showNogi ? `<p><span class="mode-badge mode-nogi">노기</span> ${escapeHTML(entryNogi)}</p>` : ''}
            </div>
          </li>
          <li><span class="briefing-num">2</span><div><b>핵심 디테일</b><p>${escapeHTML(detail)}</p></div></li>
          <li><span class="briefing-num">3</span><div><b>오늘 스파링 미션</b><p>${escapeHTML(mission)}</p></div></li>
        </ol>
`}
        ${Array.isArray(briefing.shorts) && briefing.shorts.length ? `<div class="briefing-shorts">
          <div class="briefing-shorts-head">
            <b>브리핑 쇼츠 · 동작 그림 바로 보기</b>
            <span>짧은 영상으로 자세와 각도를 먼저 눈에 익히세요.</span>
          </div>
          <div class="briefing-shorts-grid">
            ${briefing.shorts.map((s) => {
              const sid = String(s.video_id || '');
              const stitle = s.title_ko || s.title || 'YouTube 쇼츠';
              const surl = s.url || (sid ? `https://www.youtube.com/shorts/${encodeURIComponent(sid)}` : '');
              const sthumb = sid ? `<img class="short-thumb" src="https://i.ytimg.com/vi/${encodeURIComponent(sid)}/hqdefault.jpg" alt="" loading="lazy" onerror="this.classList.add('is-broken')">` : '';
              const sMember = Boolean(s.is_membership);
              return `<div class="short-card">
                ${sMember
                  ? `<a class="short-player is-member" href="${escapeHTML(surl)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHTML(stitle)} 회원 전용 쇼츠 YouTube에서 열기">
                      ${sthumb}
                      <span class="short-play-badge">회원 전용 ↗</span>
                      ${s.duration ? `<span class="short-dur">${escapeHTML(s.duration)}</span>` : ''}
                    </a>`
                  : `<button class="short-player" type="button" data-short-play data-video-id="${escapeHTML(sid)}" data-video-title="${escapeHTML(stitle)}" data-start="0" aria-label="${escapeHTML(stitle)} 쇼츠 재생">
                      ${sthumb}
                      <span class="short-play-badge">▶ 쇼츠 재생</span>
                      ${s.duration ? `<span class="short-dur">${escapeHTML(s.duration)}</span>` : ''}
                    </button>`}
                <div class="short-body">
                  <div class="short-meta">
                    ${sMember ? '<span class="member-badge">회원 전용</span>' : '<span class="short-tag">Shorts</span>'}
                    <span>${escapeHTML(s.channel || 'YouTube')}</span>
                  </div>
                  <strong>${escapeHTML(stitle)}</strong>
                  ${s.cue ? `<p>${escapeHTML(s.cue)}</p>` : ''}
                  ${surl ? `<a class="short-yt-link" href="${escapeHTML(surl)}" target="_blank" rel="noopener noreferrer">YouTube 쇼츠로 열기 ↗</a>` : ''}
                </div>
              </div>`;
            }).join('')}
          </div>
        </div>` : ''}
        ${briefing.membership_assignment && briefing.membership_assignment.url ? `<div class="briefing-member-task">
          <div class="briefing-member-head">
            <span class="member-badge">회원 전용</span>
            <b>이번 주 멤버십 시청 과제 · ${escapeHTML(briefing.membership_assignment.channel || '김관장박사장')}</b>
            ${briefing.membership_assignment.exact_match === false ? '<span class="member-match-note">인접 연관 강의</span>' : ''}
          </div>
          <p class="briefing-member-title">${escapeHTML(briefing.membership_assignment.title || '')}</p>
          ${briefing.membership_assignment.watch_focus ? `<p class="briefing-member-focus"><b>볼 포인트</b> ${escapeHTML(briefing.membership_assignment.watch_focus)}</p>` : ''}
          <a class="briefing-member-btn" href="${escapeHTML(briefing.membership_assignment.url)}" target="_blank" rel="noopener noreferrer">YouTube 앱에서 회원 전용 강의 열기 ↗</a>
        </div>` : ''}
      </div>
    </div>`;
  els.briefingSection.hidden = false;
}

/* ---------- 드릴 인터벌 타이머 ---------- */

const timer = {
  work: 180,
  rest: 30,
  rounds: 4,
  round: 1,
  phase: 'work',
  remaining: 180,
  running: false,
  endsAt: 0,
  handle: null,
  sound: true,
  audio: null
};

function timerHTML() {
  return `<div class="drill-timer" id="drillTimer">
    <div class="timer-head">
      <span class="eyebrow">드릴 인터벌 타이머</span>
      <button class="timer-sound" type="button" data-timer-sound aria-pressed="${timer.sound}">${timer.sound ? '🔔 소리 켜짐' : '🔕 소리 꺼짐'}</button>
    </div>
    <div class="timer-presets" role="group" aria-label="타이머 프리셋">
      <button type="button" class="timer-preset" data-timer-preset="180,30,4">3분 / 30초 드릴</button>
      <button type="button" class="timer-preset" data-timer-preset="120,20,4">2분 / 20초 솔로</button>
      <button type="button" class="timer-preset" data-timer-preset="300,60,5">5분 / 1분 스파링</button>
    </div>
    <div class="timer-inputs">
      <label>운동(초)<input type="number" min="5" max="3600" inputmode="numeric" data-timer-field="work" value="${timer.work}"></label>
      <label>휴식(초)<input type="number" min="0" max="1800" inputmode="numeric" data-timer-field="rest" value="${timer.rest}"></label>
      <label>라운드<input type="number" min="1" max="30" inputmode="numeric" data-timer-field="rounds" value="${timer.rounds}"></label>
    </div>
    <div class="timer-display ${timer.phase}" data-timer-display>
      <span class="timer-phase" data-timer-phase>${timerPhaseLabel()}</span>
      <span class="timer-time" data-timer-time>${formatTimer(timer.remaining)}</span>
      <span class="timer-round" data-timer-round>라운드 ${timer.round} / ${timer.rounds}</span>
    </div>
    <div class="timer-controls">
      <button class="btn primary" type="button" data-timer-toggle>${timer.running ? '일시정지' : '시작'}</button>
      <button class="btn" type="button" data-timer-reset>리셋</button>
    </div>
  </div>`;
}

function timerPhaseLabel() {
  if (timer.phase === 'done') return '완료';
  return timer.phase === 'rest' ? '휴식' : '운동';
}

function formatTimer(seconds) {
  const total = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function paintTimer() {
  const root = $('#drillTimer');
  if (!root) return;
  const display = root.querySelector('[data-timer-display]');
  display.classList.toggle('rest', timer.phase === 'rest');
  display.classList.toggle('done', timer.phase === 'done');
  root.querySelector('[data-timer-phase]').textContent = timerPhaseLabel();
  root.querySelector('[data-timer-time]').textContent = formatTimer(timer.remaining);
  root.querySelector('[data-timer-round]').textContent = `라운드 ${Math.min(timer.round, timer.rounds)} / ${timer.rounds}`;
  root.querySelector('[data-timer-toggle]').textContent = timer.running ? '일시정지' : '시작';
  const sound = root.querySelector('[data-timer-sound]');
  sound.textContent = timer.sound ? '🔔 소리 켜짐' : '🔕 소리 꺼짐';
  sound.setAttribute('aria-pressed', String(timer.sound));
  root.querySelector('[data-timer-field="work"]').value = String(timer.work);
  root.querySelector('[data-timer-field="rest"]').value = String(timer.rest);
  root.querySelector('[data-timer-field="rounds"]').value = String(timer.rounds);
}

function beep(kind) {
  if (!timer.sound) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!timer.audio) timer.audio = new Ctx();
    if (timer.audio.state === 'suspended') timer.audio.resume();
    const now = timer.audio.currentTime;
    const notes = kind === 'done' ? [660, 880, 990] : kind === 'rest' ? [520] : [780];
    notes.forEach((freq, index) => {
      const osc = timer.audio.createOscillator();
      const gain = timer.audio.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = now + index * 0.18;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
      osc.connect(gain).connect(timer.audio.destination);
      osc.start(start);
      osc.stop(start + 0.18);
    });
  } catch (error) { /* audio unavailable */ }
}

function timerTick() {
  if (!timer.running) return;
  const left = (timer.endsAt - Date.now()) / 1000;
  if (left > 0) {
    timer.remaining = left;
    paintTimer();
    return;
  }
  advanceTimer();
}

function advanceTimer() {
  if (timer.phase === 'work' && timer.rest > 0) {
    timer.phase = 'rest';
    timer.remaining = timer.rest;
    beep('rest');
  } else if (timer.round < timer.rounds) {
    timer.round += 1;
    timer.phase = 'work';
    timer.remaining = timer.work;
    beep('work');
  } else {
    timer.running = false;
    timer.phase = 'done';
    timer.remaining = 0;
    window.clearInterval(timer.handle);
    timer.handle = null;
    beep('done');
    paintTimer();
    return;
  }
  timer.endsAt = Date.now() + timer.remaining * 1000;
  paintTimer();
}

function startTimer() {
  if (timer.phase === 'done') resetTimer();
  timer.running = true;
  timer.endsAt = Date.now() + timer.remaining * 1000;
  window.clearInterval(timer.handle);
  timer.handle = window.setInterval(timerTick, 250);
  // 사용자 제스처 안에서 오디오 컨텍스트를 깨워 둔다.
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx && !timer.audio) timer.audio = new Ctx();
    if (timer.audio?.state === 'suspended') timer.audio.resume();
  } catch (error) { /* ignore */ }
  paintTimer();
}

function pauseTimer() {
  if (timer.running) timer.remaining = Math.max(0, (timer.endsAt - Date.now()) / 1000);
  timer.running = false;
  window.clearInterval(timer.handle);
  timer.handle = null;
  paintTimer();
}

function resetTimer() {
  timer.running = false;
  window.clearInterval(timer.handle);
  timer.handle = null;
  timer.round = 1;
  timer.phase = 'work';
  timer.remaining = timer.work;
  paintTimer();
}

/* ---------- 스파링 로그 ---------- */

function readLogs() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE.sparringLogs) || '[]');
    return Array.isArray(value) ? value.filter((item) => item && item.id) : [];
  } catch (error) {
    return [];
  }
}

function writeLogs(logs) {
  try {
    localStorage.setItem(STORAGE.sparringLogs, JSON.stringify(logs));
  } catch (error) {
    toast('브라우저 저장 공간을 사용할 수 없습니다.');
  }
}

function liveLogs() {
  return readLogs().filter((item) => !item.deleted).sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.created || 0) - (a.created || 0));
}

function renderSparringLogs() {
  if (!els.sparringLogMount) return;
  const logs = liveLogs();
  const attempts = logs.reduce((sum, item) => sum + (Number(item.attempts) || 0), 0);
  const successes = logs.reduce((sum, item) => sum + (Number(item.successes) || 0), 0);
  const rate = attempts ? Math.round((successes / attempts) * 100) : 0;
  const byMode = (mode) => {
    const subset = logs.filter((item) => item.mode === mode);
    const a = subset.reduce((sum, item) => sum + (Number(item.attempts) || 0), 0);
    const s = subset.reduce((sum, item) => sum + (Number(item.successes) || 0), 0);
    return a ? `${Math.round((s / a) * 100)}%` : '–';
  };
  const rows = logs.slice(0, 8).map((item) => `
    <li class="log-item">
      <div class="log-top">
        <span>${escapeHTML(item.date)}</span>
        ${modeBadge(item.mode === 'nogi' ? 'nogi' : 'gi')}
        <b>${Number(item.successes) || 0} / ${Number(item.attempts) || 0} 성공</b>
        <button class="log-delete" type="button" data-log-delete="${escapeHTML(item.id)}" aria-label="이 로그 삭제">삭제</button>
      </div>
      ${item.stuck ? `<p>${escapeHTML(item.stuck)}</p>` : ''}
    </li>`).join('');

  els.sparringLogMount.innerHTML = `
    <div class="log-card">
      <form class="log-form" id="sparringLogForm">
        <div class="log-fields">
          <label class="field"><span>날짜</span><input type="date" name="date" value="${todayKST()}" required></label>
          <div class="field"><span>복장</span>
            <div class="seg" role="group" aria-label="도복 또는 노기">
              <label><input type="radio" name="mode" value="gi" checked><span>도복</span></label>
              <label><input type="radio" name="mode" value="nogi"><span>노기</span></label>
            </div>
          </div>
          <label class="field"><span>시도</span><input type="number" name="attempts" min="0" max="999" inputmode="numeric" value="0" required></label>
          <label class="field"><span>성공</span><input type="number" name="successes" min="0" max="999" inputmode="numeric" value="0" required></label>
        </div>
        <label class="field"><span>가장 막힌 지점 (한 줄)</span><input type="text" name="stuck" maxlength="160" placeholder="예: 노기에서 언더훅을 뺏기고 니 실드가 다시 섰다"></label>
        <button class="btn primary" type="submit">로그 저장</button>
      </form>
      <div class="log-stats">
        <div><span>전체 성공률</span><b>${logs.length ? `${rate}%` : '–'}</b><small>${successes} / ${attempts}</small></div>
        <div><span>도복</span><b>${byMode('gi')}</b></div>
        <div><span>노기</span><b>${byMode('nogi')}</b></div>
        <div><span>기록</span><b>${logs.length}</b><small>회</small></div>
      </div>
      ${rows ? `<ul class="log-list">${rows}</ul>` : '<p class="log-empty">아직 기록이 없습니다. 스파링이 끝나면 30초만 남겨 보세요.</p>'}
    </div>`;
}

function saveSparringLog(form) {
  const data = new FormData(form);
  const attempts = Math.max(0, Math.floor(Number(data.get('attempts')) || 0));
  const successes = Math.max(0, Math.floor(Number(data.get('successes')) || 0));
  if (successes > attempts) {
    toast('성공 횟수는 시도 횟수보다 클 수 없습니다.');
    return;
  }
  const logs = readLogs();
  const id = `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  logs.push({
    id,
    date: String(data.get('date') || todayKST()),
    mode: data.get('mode') === 'nogi' ? 'nogi' : 'gi',
    attempts,
    successes,
    stuck: String(data.get('stuck') || '').trim(),
    created: Date.now()
  });
  writeLogs(logs);
  touchClock('logs', id);
  renderSparringLogs();
  toast('스파링 로그를 저장했습니다.');
}

function deleteSparringLog(id) {
  const logs = readLogs().map((item) => (item.id === id ? { ...item, deleted: true } : item));
  writeLogs(logs);
  touchClock('logs', id);
  renderSparringLogs();
}

function fillBlockedFromLogs() {
  const stuck = liveLogs().filter((item) => item.stuck).slice(0, 5);
  const field = els.diagForm.elements.blocked;
  if (!stuck.length) {
    toast('아직 막힌 지점이 적힌 스파링 로그가 없습니다.');
    return;
  }
  const lines = stuck.map((item) => `${item.date} (${item.mode === 'nogi' ? '노기' : '도복'}): ${item.stuck}`);
  field.value = lines.join('\n');
  field.focus();
  toast('최근 막힘 로그를 불러왔습니다.');
}

/* ---------- 월말 셀프 테스트 ---------- */

function readSelfTest() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE.selftest) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch (error) {
    return {};
  }
}

function selfTestKey(id) {
  return `${state.monthId}:${id}`;
}

const previousMonthCache = new Map();

function weakKey(monthId, id) {
  return monthId + ':' + id + '#weak';
}

function previousMonthMeta(monthId) {
  const months = (state.monthIndex?.months || []).map((m) => m.id).filter(Boolean).sort();
  const earlier = months.filter((id) => id < monthId);
  return earlier.length ? earlier[earlier.length - 1] : null;
}

async function ensurePreviousMonthLoaded() {
  const prevId = previousMonthMeta(state.monthId);
  if (!prevId || previousMonthCache.has(prevId)) return;
  const meta = (state.monthIndex?.months || []).find((m) => m.id === prevId);
  if (!meta?.file) return;
  try {
    previousMonthCache.set(prevId, await fetchJSON(meta.file));
    renderContent();
  } catch (error) {
    previousMonthCache.set(prevId, null);
  }
}

function tokensOf(text) {
  return String(text || '').toLowerCase().replace(/[^0-9a-z가-힣]+/g, ' ').split(' ').filter((w) => w.length >= 2);
}

function overlapScore(a, b) {
  const left = new Set(tokensOf(a));
  let score = 0;
  for (const word of new Set(tokensOf(b))) if (left.has(word)) score += 1;
  return score;
}

function bestMatch(criterion, items, textOf) {
  let best = null;
  let bestScore = 0;
  for (const item of items || []) {
    const score = overlapScore(criterion, textOf(item));
    if (score > bestScore) { best = item; bestScore = score; }
  }
  return bestScore > 0 ? best : null;
}

function previousWeakItems() {
  const prevId = previousMonthMeta(state.monthId);
  const prev = prevId ? previousMonthCache.get(prevId) : null;
  if (!prevId || !prev?.self_test?.criteria) return { prevId, prev, items: [] };
  const store = readSelfTest();
  const items = prev.self_test.criteria.filter((c) => store[weakKey(prevId, c.id)] === true && store[prevId + ':' + c.id] !== true);
  return { prevId, prev, items };
}

function clipText(text, max) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  return value.length > max ? value.slice(0, max - 1) + '…' : value;
}

function renderWeakPointBlock(week) {
  const { prevId, prev, items } = previousWeakItems();
  if (!prevId || !items.length) return '';
  const prevLabel = (state.monthIndex?.months || []).find((m) => m.id === prevId)?.label || prevId;
  const technique = prev.technique?.name_ko || '';
  const weeks = (prev.weeks || []).filter((w) => w.status !== 'planned');
  const drills = weeks.flatMap((w) => (w.practice_program?.drills || []).map((d) => ({ ...d, week_number: w.week_number })));
  const steps = weeks.flatMap((w) => (w.action_guide?.steps || []).map((st) => ({ ...st, week_number: w.week_number })));
  const weekNo = Number(week?.week_number) || 1;
  const rows = items.map((item, index) => {
    const drill = bestMatch(item.text, drills, (d) => (d.title || '') + ' ' + (d.detail || ''));
    const step = bestMatch(item.text, steps, (st) => (st.title || '') + ' ' + (st.text || ''));
    const source = drill
      ? prevLabel + ' ' + drill.week_number + '주차 드릴 · ' + drill.title
      : (step ? prevLabel + ' ' + step.week_number + '주차 단계 · ' + (step.title || '동작') : '');
    const detail = drill ? drill.detail : (step ? step.text : '');
    const minutes = 5 + (index % 2) * 5;
    if (weekNo !== 4) {
      return '<li><b>' + escapeHTML(item.text) + '</b>' + (source ? '<small>보충: ' + escapeHTML(source) + ' · ' + minutes + '분</small>' : '<small>지난달 동작 순서를 천천히 ' + minutes + '분 복습</small>') + '</li>';
    }
    return '<li class="weak-item"><b>' + escapeHTML(item.text) + '</b>'
      + (source ? '<p><span>지난달 연습</span> ' + escapeHTML(source) + (detail ? ' — ' + escapeHTML(clipText(detail, 180)) : '') + '</p>' : '')
      + '<p><span>추가 ' + minutes + '분</span> 파트너와 저항 없이 이 기준의 동작을 5회 반복하고, 마지막 2회는 가벼운 저항에서 같은 순서가 유지되는지 확인하세요.</p></li>';
  }).join('');
  if (weekNo !== 4) {
    return '<details class="weak-note"><summary>지난달 약점 보충 · ' + items.length + '개</summary><ul>' + rows + '</ul></details>';
  }
  return '<section class="weak-block" aria-label="지난달 약점 보충"><div class="weak-head"><span class="eyebrow">지난달 약점 보충</span><b>' + escapeHTML(prevLabel + (technique ? ' · ' + technique : '')) + '에서 약함·실패로 표시한 기준</b></div><ol>' + rows + '</ol></section>';
}

function renderSelfTest() {
  const test = state.month?.self_test;
  if (!test || !Array.isArray(test.criteria) || !test.criteria.length) {
    els.selfTestSection.hidden = true;
    return;
  }
  const store = readSelfTest();
  const done = test.criteria.filter((item) => store[selfTestKey(item.id)] === true).length;
  const weakCount = test.criteria.filter((item) => store[weakKey(state.monthId, item.id)] === true && store[selfTestKey(item.id)] !== true).length;
  const items = test.criteria.map((item) => {
    const checked = store[selfTestKey(item.id)] === true;
    const weak = !checked && store[weakKey(state.monthId, item.id)] === true;
    const mode = item.mode === 'gi' ? 'gi' : item.mode === 'nogi' ? 'nogi' : 'both';
    return `<li class="drill${checked ? ' done' : ''}${weak ? ' weak' : ''}">
      <label>
        <input type="checkbox" data-selftest="${escapeHTML(item.id)}" ${checked ? 'checked' : ''}>
        <span><b class="selftest-text">${modeBadge(mode)} ${escapeHTML(item.text)}</b></span>
      </label>
      <button class="selftest-weak${weak ? ' active' : ''}" type="button" data-selftest-weak="${escapeHTML(item.id)}" aria-pressed="${weak ? 'true' : 'false'}">${weak ? '약함·실패 표시됨' : '약함·실패'}</button>
    </li>`;
  }).join('');
  els.selfTestMount.innerHTML = `
    <div class="selftest-card">
      <div class="section-head selftest-head">
        <div>
          <span class="eyebrow">월말 셀프 테스트</span>
          <h2 id="selfTestHeading">${escapeHTML(test.title || '블루벨트 통과 기준')}</h2>
        </div>
        <span class="right" data-selftest-count>${done} / ${test.criteria.length}${weakCount ? ' · 약함 ' + weakCount : ''}</span>
      </div>
      <div class="mini-progress" aria-hidden="true"><span style="width:${Math.round((done / test.criteria.length) * 100)}%"></span></div>
      <ul class="drill-list">${items}</ul>
      <p class="selftest-note">체크는 통과입니다. 아직 안 되는 기준은 <b>약함·실패</b>를 눌러 표시하세요. 다음 달 연습 드릴에 보충으로 이어집니다.</p>
    </div>`;
  els.selfTestSection.hidden = false;
}

/* ---------- helper events ---------- */

function bindHelperEvents() {
  els.summaryMount.addEventListener('click', (event) => {
    const preset = event.target.closest('[data-timer-preset]');
    if (preset) {
      const [work, rest, rounds] = preset.dataset.timerPreset.split(',').map(Number);
      timer.work = work;
      timer.rest = rest;
      timer.rounds = rounds;
      resetTimer();
      return;
    }
    if (event.target.closest('[data-timer-toggle]')) {
      if (timer.running) pauseTimer();
      else startTimer();
      return;
    }
    if (event.target.closest('[data-timer-reset]')) {
      resetTimer();
      return;
    }
    if (event.target.closest('[data-timer-sound]')) {
      timer.sound = !timer.sound;
      paintTimer();
    }
  });

  els.summaryMount.addEventListener('change', (event) => {
    const field = event.target.closest('[data-timer-field]');
    if (!field) return;
    const value = Math.max(field.dataset.timerField === 'rest' ? 0 : 1, Math.floor(Number(field.value) || 0));
    timer[field.dataset.timerField] = field.dataset.timerField === 'rounds' ? Math.min(30, Math.max(1, value)) : value;
    if (field.dataset.timerField === 'work' && timer.work < 5) timer.work = 5;
    resetTimer();
  });

  els.sparringLogMount.addEventListener('submit', (event) => {
    if (event.target.id !== 'sparringLogForm') return;
    event.preventDefault();
    saveSparringLog(event.target);
  });
  els.sparringLogMount.addEventListener('click', (event) => {
    const button = event.target.closest('[data-log-delete]');
    if (button) deleteSparringLog(button.dataset.logDelete);
  });

  els.selfTestMount.addEventListener('change', (event) => {
    const input = event.target.closest('input[data-selftest]');
    if (!input) return;
    const store = readSelfTest();
    const key = selfTestKey(input.dataset.selftest);
    store[key] = input.checked;
    const weak = weakKey(state.monthId, input.dataset.selftest);
    if (input.checked && store[weak]) {
      delete store[weak];
      touchClock('selftest', weak);
    }
    try { localStorage.setItem(STORAGE.selftest, JSON.stringify(store)); } catch (error) { toast('저장하지 못했습니다.'); }
    touchClock('selftest', key);
    renderSelfTest();
    renderContent();
  });

  els.selfTestMount.addEventListener('click', (event) => {
    const button = event.target.closest('[data-selftest-weak]');
    if (!button) return;
    const store = readSelfTest();
    const id = button.dataset.selftestWeak;
    const key = selfTestKey(id);
    const weak = weakKey(state.monthId, id);
    const next = !(store[weak] === true && store[key] !== true);
    if (next) {
      store[weak] = true;
      store[key] = false;
      touchClock('selftest', key);
    } else {
      delete store[weak];
    }
    try { localStorage.setItem(STORAGE.selftest, JSON.stringify(store)); } catch (error) { toast('저장하지 못했습니다.'); }
    touchClock('selftest', weak);
    renderSelfTest();
    renderContent();
  });

  els.fillBlockedFromLogs?.addEventListener('click', fillBlockedFromLogs);
}

/* ---------- 동기화 ---------- */

const syncState = { pushTimer: null, busy: false, applying: false };

/* ---------- 내 학습 채널 ---------- */

function learningURL(value) {
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch (error) {
    return '';
  }
}

function learningLink(url, label, primary = false, extra = '') {
  const safe = learningURL(url);
  if (!safe) return '';
  return `<a class="btn${primary ? ' primary' : ''}" href="${escapeHTML(safe)}" target="_blank" rel="noopener noreferrer" ${extra}>${escapeHTML(label)} ↗</a>`;
}

function learningChannelList(value) {
  return Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') : [];
}

function learningSearchQuery(channel) {
  const technique = state.month?.technique || {};
  const meta = state.monthIndex?.months?.find((month) => month.id === state.monthId) || {};
  const ko = String(technique.name_ko || meta.technique_ko || '');
  const en = String(technique.name_en || meta.technique_en || '');
  const clean = (value) => value.split(/\s*[&|]\s*/)[0].replace(/\([^)]*\)/g, '').trim();
  if (channel.language === 'ko') {
    const query = clean(ko).replace(/^(도복|노기|no[\s-]?gi|gi)\s+/i, '').replace(/\s+패스$/, '').trim();
    return query || ko || technique.category || '주짓수';
  }
  return clean(en).replace(/^(no[\s-]?gi|gi)\s+/i, '').trim() || en || ko || 'BJJ';
}

function cleanMembershipNotes(value) {
  const entries = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  Object.entries(value).forEach(([key, item]) => {
    if (!item || typeof item !== 'object' || !/^[\w-]+$/.test(key) || ['__proto__', 'constructor', 'prototype'].includes(key)) return;
    if (item.deleted) {
      entries.push([key, { id: key, deleted: true }]);
      return;
    }
    const memo = typeof item.memo === 'string' ? item.memo.slice(0, 2000) : '';
    const url = learningURL(item.url);
    if (!memo.trim() && !url) return;
    entries.push([key, {
      id: key,
      channel_id: String(item.channel_id || ''),
      month_id: String(item.month_id || ''),
      technique: String(item.technique || ''),
      memo,
      url,
      created: Number(item.created) || 0
    }]);
  });
  return Object.fromEntries(entries);
}

function readMembershipNotes() {
  return cleanMembershipNotes(readJSONStore(STORAGE.membershipNotes, {}));
}

function writeMembershipNote(id, item) {
  const notes = readMembershipNotes();
  notes[id] = item;
  try {
    localStorage.setItem(STORAGE.membershipNotes, JSON.stringify(notes));
  } catch (error) {
    toast('브라우저 저장 공간을 사용할 수 없어 메모를 저장하지 못했습니다.');
    return false;
  }
  touchClock('membershipNotes', id);
  renderMembershipNotes();
  return true;
}

function renderMembershipNotes() {
  const mount = $('#membershipNotesList');
  if (!mount) return;
  const paid = learningChannelList(state.config?.learning_channels?.paid_memberships);
  const notes = Object.values(readMembershipNotes()).filter((item) => !item.deleted)
    .sort((a, b) => (Number(b.month_id === state.monthId) - Number(a.month_id === state.monthId)) || b.created - a.created);
  if (!notes.length) {
    mount.innerHTML = '<p class="learning-muted">아직 저장한 강의 메모가 없습니다. 본 강의의 핵심이나 링크를 남겨 보세요.</p>';
    return;
  }
  mount.innerHTML = `<ul class="membership-notes-list">${notes.map((item) => {
    const channel = paid.find((entry) => entry.id === item.channel_id);
    const meta = [item.month_id, item.technique, paid.length > 1 ? channel?.name : ''].filter(Boolean).join(' · ');
    return `<li>
      <div class="membership-note-top">
        <span>${escapeHTML(meta || '멤버십 강의')}</span>
        <button class="link-btn" type="button" data-membership-delete="${escapeHTML(item.id)}" aria-label="이 멤버십 메모 삭제">삭제</button>
      </div>
      ${item.memo ? `<p>${escapeHTML(item.memo)}</p>` : ''}
      ${item.url ? `<a class="membership-note-link" href="${escapeHTML(learningURL(item.url))}" target="_blank" rel="noopener noreferrer">저장한 강의 열기 ↗</a>` : ''}
    </li>`;
  }).join('')}</ul>`;
}

function renderLearningChannels() {
  const section = $('#learningChannelsSection');
  const mount = $('#learningChannelsMount');
  if (!section || !mount || !state.month) return;
  const learning = state.config?.learning_channels;
  const paid = learningChannelList(learning?.paid_memberships);
  const free = learningChannelList(learning?.priority_free_channels);
  if (!paid.length && !free.length) {
    section.hidden = true;
    return;
  }
  section.hidden = false;

  if (!mount.dataset.ready) {
    const languageLabel = (channel) => channel.language === 'ko' ? '한국어' : '영어';
    const searchButton = (channel) => `<a class="btn learning-search" data-channel-search="${escapeHTML(channel.id)}" href="#" target="_blank" rel="noopener noreferrer"></a>`;
    const paidHTML = paid.map((channel) => {
      const playlists = learningChannelList(channel.membership_playlists);
      const first = playlists.find((playlist) => playlist.url === channel.membership_playlist_url);
      const rest = playlists.filter((playlist) => playlist !== first);
      return `<article class="learning-card learning-paid">
        <div class="learning-card-head">
          <h4>${escapeHTML(channel.name)}</h4>
          <span class="pill accent">${escapeHTML(channel.handle || '')}</span>
          <span class="pill">${escapeHTML(languageLabel(channel))} · ${escapeHTML(channel.attire_focus || '')}</span>
        </div>
        ${channel.description ? `<p class="learning-muted">${escapeHTML(channel.description)}</p>` : ''}
        <div class="learning-actions">
          ${learningLink(channel.url, 'YouTube 채널 열기', true)}
          ${channel.membership_playlist_url ? learningLink(channel.membership_playlist_url, first ? '멤버십: ' + first.title.replace(/\(★멤버십 전용\)/, '') : '멤버십 재생목록') : ''}
          ${channel.playlists_url ? learningLink(channel.playlists_url, '전체 재생목록') : ''}
          ${searchButton(channel)}
        </div>
        ${rest.length ? `<details class="learning-more"><summary>다른 멤버십 전용 재생목록 ${rest.length}개</summary><div class="learning-actions">${rest.map((playlist) => learningLink(playlist.url, playlist.title.replace(/\(★멤버십 전용\)/, ''))).join('')}</div></details>` : ''}
        ${channel.note ? `<p class="learning-note">${escapeHTML(channel.note)}</p>` : ''}
      </article>`;
    }).join('');

    const freeHTML = free.map((channel) => `<article class="learning-card">
      <div class="learning-card-head"><h4>${escapeHTML(channel.name)}</h4></div>
      ${channel.description ? `<p class="learning-muted">${escapeHTML(channel.description)}</p>` : ''}
      <div class="learning-actions learning-free-actions">
        ${learningChannelList(channel.playlists).map((playlist, index) => learningLink(playlist.url, playlist.title + ' 재생목록', index === 0)).join('')}
        ${learningLink(channel.url, '채널 바로가기')}
        ${searchButton(channel)}
      </div>
    </article>`).join('');

    mount.innerHTML = `
      <p class="learning-playback">아래 링크는 YouTube 앱 또는 웹에서 직접 열립니다. 멤버십에 가입한 YouTube 계정으로 시청하면 멤버십 강의를 볼 수 있고, YouTube Premium 계정이면 광고 없이 재생됩니다.</p>
      ${paid.length ? `<h3 class="learning-subhead">유료 멤버십 (가입됨)</h3>${paidHTML}
        <div class="learning-card membership-notes">
          <h4>내 멤버십 강의 메모 / 링크</h4>
          <form id="membershipNotesForm">
            ${paid.length > 1 ? `<label class="field"><span>채널</span><select name="channel">${paid.map((channel) => `<option value="${escapeHTML(channel.id)}">${escapeHTML(channel.name)}</option>`).join('')}</select></label>` : ''}
            <div class="membership-fields">
              <label class="field"><span>강의 메모</span><textarea name="memo" rows="2" maxlength="2000" placeholder="예: 니 슬라이스 전에 상대 힙부터 고정하기"></textarea></label>
              <label class="field"><span>YouTube 강의 링크 (선택)</span><input type="url" name="url" maxlength="1000" inputmode="url" placeholder="https://www.youtube.com/watch?v=..."></label>
            </div>
            <div class="membership-save">
              <span class="learning-muted" id="membershipMonthHint"></span>
              <button class="btn primary" type="submit">메모 저장</button>
            </div>
          </form>
          <div id="membershipNotesList" aria-live="polite"></div>
        </div>` : ''}
      ${free.length ? `<h3 class="learning-subhead">핵심 무료 해외 채널 · 재생목록</h3><div class="learning-free-grid">${freeHTML}</div>` : ''}`;

    const form = $('#membershipNotesForm', mount);
    if (form) {
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const data = new FormData(form);
        const memo = String(data.get('memo') || '').trim();
        const rawURL = String(data.get('url') || '').trim();
        const url = rawURL ? learningURL(rawURL) : '';
        if (!memo && !rawURL) {
          toast('강의 메모나 링크를 입력해 주세요.');
          return;
        }
        if (rawURL && !url) {
          toast('http 또는 https로 시작하는 올바른 링크를 입력해 주세요.');
          return;
        }
        const id = 'member-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
        const saved = writeMembershipNote(id, {
          id,
          channel_id: String(data.get('channel') || paid[0]?.id || ''),
          month_id: state.monthId || '',
          technique: state.month?.technique?.name_ko || '',
          memo,
          url,
          created: Date.now()
        });
        if (saved) {
          form.reset();
          toast('멤버십 강의 메모를 저장했습니다.');
        }
      });
    }
    mount.addEventListener('click', (event) => {
      const button = event.target.closest('[data-membership-delete]');
      if (!button) return;
      const id = button.dataset.membershipDelete;
      if (writeMembershipNote(id, { id, deleted: true })) toast('멤버십 강의 메모를 삭제했습니다.');
    });
    mount.dataset.ready = 'true';
  }

  const channels = [...paid, ...free];
  $$('[data-channel-search]', mount).forEach((link) => {
    const channel = channels.find((item) => item.id === link.dataset.channelSearch);
    if (!channel) return;
    const query = learningSearchQuery(channel);
    const base = learningURL(channel.url);
    if (!base) {
      link.hidden = true;
      return;
    }
    link.href = base.replace(/\/+$/, '') + '/search?query=' + encodeURIComponent(query);
    const label = paid.includes(channel) ? '이번 달 기술 채널 내 검색' : '채널 내 검색';
    link.textContent = label + ': ' + query + ' ↗';
    link.title = channel.name + ' 채널에서 "' + query + '" 검색';
  });
  const meta = state.monthIndex?.months?.find((month) => month.id === state.monthId);
  const hint = $('#membershipMonthHint', mount);
  if (hint) hint.textContent = (meta?.label || state.monthId || '') + ' · 동기화와 JSON 백업에 함께 저장됩니다.';
  renderMembershipNotes();
}

function readClock() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE.syncClock) || '{}');
    return value && typeof value === 'object' ? value : {};
  } catch (error) {
    return {};
  }
}

function writeClock(clock) {
  try { localStorage.setItem(STORAGE.syncClock, JSON.stringify(clock)); } catch (error) { /* ignore */ }
}

function touchClock(group, key) {
  const clock = readClock();
  clock[group] = clock[group] && typeof clock[group] === 'object' ? clock[group] : {};
  clock[group][key] = Date.now();
  writeClock(clock);
  scheduleGistPush();
}

function readJSONStore(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    return value ?? fallback;
  } catch (error) {
    return fallback;
  }
}

function exportSyncState() {
  return {
    app: 'bjj-study',
    version: 1,
    exported_at: new Date().toISOString(),
    clock: readClock(),
    drills: readJSONStore(STORAGE.drills, {}),
    sparring: readJSONStore(STORAGE.sparring, {}),
    logs: readLogs(),
    selftest: readJSONStore(STORAGE.selftest, {}),
    diagnostic: readJSONStore(STORAGE.diagnostic, null),
    membershipNotes: readMembershipNotes(),
    ...(window.BJJTraining ? window.BJJTraining.exportSync() : {}),
    ...(window.BJJExtras ? window.BJJExtras.exportSync() : {})
  };
}

function mergeMap(localData, remoteData, localClock, remoteClock) {
  const out = { ...(localData && typeof localData === 'object' ? localData : {}) };
  const clock = { ...(localClock || {}) };
  const remote = remoteData && typeof remoteData === 'object' ? remoteData : {};
  const keys = new Set([...Object.keys(out), ...Object.keys(remote), ...Object.keys(remoteClock || {})]);
  keys.forEach((key) => {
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

function mergeSyncState(remote) {
  if (!remote || typeof remote !== 'object') return false;
  syncState.applying = true;
  const clock = readClock();
  const remoteClock = remote.clock && typeof remote.clock === 'object' ? remote.clock : {};

  const drills = mergeMap(readJSONStore(STORAGE.drills, {}), remote.drills, clock.drills, remoteClock.drills);
  const sparring = mergeMap(readJSONStore(STORAGE.sparring, {}), remote.sparring, clock.sparring, remoteClock.sparring);
  const selftest = mergeMap(readJSONStore(STORAGE.selftest, {}), remote.selftest, clock.selftest, remoteClock.selftest);

  const localLogs = readLogs();
  const remoteLogs = Array.isArray(remote.logs) ? remote.logs : [];
  const logMap = new Map(localLogs.map((item) => [item.id, item]));
  const logClock = { ...(clock.logs || {}) };
  remoteLogs.forEach((item) => {
    if (!item?.id) return;
    const lt = Number(logClock[item.id]) || 0;
    const rt = Number(remoteClock.logs?.[item.id]) || Number(item.created) || 0;
    if (!logMap.has(item.id) || rt > lt) {
      logMap.set(item.id, item);
      logClock[item.id] = Math.max(rt, lt);
    }
  });

  const remoteMembershipClock = {};
  if (remoteClock.membershipNotes && typeof remoteClock.membershipNotes === 'object') {
    Object.entries(remoteClock.membershipNotes).forEach(([key, value]) => {
      if (/^[\w-]+$/.test(key) && !['__proto__', 'constructor', 'prototype'].includes(key)) {
        Object.defineProperty(remoteMembershipClock, key, { value: Number(value) || 0, enumerable: true, writable: true, configurable: true });
      }
    });
  }
  const membershipNotes = mergeMap(readMembershipNotes(), cleanMembershipNotes(remote.membershipNotes), clock.membershipNotes, remoteMembershipClock);

  let diagnostic = readJSONStore(STORAGE.diagnostic, null);
  const localDiagT = Number(clock.diagnostic?.latest) || 0;
  const remoteDiagT = Number(remoteClock.diagnostic?.latest) || 0;
  if (remote.diagnostic && (remoteDiagT > localDiagT || (!diagnostic && remoteDiagT >= localDiagT))) {
    diagnostic = remote.diagnostic;
    clock.diagnostic = { latest: remoteDiagT || Date.now() };
  }

  try {
    localStorage.setItem(STORAGE.drills, JSON.stringify(drills.data));
    localStorage.setItem(STORAGE.sparring, JSON.stringify(sparring.data));
    localStorage.setItem(STORAGE.selftest, JSON.stringify(selftest.data));
    localStorage.setItem(STORAGE.membershipNotes, JSON.stringify(cleanMembershipNotes(membershipNotes.data)));
    localStorage.setItem(STORAGE.sparringLogs, JSON.stringify(Array.from(logMap.values())));
    if (diagnostic) localStorage.setItem(STORAGE.diagnostic, JSON.stringify(diagnostic));
  } catch (error) {
    syncState.applying = false;
    return false;
  }
  try {
    window.BJJTraining?.mergeWeights(remote, clock);
  } catch (error) {
    syncState.applying = false;
    return false;
  }
  try {
    window.BJJExtras?.mergeExtras(remote, clock);
  } catch (error) {
    syncState.applying = false;
    return false;
  }

  writeClock({
    ...clock,
    drills: drills.clock,
    sparring: sparring.clock,
    selftest: selftest.clock,
    logs: logClock,
    membershipNotes: membershipNotes.clock
  });
  syncState.applying = false;
  return true;
}

function refreshAfterSync() {
  applyStoredDiagnostic();
  renderHeader();
  renderStatus();
  renderContent();
  renderSparringLogs();
  renderSelfTest();
  renderDiagnostic();
  renderDiagnosticMeta();
  window.BJJExtras?.refresh();
}

function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function importSyncFromHash() {
  const hash = window.location.hash || '';
  if (!hash.startsWith('#sync=')) return;
  try {
    const payload = JSON.parse(fromBase64Url(hash.slice(6)));
    if (mergeSyncState(payload)) toast('동기화 링크의 기록을 불러왔습니다.');
    else toast('동기화 링크를 저장하지 못했습니다.');
  } catch (error) {
    toast('동기화 링크를 읽지 못했습니다.');
  }
  try {
    history.replaceState(null, '', window.location.pathname + window.location.search);
  } catch (error) {
    window.location.hash = '';
  }
}

function syncLink() {
  const url = new URL(window.location.href);
  url.hash = '';
  return `${url.origin}${url.pathname}${url.search}#sync=${toBase64Url(JSON.stringify(exportSyncState()))}`;
}

/* Gist */

function readGistConfig() {
  const value = readJSONStore(STORAGE.gist, {});
  return value && typeof value === 'object' ? value : {};
}

function writeGistConfig(value) {
  try { localStorage.setItem(STORAGE.gist, JSON.stringify(value)); } catch (error) { /* ignore */ }
}

function setGistStatus(text) {
  if (els.gistStatus) els.gistStatus.textContent = text;
}

function formatSyncTime(value) {
  if (!value) return '아직 동기화하지 않음';
  return `마지막 동기화 ${formatKST(value)}`;
}

async function gistRequest(path, options = {}) {
  const config = readGistConfig();
  if (!config.token) throw new Error('토큰이 없습니다.');
  const response = await fetch(`https://api.github.com${path}`, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${config.token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });
  if (!response.ok) {
    const message = response.status === 401 ? '토큰이 올바르지 않습니다.'
      : response.status === 404 ? 'Gist를 찾을 수 없습니다. Gist ID와 토큰 권한을 확인해 주세요.'
      : response.status === 403 ? '권한이 없거나 요청이 제한됐습니다. gist 권한을 확인해 주세요.'
      : `GitHub 응답 오류 (${response.status})`;
    throw new Error(message);
  }
  return response.status === 204 ? null : response.json();
}

function gistContent(gist) {
  const file = gist?.files?.['bjj-study-sync.json'] || Object.values(gist?.files || {})[0];
  if (!file?.content) return null;
  try { return JSON.parse(file.content); } catch (error) { return null; }
}

async function syncWithGist({ silent = false } = {}) {
  const config = readGistConfig();
  if (!config.token || !config.gistId || syncState.busy) return;
  syncState.busy = true;
  if (!silent) setGistStatus('동기화 중…');
  try {
    const gist = await gistRequest(`/gists/${encodeURIComponent(config.gistId)}`);
    const remote = gistContent(gist);
    if (remote) mergeSyncState(remote);
    const merged = exportSyncState();
    await gistRequest(`/gists/${encodeURIComponent(config.gistId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ files: { 'bjj-study-sync.json': { content: JSON.stringify(merged) } } })
    });
    config.lastSynced = new Date().toISOString();
    writeGistConfig(config);
    refreshAfterSync();
    setGistStatus(`연결됨 · Gist ${config.gistId} · ${formatSyncTime(config.lastSynced)}`);
    if (!silent) toast('동기화를 완료했습니다.');
  } catch (error) {
    setGistStatus(`동기화 실패: ${error.message}`);
    if (!silent) toast(error.message);
  } finally {
    syncState.busy = false;
  }
}

function scheduleGistPush() {
  if (syncState.applying) return;
  const config = readGistConfig();
  if (!config.token || !config.gistId) return;
  window.clearTimeout(syncState.pushTimer);
  syncState.pushTimer = window.setTimeout(() => syncWithGist({ silent: true }), 2500);
}

async function connectGist() {
  const token = els.gistToken.value.trim();
  const gistId = els.gistId.value.trim();
  if (!token) {
    toast('GitHub 토큰을 입력해 주세요.');
    return;
  }
  const previous = readGistConfig();
  writeGistConfig({ ...previous, token, gistId: gistId || previous.gistId || '' });
  setGistStatus('연결 확인 중…');
  try {
    let id = gistId || previous.gistId || '';
    if (!id) {
      const created = await gistRequest('/gists', {
        method: 'POST',
        body: JSON.stringify({
          description: 'bjj-study personal sync (private)',
          public: false,
          files: { 'bjj-study-sync.json': { content: JSON.stringify(exportSyncState()) } }
        })
      });
      id = created.id;
      writeGistConfig({ token, gistId: id, lastSynced: new Date().toISOString() });
      els.gistId.value = id;
      setGistStatus(`비공개 Gist 생성됨 · Gist ID ${id} · 다른 기기에 이 ID를 입력하세요.`);
      toast('비공개 Gist를 만들고 연결했습니다.');
      return;
    }
    writeGistConfig({ ...readGistConfig(), token, gistId: id });
    await syncWithGist();
  } catch (error) {
    setGistStatus(`연결 실패: ${error.message}`);
    toast(error.message);
  }
}

function pullGistOnLoad() {
  const config = readGistConfig();
  if (config.token && config.gistId) syncWithGist({ silent: true });
  else if (config.gistId) setGistStatus(`Gist ${config.gistId} · 토큰을 입력하면 연결됩니다.`);
}

function openSyncModal() {
  const config = readGistConfig();
  els.gistToken.value = config.token || '';
  els.gistId.value = config.gistId || '';
  if (config.token && config.gistId) setGistStatus(`연결됨 · Gist ${config.gistId} · ${formatSyncTime(config.lastSynced)}`);
  else setGistStatus('연결되지 않음');
  els.syncModal.hidden = false;
  document.body.classList.add('modal-open');
  els.syncClose.focus();
}

function closeSyncModal() {
  els.syncModal.hidden = true;
  document.body.classList.remove('modal-open');
  els.syncBtn.focus();
}

function downloadState() {
  const blob = new Blob([`${JSON.stringify(exportSyncState(), null, 2)}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `bjj-study-sync-${todayKST()}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function bindSync() {
  if (!els.syncBtn) return;
  els.syncBtn.addEventListener('click', openSyncModal);
  els.syncClose.addEventListener('click', closeSyncModal);
  els.syncModal.addEventListener('click', (event) => {
    if (event.target === els.syncModal) closeSyncModal();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !els.syncModal.hidden) closeSyncModal();
  });
  els.gistConnect.addEventListener('click', connectGist);
  els.gistSyncNow.addEventListener('click', () => {
    const config = readGistConfig();
    if (!config.token || !config.gistId) {
      toast('먼저 토큰으로 연결해 주세요.');
      return;
    }
    syncWithGist();
  });
  els.gistDisconnect.addEventListener('click', () => {
    try { localStorage.removeItem(STORAGE.gist); } catch (error) { /* ignore */ }
    els.gistToken.value = '';
    els.gistId.value = '';
    setGistStatus('연결 해제됨 · 이 브라우저에서 토큰을 지웠습니다.');
  });
  els.copySyncLink.addEventListener('click', () => {
    const link = syncLink();
    if (link.length > 8000) toast('기록이 많아 링크가 깁니다. JSON 내보내기를 권장합니다.');
    copyText(link);
  });
  els.exportState.addEventListener('click', downloadState);
  els.importState.addEventListener('change', async () => {
    const file = els.importState.files?.[0];
    if (!file) return;
    try {
      const payload = JSON.parse(await file.text());
      if (mergeSyncState(payload)) {
        refreshAfterSync();
        toast('JSON 기록을 불러와 합쳤습니다.');
      }
    } catch (error) {
      toast('JSON 파일을 읽지 못했습니다.');
    }
    els.importState.value = '';
  });
}


/* ---------- YouTube 재생 방식 ---------- */

function youtubeAppMode() {
  try { return localStorage.getItem(STORAGE.ytMode) === 'app'; } catch (error) { return false; }
}

function youtubeWatchURL(id, start = 0) {
  const seconds = Math.max(0, Math.floor(Number(start) || 0));
  return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}${seconds ? `&t=${seconds}s` : ''}`;
}

function openYouTube(id, start = 0) {
  if (!id || String(id).includes('PLACEHOLDER')) {
    toast('영상 ID가 아직 확정되지 않았습니다. PLACEHOLDER를 실제 YouTube ID로 바꿔 주세요.');
    return;
  }
  window.open(youtubeWatchURL(id, start), '_blank', 'noopener,noreferrer');
}

function paintYouTubeMode() {
  if (!els.ytMode) return;
  const app = youtubeAppMode();
  $$('[data-yt-mode]', els.ytMode).forEach((button) => {
    const active = (button.dataset.ytMode === 'app') === app;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  document.body.classList.toggle('yt-app-mode', app);
}

function setYouTubeMode(mode) {
  try { localStorage.setItem(STORAGE.ytMode, mode === 'app' ? 'app' : 'embed'); } catch (error) { /* ignore */ }
  paintYouTubeMode();
  renderContent();
  toast(mode === 'app' ? '영상을 누르면 YouTube 앱/새 탭에서 열립니다.' : '영상을 페이지 안에서 재생합니다.');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}


/* 올해 로드맵: data/roadmaps/<연도>.json 이 있으면 월 목록을 보여 주고, 보고 있는 달을 강조합니다. */
async function renderRoadmap() {
  const section = document.getElementById('roadmapSection');
  const mount = document.getElementById('roadmapMount');
  if (!section || !mount) return;
  const base = String(state.monthId || monthIndexDefault() || '2027-01');
  const year = Number(base.slice(0, 4));
  let roadmap = null;
  for (const y of [year, year - 1].filter((y) => y >= 2027)) {
    try {
      const res = await fetch('data/roadmaps/' + y + '.json', { cache: 'no-cache' });
      if (!res.ok) continue;
      const data = await res.json();
      if (Array.isArray(data.months) && data.months.some((m) => String(m.month).startsWith(base.slice(0, 4)) || (data.period && base >= data.period.from && base <= data.period.to))) {
        roadmap = data;
        break;
      }
    } catch { /* 로드맵이 없으면 표시하지 않습니다 */ }
  }
  if (!roadmap) { section.hidden = true; return; }
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const label = (id) => { const [y, m] = String(id).split('-').map(Number); return y + '년 ' + m + '월'; };
  mount.innerHTML = '<p class="roadmap-title">' + esc(roadmap.title || '') + '</p><ol class="roadmap-list">' + roadmap.months.map((m) => {
    const current = m.month === state.monthId;
    return '<li class="roadmap-item' + (current ? ' current' : '') + '"' + (current ? ' aria-current="true"' : '') + '>'
      + '<span class="roadmap-month">' + esc(label(m.month)) + '</span>'
      + '<span class="roadmap-name">' + esc(m.name_ko) + ' <small>' + esc(m.name_en) + '</small></span>'
      + '<span class="roadmap-why">' + esc(m.why_now || '') + '</span></li>';
  }).join('') + '</ol>';
  section.hidden = false;
}

function monthIndexDefault() {
  return state.monthIndex && state.monthIndex.default_month;
}

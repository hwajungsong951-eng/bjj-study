'use strict';

const TZ = 'Asia/Seoul';
const STORAGE = {
  theme: 'bjj-theme',
  drills: 'bjj-drills',
  diagnostic: 'bjj-diagnostic',
  sparring: 'bjj-sparring'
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
  nextConfig: null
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
    renderHeader();
    renderMonthChips();
    renderDiagnostic();
    renderDiagnosticMeta();

    const requested = new URLSearchParams(window.location.search).get('month');
    const known = monthIndex.months.some((month) => month.id === requested);
    return loadMonth(known ? requested : monthIndex.default_month, false);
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

  els.videoGrid.addEventListener('click', (event) => {
    const card = event.target.closest('.video-card');
    if (!card) return;
    const startButton = event.target.closest('[data-start]');
    if (startButton) {
      playVideo(card, Number(startButton.dataset.start || 0), { seek: true });
      return;
    }
    if (event.target.closest('[data-play]')) playVideo(card);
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
    const button = event.target.closest('[data-principle-play]');
    if (button) {
      playPrincipleVideo(button);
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
    const drill = week.practice_program.drills.find((item) => String(item.id) === input.dataset.drill);
    if (!drill) return;
    const store = readDrills();
    const key = drillKey(week, drill);
    if (input.checked) store[key] = true;
    else delete store[key];
    writeDrills(store);
    updateDrillProgressUI();
    renderStatus();
  });

  els.plannedSection.addEventListener('click', (event) => {
    const button = event.target.closest('[data-go-week]');
    if (!button) return;
    selectWeek(Number(button.dataset.goWeek));
  });

  els.resetFilters.addEventListener('click', resetFilters);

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

async function loadMonth(monthId, updateUrl) {
  const meta = state.monthIndex.months.find((month) => month.id === monthId) || state.monthIndex.months[0];
  if (!meta) throw new Error('등록된 월간 커리큘럼이 없습니다.');

  els.main.setAttribute('aria-busy', 'true');
  try {
    const month = await fetchJSON(meta.file);
    state.month = month;
    state.monthId = meta.id;
    const firstPublished = month.weeks.find((week) => week.status !== 'planned') || month.weeks[0];
    state.weekNumber = firstPublished ? firstPublished.week_number : 1;
    state.type = 'all';
    state.query = '';
    state.tag = null;
    state.openSources.clear();
    els.search.value = '';
    setActiveType('all');

    renderMonthChips();
    renderWeekTabs();
    renderStatus();
    renderContent();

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

function renderHeader() {
  const profile = state.config.profile;
  const from = `${beltShort(profile.current_belt)}${profile.current_stripes ?? 0}`;
  const to = profile.target_belt || 'Blue';
  els.levelPill.innerHTML = `<span class="level-from">${escapeHTML(from)}</span><span class="level-arrow" aria-hidden="true">→</span><span class="level-to">${escapeHTML(to)}</span>`;
  els.levelPill.title = `${beltLabel(profile.current_belt)} ${profile.current_stripes ?? 0}그랄 · ${to} 목표`;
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

  els.weekTabs.innerHTML = month.weeks.map((week) => {
    const active = week.week_number === state.weekNumber;
    const planned = week.status === 'planned';
    return `<button class="week-tab${active ? ' active' : ''}${planned ? ' planned' : ''}" type="button" role="tab" aria-selected="${active}" data-week="${week.week_number}">
      <span class="week-tab-top"><b>${escapeHTML(week.label)}</b><span class="week-status">${planned ? '예정' : '공개'}</span></span>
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

  const from = `${beltShort(profile.current_belt)}${profile.current_stripes ?? 0}`;
  const to = profile.target_belt || 'Blue';

  els.statGrid.innerHTML = `
    <article class="stat-card">
      <div class="stat-top">
        <span class="stat-label">승급 목표</span>
        <span class="stat-tag">${escapeHTML(ddayLabel(target))}</span>
      </div>
      <div class="stat-value">${escapeHTML(from)} <span class="arrow" aria-hidden="true">→</span> ${escapeHTML(to)}</div>
      <p class="stat-sub">${escapeHTML(formatDateKo(target))}<br>${escapeHTML(ddayText(target, '승급'))}</p>
      <div class="stat-foot"><span>${escapeHTML(profile.gi_preference || 'Gi')} 중심</span><span>${escapeHTML(profile.focus_area || '가드 패스')}</span></div>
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
  const videos = (week.videos || []).filter((video) => matchesVideo(video, query, tag));
  const sources = (week.translated_sources || []).filter((source) => matchesSource(source, query, tag));

  els.summarySection.hidden = !summaryVisible;
  if (summaryVisible) renderSummary(week);

  if (showVideos) {
    els.videoSection.hidden = state.type === 'all' && videos.length === 0;
    renderVideos(videos);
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
  const principles = (summary.core_principles || []).map((item, index) => {
    const video = principleVideos[index];
    if (!video?.video_id) return `<li><span class="principle-text">${escapeHTML(item)}</span></li>`;

    const id = String(video.video_id);
    const placeholder = id.includes('PLACEHOLDER');
    const start = Math.max(0, Number(video.start) || 0);
    const title = video.title_ko || video.title || 'YouTube 영상';
    const thumbnail = placeholder
      ? '<span class="principle-thumb principle-thumb-fallback"><b>ID 미확정</b></span>'
      : `<img class="principle-thumb" src="https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg" alt="" loading="lazy" onerror="this.classList.add('is-broken')">`;

    return `<li>
      <span class="principle-text">${escapeHTML(item)}
        <button class="principle-video" type="button" data-principle-play data-video-id="${escapeHTML(id)}" data-video-title="${escapeHTML(title)}" data-start="${start}" aria-label="${escapeHTML(title)} 영상 재생">
          ${thumbnail}
          <span class="principle-video-copy">
            <b>원리 영상${start ? ` · ${formatPlaybackTime(start)}` : ''}</b>
            <small>${escapeHTML(video.channel || 'YouTube')} · ${escapeHTML(title)}</small>
          </span>
          <span class="principle-play" aria-hidden="true">▶</span>
        </button>
      </span>
    </li>`;
  }).join('');
  const mistakes = (summary.common_mistakes || []).map((item) => `<li>${escapeHTML(item)}</li>`).join('');
  const transitions = (summary.transition_links || []).map((link) => `
    <div class="transition">
      <span class="from">${escapeHTML(link.from)}</span>
      <span class="arrow" aria-hidden="true">→</span>
      <span class="to">${escapeHTML(link.to)}</span>
      <span class="note">${escapeHTML(link.note)}</span>
    </div>
  `).join('');

  const drillItems = drills.map((drill) => {
    const checked = Boolean(store[drillKey(week, drill)]);
    return `<li class="drill${checked ? ' done' : ''}">
      <label>
        <input type="checkbox" data-drill="${escapeHTML(drill.id)}" ${checked ? 'checked' : ''}>
        <span><b>${escapeHTML(drill.title)}</b><small>${escapeHTML(drill.detail)}</small></span>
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

      <div class="summary-grid">
        <div class="summary-main">
          <div class="summary-block">
            <h3>핵심 원리</h3>
            <ol class="principle-list">${principles}</ol>
          </div>
          ${gripGuide}
          <div class="summary-block">
            <h3>흔한 실수</h3>
            <ul class="mistake-list">${mistakes}</ul>
          </div>
          <div class="summary-block">
            <h3>연계 전환</h3>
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
          <ul class="drill-list">${drillItems}</ul>
          <div class="mission">
            <span class="mission-label">스파링 미션</span>
            <p>${escapeHTML(program.sparring_mission)}</p>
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
    </div>
  `;
}

function renderVideos(videos) {
  if (!videos.length) {
    els.videoGrid.innerHTML = `<div class="empty inline"><strong>조건에 맞는 영상이 없어요</strong><p>검색어나 태그를 바꿔 보세요.</p></div>`;
    return;
  }

  els.videoGrid.innerHTML = videos.map((video) => {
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

    return `<article class="video-card" data-video-id="${escapeHTML(id)}" data-video-title="${escapeHTML(video.title_ko || video.title)}">
      <button class="video-frame" type="button" data-play aria-label="${escapeHTML(video.title_ko || video.title)} 영상 재생">
        ${thumbnail}
        <span class="play-btn" aria-hidden="true">▶</span>
        <span class="duration-badge">${escapeHTML(video.duration || '–')}</span>
      </button>
      <div class="video-body">
        <div class="video-meta">
          <span class="channel">${escapeHTML(video.channel)}</span>
          <span class="lang">${escapeHTML(video.language || '영어')}</span>
        </div>
        <h3>${escapeHTML(video.title_ko || video.title)}</h3>
        <p class="video-original" lang="en">${escapeHTML(video.title)}</p>
        <div class="timestamps">${timestamps}</div>
        <p class="why"><strong>선정 이유</strong> ${escapeHTML(video.reason)}</p>
        ${video.url ? `<a class="video-link" href="${escapeHTML(video.url)}" target="_blank" rel="noopener noreferrer">YouTube에서 보기 ↗</a>` : ''}
      </div>
    </article>`;
  }).join('');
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
  els.search.value = '';
  setActiveType('all');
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
    week.practice_program?.sparring_mission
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
  const embedURL = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0${seconds ? `&start=${seconds}` : ''}`;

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
  iframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0${start ? `&start=${start}` : ''}`;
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

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

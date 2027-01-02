(function () {
  'use strict';

  /* 매일 여는 코치 홈 + 접이식 섹션 + 폰/PC 내비게이션.
     기존 저장 키(bjj-class-logs, bjj-sparring-logs, bjj-drills, bjj-review, bjj-weight-log)는 읽기만 합니다.
     새로 쓰는 키: bjj-ui-folds (섹션 접힘 상태) 하나뿐입니다. */

  const FOLD_KEY = 'bjj-ui-folds';
  const DAY_KO = ['일', '월', '화', '수', '목', '금', '토'];
  const CLASS_DAYS = [1, 3, 5];
  const CLASS_START = 10 * 60;
  const CLASS_END = 11 * 60 + 30;

  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
  const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

  function readJSON(key, fallback) {
    try {
      const v = JSON.parse(localStorage.getItem(key) || 'null');
      return v ?? fallback;
    } catch (error) { return fallback; }
  }

  /* ---------- 한국 시간 ---------- */
  function kstNow() {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date());
    const get = (t) => Number(parts.find((x) => x.type === t).value);
    const y = get('year'), m = get('month'), d = get('day');
    const date = y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    return { date, y, m, d, minutes: get('hour') * 60 + get('minute'), dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
  }
  function addDays(s, n) {
    const d = new Date(s + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function dowOf(s) { return new Date(s + 'T00:00:00Z').getUTCDay(); }
  function validDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }
  function md(s) { return Number(s.slice(5, 7)) + '월 ' + Number(s.slice(8, 10)) + '일'; }

  /* ---------- 데이터 ---------- */
  const data = { index: null, months: new Map(), loading: null };

  async function fetchJSON(path) {
    const r = await fetch(path, { cache: 'no-cache' });
    if (!r.ok) throw new Error(path);
    return r.json();
  }
  function loadData() {
    if (data.loading) return data.loading;
    data.loading = (async () => {
      try {
        data.index = await fetchJSON('data/months/index.json');
        const ids = (data.index.months || []).map((m) => m.id);
        await Promise.all(ids.map(async (id) => {
          const meta = data.index.months.find((m) => m.id === id);
          if (!meta?.file) return;
          try { data.months.set(id, await fetchJSON(meta.file)); } catch (error) { /* 없는 달은 건너뜀 */ }
        }));
      } catch (error) { /* 데이터 없이도 홈은 표시 */ }
    })();
    return data.loading;
  }

  function currentMonth(now) {
    const ym = now.date.slice(0, 7);
    if (data.months.get(ym)) return data.months.get(ym);
    const ids = Array.from(data.months.keys()).filter((id) => id <= ym && data.months.get(id)).sort();
    if (ids.length) return data.months.get(ids[ids.length - 1]);
    return data.months.get(data.index?.default_month) || null;
  }
  function currentWeek(month, now) {
    if (!month?.weeks?.length) return null;
    if (month.month_id === now.date.slice(0, 7)) {
      for (const week of month.weeks) {
        const m = String(week.date_range || '').match(/(\d{1,2})\.(\d{1,2})\s*[–\-~]\s*(?:(\d{1,2})\.)?(\d{1,2})/);
        if (m && now.d >= Number(m[2]) && now.d <= Number(m[4])) return week;
      }
    }
    const published = month.weeks.filter((w) => w.status !== 'planned');
    return published[published.length - 1] || month.weeks[0];
  }

  /* ---------- 기록 읽기 ---------- */
  function classLogs() {
    const raw = readJSON('bjj-class-logs', {});
    const entries = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw.entries || raw) : {};
    return Object.values(entries || {}).filter((x) => x && typeof x === 'object' && !x.deleted && validDate(x.date));
  }
  function sparringLogs() {
    const raw = readJSON('bjj-sparring-logs', []);
    return (Array.isArray(raw) ? raw : []).filter((x) => x && typeof x === 'object' && !x.deleted && validDate(x.date));
  }
  function logDates() {
    const set = new Set();
    classLogs().forEach((x) => set.add(x.date));
    sparringLogs().forEach((x) => set.add(x.date));
    return set;
  }

  function classStreak(now) {
    const logged = logDates();
    // 가장 최근에 끝난 수업일부터 거꾸로 셉니다. 오늘이 수업일이고 아직 기록이 없으면 오늘부터 끊긴 것으로 보지 않습니다.
    let cursor = now.date;
    if (CLASS_DAYS.includes(now.dow)) {
      if (!logged.has(now.date)) cursor = addDays(cursor, -1);
    }
    let guard = 0;
    while (!CLASS_DAYS.includes(dowOf(cursor)) && guard++ < 7) cursor = addDays(cursor, -1);
    let streak = 0;
    let last = null;
    guard = 0;
    while (guard++ < 400) {
      if (CLASS_DAYS.includes(dowOf(cursor))) {
        if (logged.has(cursor)) { streak += 1; last = last || cursor; }
        else break;
      }
      cursor = addDays(cursor, -1);
    }
    return { streak, last };
  }

  function weekBounds(now) {
    const back = (now.dow + 6) % 7; // 월요일 시작
    const start = addDays(now.date, -back);
    return { start, end: addDays(start, 6) };
  }

  function weekClassAttendance(now) {
    const { start } = weekBounds(now);
    const logged = logDates();
    return [0, 2, 4].map((offset) => {
      const date = addDays(start, offset);
      return { date, dow: dowOf(date), done: logged.has(date), future: date > now.date, today: date === now.date };
    });
  }

  function drillProgress(month, week) {
    const drills = Array.isArray(week?.practice_program?.drills) ? week.practice_program.drills : [];
    const store = readJSON('bjj-drills', {});
    const done = drills.filter((d) => store && store[month?.month_id + ':' + week.week_number + ':' + d.id]).length;
    return { done, total: drills.length };
  }

  function reviewDue(now) {
    const saved = (() => {
      const raw = readJSON('bjj-review', {});
      return raw && typeof raw === 'object' ? (raw.cards || raw) : {};
    })();
    // extras.js의 복습 카드 생성 규칙과 같게 카드 id를 만들고, 오늘까지 볼 카드를 셉니다.
    const ids = [];
    const ym = now.date.slice(0, 7);
    Array.from(data.months.keys()).filter((id) => id <= ym).sort().forEach((monthId) => {
      const month = data.months.get(monthId);
      if (!month) return;
      (month.technique?.key_concepts || []).forEach((c, i) => { if (clean(c)) ids.push('concept:' + monthId + ':' + i); });
      (month.weeks || []).forEach((week) => {
        if (week.status === 'planned') return;
        const ag = week.action_guide || {};
        const steps = Array.isArray(ag.steps) ? ag.steps : [];
        steps.forEach((step, i) => {
          if (i < steps.length - 1) ids.push('order:' + monthId + ':' + week.week_number + ':' + i);
          const text = String(step.text || '');
          if (/(.+?)\s*→\s*([^흔]+?)(?=흔한 실수:|$)/.test(text)) ids.push('react:' + monthId + ':' + week.week_number + ':' + i);
          if (/흔한 실수:\s*(.+?)\s*고치기:\s*(.+)$/.test(text)) ids.push('mistake:' + monthId + ':' + week.week_number + ':' + i);
        });
        (Array.isArray(ag.reactions) ? ag.reactions : []).forEach((r, i) => {
          if (r?.if && r?.then) ids.push('reaction:' + monthId + ':' + week.week_number + ':' + i);
        });
        (week.ai_summary?.common_mistakes || []).forEach((m, i) => {
          const text = clean(typeof m === 'string' ? m : (m.text || m.mistake || ''));
          if (text) ids.push('common:' + monthId + ':' + week.week_number + ':' + i);
        });
      });
    });
    let due = 0, seen = 0;
    ids.forEach((id) => {
      const c = saved?.[id];
      if (c && typeof c === 'object') {
        seen += 1;
        if ((c.due || '1970-01-01') <= now.date) due += 1;
      } else due += 1;
    });
    return { total: ids.length, due, seen };
  }

  function weightInfo(now) {
    const raw = readJSON('bjj-weight-log', {});
    const entries = Object.entries(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {})
      .filter(([d, kg]) => validDate(d) && typeof kg === 'number' && d <= now.date)
      .sort((a, b) => a[0].localeCompare(b[0]));
    const expected = expectedWeight(now);
    if (!entries.length) return { latest: null, expected };
    const [date, kg] = entries[entries.length - 1];
    const from = addDays(now.date, -27);
    const recent = entries.filter(([d]) => d >= from);
    const avg = recent.length ? recent.reduce((s, [, v]) => s + v, 0) / recent.length : kg;
    return { latest: kg, date, expected, avg, count: recent.length, loggedToday: date === now.date };
  }
  function expectedWeight(now) {
    const start = '2027-01-01', end = '2027-12-31';
    if (now.date <= start) return 80;
    if (now.date >= end) return 75;
    const daysIn = (m) => new Date(Date.UTC(2027, m, 0)).getUTCDate();
    const frac = (now.m - 1 + (now.d - 1) / (daysIn(now.m) - 1)) / 12;
    return 80 - 5 * frac;
  }

  /* ---------- 다음 수업 ---------- */
  function nextClass(now) {
    if (CLASS_DAYS.includes(now.dow) && now.minutes >= CLASS_START && now.minutes < CLASS_END) {
      return { state: 'during', date: now.date, dow: now.dow, diffMin: CLASS_END - now.minutes };
    }
    if (CLASS_DAYS.includes(now.dow) && now.minutes < CLASS_START) {
      return { state: 'today', date: now.date, dow: now.dow, diffMin: CLASS_START - now.minutes };
    }
    for (let i = 1; i <= 7; i++) {
      const date = addDays(now.date, i);
      const dow = dowOf(date);
      if (CLASS_DAYS.includes(dow)) {
        return { state: i === 1 ? 'tomorrow' : 'later', date, dow, days: i, diffMin: i * 1440 - now.minutes + CLASS_START };
      }
    }
    return null;
  }
  function countdownText(nc) {
    if (!nc) return '';
    if (nc.state === 'during') return '수업 중';
    const mins = nc.diffMin;
    if (mins < 60) return mins + '분 뒤';
    const h = Math.floor(mins / 60);
    if (h < 24) return h + '시간 ' + (mins % 60) + '분 뒤';
    const d = Math.floor(h / 24);
    return d + '일 ' + (h % 24) + '시간 뒤';
  }

  /* ---------- 코치 메시지 ---------- */
  // 블랙벨트 코치가 이번 주 기술의 실제 내용(느낄 기준, 피할 실수, 핵심 원리, 목표)을 근거로 말합니다.
  function knowledge(week, month) {
    const b = week?.mat_briefing || {};
    const concepts = Array.isArray(week?.ai_summary?.concepts) ? week.ai_summary.concepts : [];
    const principles = Array.isArray(week?.ai_summary?.core_principles) ? week.ai_summary.core_principles : [];
    const important = week?.action_guide?.most_important;
    const strip = (v) => clean(v).replace(/\s*\(\d{1,2}:\d{2}(?:[–\-~]\d{1,2}:\d{2})?\)\s*/g, ' ').trim();
    return {
      tech: clean(month?.technique?.name_ko) || '이번 달 기술',
      goal: strip(b.goal) || strip(week?.subtopic),
      cue: strip(b.body_cue),
      avoid: strip(b.avoid_mistake),
      concept: strip(concepts[0]?.title) || strip(principles[0]),
      concept2: strip(concepts[1]?.title) || strip(principles[1]),
      important: strip(Array.isArray(important) ? important[0] : important)
    };
  }

  function recentStuck() {
    const from = addDays(kstNow().date, -13);
    const counts = new Map();
    classLogs().filter((x) => x.date >= from).forEach((x) => {
      (Array.isArray(x.stuck) ? x.stuck : []).concat(Array.isArray(x.caught) ? x.caught : []).forEach((id) => {
        const label = clean(x.labels?.[id]);
        if (label) counts.set(label, (counts.get(label) || 0) + 1);
      });
    });
    sparringLogs().filter((x) => x.date >= from && clean(x.stuck)).forEach((x) => {
      const label = clean(x.stuck);
      counts.set(label, (counts.get(label) || 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0] || null;
  }

  function coachMessage(now, nc, k) {
    const isClass = CLASS_DAYS.includes(now.dow);
    const tech = k.tech;
    if (isClass && nc?.state === 'during') {
      return '지금 수업 중입니다. ' + tech + '에서 오늘 몸으로 확인할 기준은 하나입니다. ' +
        (k.cue || k.goal) + (k.avoid ? ' 그리고 이것만은 피하세요. ' + k.avoid : '');
    }
    if (isClass && nc?.state === 'today') {
      return '오늘 ' + tech + ' 수업 전입니다. ' +
        (k.concept ? '이번 주 원리는 「' + k.concept + '」입니다. ' : '') +
        (k.cue ? '드릴할 때 이 느낌이 나는지 확인하세요. ' + k.cue + ' ' : '') +
        '오늘 목표: ' + k.goal;
    }
    if (isClass) {
      const logged = logDates().has(now.date);
      const stuck = recentStuck();
      if (logged) {
        return '오늘 기록까지 마쳤습니다. ' +
          (stuck ? '최근 2주 기록에서 「' + stuck[0] + '」' + (stuck[1] > 1 ? '이 ' + stuck[1] + '번 나왔습니다. ' : '이 나왔습니다. ') +
            (k.avoid ? '다음에는 이것부터 점검하세요. ' + k.avoid : '다음 수업 전에 이 장면을 영상에서 다시 보세요.')
            : (k.concept2 ? '다음 수업 전에 이 원리를 한 번 더 떠올리세요. 「' + k.concept2 + '」' : '다음 수업 전에 오늘 된 장면을 한 번 떠올려 보세요.'));
      }
      return '오늘 ' + tech + ' 수업에서 목표를 몇 번 시도했고 어디서 막혔는지 기억나나요? ' +
        (k.avoid ? '특히 「' + k.avoid.replace(/[.。]$/, '') + '」에 해당했는지 떠올려 보고, ' : '') +
        '잊기 전에 30초 기록으로 남기세요.';
    }
    if (now.dow === 2) {
      return '오늘은 하체·고관절 근력일입니다. ' + tech + '처럼 상대 다리를 지나가는 기술은 무릎을 버티고 엉덩이로 미는 하체 힘에서 안정됩니다. ' +
        (k.cue ? '이번 주 기준인 「' + k.cue + '」도 결국 발로 매트를 미는 힘에서 나옵니다.' : '');
    }
    if (now.dow === 4) {
      return '오늘은 등·그립·코어 운동일입니다. 패스할 때 상대 다리를 잡고 버티는 힘은 등과 그립에서 나옵니다. ' +
        (k.avoid ? '내일 수업에서는 이것을 조심하세요. ' + k.avoid : '');
    }
    if (now.dow === 6) {
      return '토요일은 혼자 정리하는 날입니다. ' +
        (k.concept ? '이번 주 원리를 다시 확인하세요. 「' + k.concept + '」 ' : '') +
        (k.concept2 ? '그리고 「' + k.concept2 + '」 ' : '') +
        '두 가지를 머릿속으로 떠올리며 ' + tech + ' 동작을 천천히 따라 해 보세요.';
    }
    return '일요일은 회복일입니다. 다음 주에도 기준은 같습니다. ' +
      (k.cue ? k.cue + ' ' : '') +
      (k.concept ? '이번 주 원리 「' + k.concept + '」를 떠올려 보세요. ' : '') + '다음 수업 목표: ' + k.goal;
  }

  /* ---------- 렌더 ---------- */
  function statTile(label, value, sub, href, tone) {
    return '<a class="ch-tile' + (tone ? ' ch-' + tone : '') + '" href="' + href + '" data-ch-go="' + href.slice(1) + '">' +
      '<span class="ch-tile-label">' + esc(label) + '</span>' +
      '<b class="ch-tile-value">' + value + '</b>' +
      (sub ? '<small class="ch-tile-sub">' + esc(sub) + '</small>' : '') +
      '</a>';
  }

  function renderToday(mount) {
    const now = kstNow();
    const nc = nextClass(now);
    const isClass = CLASS_DAYS.includes(now.dow);
    const month = currentMonth(now);
    const week = currentWeek(month, now);
    const tech = clean(month?.technique?.name_ko) || '이번 달 기술';
    const weekLabel = clean(week?.label) || '';
    const goal = clean(week?.mat_briefing?.goal) || clean(week?.practice_program?.sparring_mission) || clean(week?.subtopic);
    const streak = classStreak(now);
    const attendance = weekClassAttendance(now);
    const drills = drillProgress(month, week);
    const review = reviewDue(now);
    const weight = weightInfo(now);
    const loggedToday = logDates().has(now.date);
    const k = knowledge(week, month);
    const msg = coachMessage(now, nc, k);

    const phase = isClass
      ? (nc?.state === 'during' ? '수업 중' : nc?.state === 'today' ? '수업 전' : '수업 끝')
      : '쉬는 날';

    const ncLine = nc
      ? (nc.state === 'during'
        ? '수업 종료까지 ' + nc.diffMin + '분'
        : DAY_KO[nc.dow] + '요일 ' + md(nc.date) + ' 오전 10:00')
      : '';

    const dots = attendance.map((a) =>
      '<span class="ch-dot' + (a.done ? ' done' : '') + (a.today ? ' today' : '') + (a.future ? ' future' : '') + '" title="' + esc(a.date) + '">' +
      DAY_KO[a.dow] + (a.done ? ' ✓' : '') + '</span>').join('');

    let weightValue = '기록 없음';
    let weightSub = '오늘 아침 체중부터 적어 보세요';
    let weightTone = '';
    if (weight.latest != null) {
      weightValue = weight.latest.toFixed(1) + '<small> kg</small>';
      const diff = weight.latest - weight.expected;
      if (diff > 0.6) { weightSub = '올해 계획선보다 ' + diff.toFixed(1) + ' kg 위 · 천천히 가면 됩니다'; weightTone = 'warn'; }
      else if (diff < -0.8) { weightSub = '계획보다 빠릅니다 · 힘과 회복을 먼저 챙기세요'; weightTone = 'warn'; }
      else { weightSub = '계획선 ' + weight.expected.toFixed(1) + ' kg · 좋은 속도입니다'; weightTone = 'good'; }
      if (!weight.loggedToday) weightSub += ' · 오늘 기록 전';
    } else {
      weightSub = '계획선 ' + weight.expected.toFixed(1) + ' kg · ' + weightSub;
    }

    const diet = isClass
      ? { value: '2,300–2,600', sub: '수업일 · 탄수화물을 넉넉히, 수업 전후로 나눠서' }
      : { value: '2,100–2,400', sub: (now.dow === 2 || now.dow === 4 ? '보조운동일' : '쉬는 날') + ' · 탄수화물은 조금 줄이고 단백질은 그대로' };

    const drillValue = drills.total ? drills.done + '<small> / ' + drills.total + '</small>' : '–';
    const drillPct = drills.total ? Math.round((drills.done / drills.total) * 100) : 0;

    const reviewValue = !review.total ? '–' : review.due ? '오늘 ' + Math.min(5, review.due) + '<small>문제</small>' : '완료 ✓';
    const reviewSub = !review.total ? '복습 카드를 준비하는 중' : review.due ? '다시 볼 카드 ' + review.due + '장 · 하루 5문제면 충분합니다' : '오늘 복습은 끝났습니다 · 잘했습니다';

    const focus = isClass
      ? '<div class="ch-focus"><span class="ch-kicker">오늘 수업에서 할 일</span>' +
        '<ol class="ch-focus-list">' +
        '<li><b>수업 전</b> 이번 주 목표 확인: ' + esc(k.goal) + '</li>' +
        '<li><b>수업 중</b> ' + (k.cue ? '확인할 느낌: ' + esc(k.cue) : '목표 동작을 최소 한 번은 시도하기') + (k.avoid ? '<br><span class="ch-avoid">피할 실수: ' + esc(k.avoid) + '</span>' : '') + '</li>' +
        '<li><b>수업 후</b> 30초 기록으로 된 것·막힌 것 남기기' + (loggedToday ? ' <span class="ch-done-tag">완료 ✓</span>' : '') + '</li>' +
        '</ol></div>'
      : '<div class="ch-focus"><span class="ch-kicker">오늘 쉬는 날 할 일</span>' +
        '<ol class="ch-focus-list">' +
        '<li><b>몸</b> ' + esc(restPlan(now.dow)) + '</li>' +
        '<li><b>머리</b> 복습 퀴즈 5문제' + (k.concept ? ' · 이번 주 원리 「' + esc(k.concept) + '」 떠올리기' : '') + '</li>' +
        '<li><b>준비</b> 다음 수업 목표: ' + esc(k.goal) + '</li>' +
        '</ol></div>';

    const primaryLog = isClass && nc?.state !== 'today' && nc?.state !== 'during';
    const actions =
      '<div class="ch-actions">' +
      '<button type="button" class="ch-btn' + (primaryLog || !isClass ? ' primary' : '') + '" data-ch-action="log">' + (isClass ? '수업·스파링 기록' : '기록 남기기') + '</button>' +
      '<button type="button" class="ch-btn' + (!isClass ? ' primary' : '') + '" data-ch-action="review">복습 시작</button>' +
      '<button type="button" class="ch-btn' + (isClass && !primaryLog ? ' primary' : '') + '" data-ch-action="video">오늘 영상 보기</button>' +
      '</div>';

    mount.innerHTML =
      '<div class="ch-hero' + (isClass ? ' is-class' : ' is-rest') + '">' +
        '<div class="ch-hero-top">' +
          '<span class="ch-date">' + now.m + '월 ' + now.d + '일 ' + DAY_KO[now.dow] + '요일</span>' +
          '<span class="ch-phase">' + esc(phase) + '</span>' +
        '</div>' +
        '<div class="ch-count">' +
          '<span class="ch-count-label">' + (nc?.state === 'during' ? '지금' : '다음 수업까지') + '</span>' +
          '<strong class="ch-count-value" id="chCountdown">' + esc(countdownText(nc)) + '</strong>' +
          '<span class="ch-count-sub">' + esc(ncLine) + ' · 월·수·금 10:00–11:30</span>' +
        '</div>' +
        '<div class="ch-coach">' +
          '<span class="ch-avatar" aria-hidden="true">코치</span>' +
          '<div><b>블랙벨트 코치의 한마디</b><p>' + esc(msg) + '</p></div>' +
        '</div>' +
      '</div>' +
      '<div class="ch-mission">' +
        '<span class="ch-kicker">오늘의 미션 · ' + esc(tech) + (weekLabel ? ' · ' + esc(weekLabel) : '') + '</span>' +
        '<p>' + esc(goal || '이번 주 목표가 준비되면 여기에 표시됩니다.') + '</p>' +
      '</div>' +
      actions +
      focus +
      '<div class="ch-tiles">' +
        statTile('수업 기록 연속', streak.streak + '<small>회</small>', streak.streak ? '수업일마다 기록을 이어 가는 중' : (logDates().has(now.date) ? '오늘 기록 저장됨 · 수업일(월·수·금) 기록으로 이어집니다' : '수업일(월·수·금)에 기록하면 1회부터 시작'), '#classLogSection', streak.streak >= 3 ? 'good' : '') +
        '<div class="ch-tile ch-tile-static"><span class="ch-tile-label">이번 주 수업 기록</span><span class="ch-dots">' + dots + '</span><small class="ch-tile-sub">월·수·금 기록 여부</small></div>' +
        statTile('이번 주 드릴 체크', drillValue, drills.total ? drillPct + '% 완료 · 연습 프로그램에서 체크' : '이번 주 드릴 정보 없음', '#summarySection') +
        statTile('복습 퀴즈', reviewValue, reviewSub, '#reviewSection', review.due > 0 ? 'warn' : 'good') +
        statTile('체중 · 80→75 kg', weightValue, weightSub, '#weightSection', weightTone) +
        statTile('오늘 식단 목표', diet.value + '<small> kcal</small>', diet.sub, '#dietSection') +
      '</div>';

    const sec = $('#today');
    if (sec) sec.classList.add('ch-ready');
  }

  function restPlan(dow) {
    if (dow === 2) return '하체·고관절·무릎 근력 30~40분';
    if (dow === 4) return '등·그립·목·코어 30~40분';
    if (dow === 6) return '솔로 드릴과 모빌리티 20~30분';
    return '휴식과 가벼운 산책, 잠 충분히';
  }

  function refresh() {
    const mount = $('#todayMount');
    if (mount) renderToday(mount);
  }

  /* ---------- 이동 ---------- */
  function openFoldOf(el) {
    let node = el;
    while (node && node !== document.body) {
      if (node.tagName === 'DETAILS' && !node.open) node.open = true;
      node = node.parentElement;
    }
  }
  function goTo(id, focus) {
    let target = document.getElementById(id);
    if (!target && id === 'today') target = $('#todaySection');
    if (!target) return false;
    openFoldOf(target);
    if (target.tagName === 'DETAILS') target.open = true;
    const inner = target.matches('details') ? target : target.querySelector(':scope > details.ui-fold');
    if (inner && !inner.open) inner.open = true;
    requestAnimationFrame(() => {
      target.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      if (focus) {
        const f = target.querySelector('input:not([type=hidden]), textarea');
        if (f) setTimeout(() => f.focus({ preventScroll: true }), 450);
      }
    });
    return true;
  }

  function watchTodayVideo() {
    const guide = $('#guideMainVideo');
    if (guide) {
      const memberLink = guide.querySelector('a.video-link');
      guide.scrollIntoView({ block: 'start', behavior: 'smooth' });
      if (memberLink) return; // 회원 전용 영상은 기존 링크(YouTube 앱)로 열도록 위치만 안내
      return;
    }
    goTo('summarySection') || goTo('weekSection');
  }

  /* ---------- 접이식 섹션 ---------- */
  const folds = {
    overviewSection: { key: 'overview', def: () => false },
    reviewSection: { key: 'review', def: (now) => !CLASS_DAYS.includes(now.dow) },
    gameplanSection: { key: 'gameplan', def: () => false },
    classLogSection: { key: 'logs', def: () => false },
    roadmapSection: { key: 'roadmap', def: () => false },
    learningChannelsSection: { key: 'channels', def: () => false },
    diagnosticPanel: { key: 'diagnostic', def: () => false }
  };

  function readFolds() {
    const v = readJSON(FOLD_KEY, {});
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  }
  function saveFold(key, open) {
    try {
      const v = readFolds();
      v[key] = !!open;
      localStorage.setItem(FOLD_KEY, JSON.stringify(v));
    } catch (error) { /* 저장 못 해도 접기는 동작 */ }
  }

  function foldSection(id) {
    const sec = document.getElementById(id);
    const cfg = folds[id];
    if (!sec || !cfg || sec.dataset.uiFold === '1') return;
    const head = sec.querySelector(':scope > .section-head') || sec.querySelector(':scope > .diagnostic-card > .diag-head');
    if (!head && id !== 'diagnosticPanel') return;
    sec.dataset.uiFold = '1';
    const details = document.createElement('details');
    details.className = 'ui-fold';
    details.dataset.fold = cfg.key;
    const summary = document.createElement('summary');
    summary.className = 'ui-fold-summary';
    const body = document.createElement('div');
    body.className = 'ui-fold-body';

    if (id === 'diagnosticPanel') {
      const card = sec.querySelector(':scope > .diagnostic-card');
      if (!card) return;
      const h = card.querySelector('.diag-head-copy');
      summary.innerHTML = '<span class="ui-fold-title">3개월 주기 진단</span><span class="ui-fold-sub">' + esc(clean($('#diagNext')?.textContent || '')) + '</span><span class="ui-fold-chev" aria-hidden="true"></span>';
      sec.insertBefore(details, card);
      details.appendChild(summary);
      details.appendChild(body);
      body.appendChild(card);
    } else {
      const h2 = head.querySelector('h2');
      const p = head.querySelector('p');
      const title = id === 'classLogSection' ? '수업·스파링 후 30초 기록' : clean(h2?.textContent || '');
      const sub = id === 'classLogSection' ? '수업 기록과 스파링 로그를 한곳에서' : clean(p?.textContent || '');
      summary.innerHTML = '<span class="ui-fold-title" id="' + esc(h2?.id || '') + '">' + esc(title) + '</span>' +
        (sub ? '<span class="ui-fold-sub">' + esc(sub) + '</span>' : '') +
        '<span class="ui-fold-chev" aria-hidden="true"></span>';
      if (h2) h2.removeAttribute('id');
      Array.from(sec.childNodes).forEach((n) => { if (n !== head) body.appendChild(n); });
      head.remove();
      sec.appendChild(details);
      details.appendChild(summary);
      details.appendChild(body);
      if (h2?.id) sec.setAttribute('aria-labelledby', h2.id);
    }

    const saved = readFolds()[cfg.key];
    details.open = typeof saved === 'boolean' ? saved : cfg.def(kstNow());
    details.addEventListener('toggle', () => {
      if (details.dataset.silent === '1') return;
      saveFold(cfg.key, details.open);
    });
  }

  function mergeLogs() {
    const cls = $('#classLogSection');
    const spar = $('#sparringLogSection');
    if (!cls || !spar || spar.dataset.merged === '1') return;
    const host = cls.querySelector(':scope > details.ui-fold > .ui-fold-body') || cls;
    spar.dataset.merged = '1';
    const clMount = $('#clMount');
    if (clMount && !clMount.previousElementSibling?.classList?.contains('ui-subhead')) {
      clMount.insertAdjacentHTML('beforebegin', '<h3 class="ui-subhead">수업 후 기록 <small>된 것 · 막힌 것 · 당한 것</small></h3>');
    }
    const sparHead = spar.querySelector(':scope > .section-head');
    if (sparHead) sparHead.remove();
    spar.insertAdjacentHTML('afterbegin', '<h3 class="ui-subhead">스파링 직후 기록 <small>시도 · 성공 · 막힌 지점 한 줄</small></h3>');
    host.appendChild(spar);
  }

  function foldFilters() {
    const filters = $('.filters');
    if (!filters || filters.dataset.uiFold === '1') return;
    filters.dataset.uiFold = '1';
    const details = document.createElement('details');
    details.className = 'ui-filter-fold';
    const summary = document.createElement('summary');
    summary.innerHTML = '<span>자료 찾기 · 월, 유형, 검색, 태그</span><span class="ui-fold-chev" aria-hidden="true"></span>';
    const body = document.createElement('div');
    body.className = 'ui-filter-body';
    Array.from(filters.childNodes).forEach((n) => body.appendChild(n));
    details.appendChild(summary);
    details.appendChild(body);
    filters.appendChild(details);
    const saved = readFolds().filters;
    details.open = typeof saved === 'boolean' ? saved : false;
    details.addEventListener('toggle', () => saveFold('filters', details.open));
  }

  /* ---------- 내비게이션 ---------- */
  const NAV = [
    ['today', '오늘'],
    ['weekSection', '이번 주'],
    ['summarySection', '단계·연습'],
    ['classLogSection', '기록'],
    ['reviewSection', '복습'],
    ['gameplanSection', '게임플랜'],
    ['trainingSection', '훈련표'],
    ['dietSection', '식단'],
    ['weightSection', '체중']
  ];

  function buildNav() {
    const nav = $('.td-nav');
    if (!nav || nav.dataset.coach === '1') return;
    nav.dataset.coach = '1';
    nav.setAttribute('aria-label', '섹션 바로가기');
    nav.innerHTML = NAV.map(([id, label]) => '<a href="#' + id + '" data-nav-id="' + id + '">' + label + '</a>').join('');
    const holder = nav.closest('.td-nav-holder') || nav;
    holder.classList.add('ui-nav-sticky');
  }

  function buildBottomNav() {
    if ($('#uiBottomNav')) return;
    const bar = document.createElement('nav');
    bar.id = 'uiBottomNav';
    bar.className = 'ui-bottom-nav';
    bar.setAttribute('aria-label', '빠른 이동');
    bar.innerHTML = [
      ['today', '오늘'],
      ['weekSection', '이번 주'],
      ['classLogSection', '기록'],
      ['reviewSection', '복습'],
      ['trainingSection', '훈련·식단']
    ].map(([id, label]) => '<a href="#' + id + '" data-nav-id="' + id + '"><b>' + label + '</b></a>').join('');
    document.body.appendChild(bar);
  }

  function setupAll() {
    buildNav();
    buildBottomNav();
    foldFilters();
    ['overviewSection', 'reviewSection', 'gameplanSection', 'classLogSection'].forEach(foldSection);
    mergeLogs();
    ['roadmapSection', 'learningChannelsSection', 'diagnosticPanel'].forEach(foldSection);
    arrange();
  }

  function arrange() {
    // 순서: 코치 홈 → 이번 주 학습 → 기록/복습/게임플랜 → 훈련/식단/체중 → 나머지
    const main = $('#main');
    const today = $('#today');
    if (!main || !today || main.dataset.arranged === '1') return;
    const td = $('#trainingDietMount');
    if (!td || !$('#trainingSection')) return;
    main.dataset.arranged = '1';
    const extras = $('#extrasMount');
    [extras, td].forEach((holder) => {
      if (!holder || holder.parentElement !== main) return;
      while (holder.firstChild) main.insertBefore(holder.firstChild, holder);
      holder.remove();
    });
    const order = ['today', 'overviewSection', 'briefingSection', 'weekSection', 'summarySection', 'videoSection', 'sourceSection', 'plannedSection',
      'classLogSection', 'reviewSection', 'gameplanSection', 'trainingSection', 'dietSection', 'weightSection',
      'roadmapSection', 'learningChannelsSection', 'selfTestSection', 'diagnosticPanel', 'installHint'];
    let ref = null;
    order.forEach((id) => {
      const el = document.getElementById(id);
      if (!el || el.parentElement !== main) return;
      if (ref) ref.after(el);
      else main.insertBefore(el, main.firstChild.nextSibling && main.firstChild.id === 'appError' ? main.firstChild.nextSibling : main.firstChild);
      ref = el;
    });
  }

  /* ---------- 이벤트 ---------- */
  function bind() {
    document.addEventListener('click', (event) => {
      const navLink = event.target.closest('[data-nav-id]');
      if (navLink) {
        event.preventDefault();
        event.stopPropagation();
        const id = navLink.dataset.navId;
        goTo(id);
        try { history.replaceState(null, '', '#' + id); } catch (error) { /* ignore */ }
        return;
      }
      const tile = event.target.closest('[data-ch-go]');
      if (tile) {
        event.preventDefault();
        goTo(tile.dataset.chGo);
        return;
      }
      const act = event.target.closest('[data-ch-action]');
      if (act) {
        const a = act.dataset.chAction;
        if (a === 'log') goTo('classLogSection', true);
        if (a === 'review') goTo('reviewSection');
        if (a === 'video') watchTodayVideo();
        return;
      }
      const sparLink = event.target.closest('a[href="#sparringLogSection"]');
      if (sparLink) {
        event.preventDefault();
        goTo('sparringLogSection', true);
      }
    }, true);

    document.addEventListener('submit', () => setTimeout(refresh, 50));
    document.addEventListener('click', (event) => {
      if (event.target.closest('[data-cl-del], [data-log-delete], input[data-drill], [data-quiz-grade]')) setTimeout(refresh, 80);
    });
    document.addEventListener('change', (event) => {
      if (event.target.matches('input[data-drill]')) setTimeout(refresh, 50);
    });
    window.addEventListener('storage', refresh);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    window.addEventListener('hashchange', () => {
      const id = location.hash.slice(1);
      if (!id) return;
      setTimeout(() => {
        const el = document.getElementById(id);
        if (el) openFoldOf(el);
        if (id === 'sparringLogSection') goTo('sparringLogSection');
      }, 0);
    });
    setInterval(() => {
      const el = $('#chCountdown');
      if (el) el.textContent = countdownText(nextClass(kstNow()));
    }, 30000);
  }

  function trackInitialAnchor() {
    const id = location.hash.slice(1);
    if (!['today', 'trainingSection', 'dietSection', 'weightSection', 'sparringLogSection', 'classLogSection', 'gameplanSection', 'reviewSection'].includes(id)) return;
    let cancelled = false;
    const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    const stop = () => {
      cancelled = true;
      clearInterval(timer);
      events.forEach((e) => window.removeEventListener(e, stop));
      window.removeEventListener('hashchange', stop);
    };
    let ticks = 0;
    const correct = () => {
      ticks += 1;
      if (cancelled) return;
      const el = document.getElementById(id);
      if (el && $('#main')?.dataset.arranged === '1' && el.getClientRects().length) {
        openFoldOf(el);
        const top = el.getBoundingClientRect().top;
        const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
        const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
        if (Math.abs(top - margin) > 3 && !(atBottom && top > margin)) {
          window.scrollTo({ top: Math.max(0, window.scrollY + top - margin), behavior: 'instant' });
        }
      }
      if (ticks >= 24) stop();
    };
    const timer = setInterval(correct, 250);
    events.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    window.addEventListener('hashchange', stop);
  }

  function boot() {
    bind();
    trackInitialAnchor();
    loadData().then(() => {
      setupAll();
      refresh();
      // 다른 스크립트가 늦게 섹션을 만들 수 있어 몇 번 더 정리합니다.
      let tries = 0;
      const timer = setInterval(() => {
        tries += 1;
        setupAll();
        if ($('#todayMount') && !$('#todayMount .ch-hero')) refresh();
        if (tries >= 12) clearInterval(timer);
      }, 400);
      const id = location.hash.slice(1);
      if (id) {
        setTimeout(() => {
          const el = document.getElementById(id);
          if (!el) return;
          openFoldOf(el);
          if (id === 'today' || id === 'sparringLogSection' || folds[id]) goTo(id === 'today' ? 'today' : id);
        }, 600);
      }
    });
  }

  window.BJJCoachHome = { renderToday, refresh, goTo };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

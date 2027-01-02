(function () {
  'use strict';

  const KEY = 'bjj-weight-log';
  const START = 80;
  const TARGET = 75;
  const DAYS = ['월', '화', '수', '목', '금', '토', '일'];
  const TYPES = ['수업 1시간 30분', '하체·무릎 근력', '수업 1시간 30분', '그립·목·코어', '수업 1시간 30분', '솔로 드릴', '휴식'];
  const arr = (v) => Array.isArray(v) ? v : [];
  const obj = (v) => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const txt = (v) => typeof v === 'string' || typeof v === 'number' ? String(v) : '';
  const esc = (v) => txt(v).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
  const p = (v, cls = '') => v ? '<p' + (cls ? ' class="' + cls + '"' : '') + '>' + esc(v) + '</p>' : '';
  const ul = (items) => '<ul>' + items.filter(Boolean).map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>';
  const $ = (s) => document.querySelector(s);

  function today() {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date());
    const get = (t) => parts.find((x) => x.type === t).value;
    return get('year') + '-' + get('month') + '-' + get('day');
  }
  function validDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const d = new Date(s + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }
  function addDays(s, n) {
    const d = new Date(s + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function dayIndex(s) {
    return (new Date(s + 'T00:00:00Z').getUTCDay() + 6) % 7;
  }
  function monday(s) { return addDays(s, -dayIndex(s)); }
  function shortDate(s) { return Number(s.slice(5, 7)) + '.' + Number(s.slice(8, 10)); }
  const fmt = (n) => Number(n).toFixed(1);

  /* ---------- 체중 저장과 동기화 ---------- */
  function cleanWeights(value) {
    const out = {};
    Object.entries(obj(value)).forEach(([date, kg]) => {
      if (validDate(date) && typeof kg === 'number' && Number.isFinite(kg) && kg >= 30 && kg <= 250) out[date] = kg;
    });
    return out;
  }
  function readJSON(key) {
    try { return obj(JSON.parse(localStorage.getItem(key) || '{}')); }
    catch (error) { return {}; }
  }
  function readWeights() { return cleanWeights(readJSON(KEY)); }

  function exportSync() {
    const weights = readWeights();
    const clock = obj(readJSON('bjj-sync-clock').weights);
    return Object.keys(weights).length || Object.keys(clock).length ? { weights } : {};
  }

  // clock 객체는 기존 병합 함수에서 전달받아 함께 저장합니다.
  function mergeWeights(remote, clock) {
    const remoteObj = obj(remote);
    const rc = obj(obj(remoteObj.clock).weights);
    const hasData = Object.prototype.hasOwnProperty.call(remoteObj, 'weights');
    // 이전 버전의 백업은 체중 기록을 포함하지 않으므로 기존 기록을 유지합니다.
    if (!hasData) return;
    const local = readWeights();
    const incoming = cleanWeights(remoteObj.weights);
    const lc = { ...obj(clock.weights) };
    const keys = new Set([...Object.keys(incoming), ...Object.keys(rc)]);
    keys.forEach((date) => {
      if (!validDate(date)) return;
      const lt = Number(lc[date]) || 0;
      const rt = Number(rc[date]) || 0;
      if (rt > lt) {
        if (Object.prototype.hasOwnProperty.call(incoming, date)) local[date] = incoming[date];
        else delete local[date];
        lc[date] = rt;
      } else if (rt === lt && rt === 0 && incoming[date] !== undefined && local[date] === undefined) {
        local[date] = incoming[date];
      }
    });
    localStorage.setItem(KEY, JSON.stringify(local));
    clock.weights = lc;
  }

  /* ---------- 주간 훈련표 ---------- */
  let context = null;
  let contentKey = '';
  let selectedDay = dayIndex(today());

  const STAGES = {
    1: {
      name: '베이직', sets: '2세트', effort: '3~4회 더 할 수 있을 때 멈추세요.',
      note: '동작을 정확하게 익히는 주입니다. 보조운동은 각 2세트로 하고, 3~4회를 더 할 수 있는 여유를 남기세요.',
      main: '저항 없이 천천히 시작 자세부터 마무리까지 순서를 따라 해 보세요.',
      drill: 0
    },
    2: {
      name: '디테일', sets: '2~3세트', effort: '2~3회 더 할 수 있을 때 멈추세요.',
      note: '1주차 동작이 편했다면 한 세트를 늘리거나 반복을 두 번씩 늘리세요. 중량과 반복을 동시에 올리지는 마세요.',
      main: '핵심 디테일 하나를 정해, 반복할 때마다 손·발·무릎 위치를 확인하세요.',
      drill: 1
    },
    3: {
      name: '심화', sets: '3세트', effort: '2회 더 할 수 있을 때 멈추세요.',
      note: '자세가 무너지지 않는 범위에서 이번 달 중 운동량이 가장 많은 주입니다. 다음 날 수업에 피로가 남으면 한 세트를 줄이세요.',
      main: '파트너에게 가벼운 저항을 부탁하고, 막히는 순간과 다시 성공할 수 있는 각도를 찾으세요.',
      drill: 2
    },
    4: {
      name: '연습 및 롤링', sets: '1~2세트', effort: '3~4회 이상 할 수 있는 여유를 남기세요.',
      note: '롤링에 체력을 남겨 두도록 보조운동을 줄입니다. 기존 근력운동도 각 1~2세트만 하고, 화요일은 선택한 주차의 전체 운동 대신 아래 순서 중 앞에서부터 30분 안에 끝내세요.',
      main: '스파링에서 이번 달 기술을 시도할 수 있는 상황을 찾고, 시도 횟수와 성공 횟수를 기록하세요.',
      drill: 0
    }
  };
  STAGES[4].note = '롤링에 체력을 남기도록 보조운동을 줄이는 디로드 주입니다. 기존 수업 주차별 근력운동도 각 1~2세트만 하고, 화·목 운동은 30분 안에 마치세요.';

  function stageOf(w) {
    const s = txt(w.curriculum_stage);
    if (s.includes('롤링') || s.includes('디로드')) return 4;
    if (s.includes('심화')) return 3;
    if (s.includes('디테일')) return 2;
    if (s.includes('베이직')) return 1;
    return STAGES[Number(w.week_number)] ? Number(w.week_number) : 1;
  }

  function itemHTML(time, name, prescription, detail, fromData) {
    return '<li><div class="td-item-head"><b>' + (time ? '<span class="td-time">' + esc(time) + '</span>' : '') +
      esc(name) + '</b>' + (prescription ? '<span class="td-rx">' + esc(prescription) + '</span>' : '') + '</div>' +
      (detail ? p(detail) : '') + (fromData ? '<span class="td-source">이번 주차 프로그램</span>' : '') + '</li>';
  }
  function list(items) { return '<ul class="td-exercises">' + items.join('') + '</ul>'; }
  function block(title, body) { return '<div class="td-block"><h4>' + esc(title) + '</h4>' + body + '</div>'; }
  function details(title, body, cls = '') {
    return '<details class="td-details ' + cls + '"><summary>' + esc(title) + '</summary><div class="td-details-body">' + body + '</div></details>';
  }
  function goal(title, value) {
    return value ? '<div class="td-goal"><b>' + esc(title) + '</b>' + p(value) + '</div>' : '';
  }
  function exerciseData(items, stage, kind) {
    return arr(items).map((x) => {
      if (typeof x === 'string') return itemHTML('', x, '', '', true);
      const e = obj(x);
      let rx = txt(e.prescription);
      if (kind === 'preclass') rx = '가볍게 1세트 이내';
      else if (kind === 'strength' && stage === 4) rx = '1~2세트로 줄이기' + (rx ? ' (원래 ' + rx + ')' : '');
      return e.name ? itemHTML('', txt(e.name), rx, txt(e.purpose), true) : '';
    }).filter(Boolean);
  }

  function data() {
    const month = obj(context && context.month);
    const week = obj(context && context.week);
    const technique = obj(month.technique);
    return {
      month, week,
      name: txt(technique.name_ko) || '이번 달 기술',
      stage: stageOf(week),
      cond: obj(week.conditioning_program),
      brief: obj(week.mat_briefing),
      practice: obj(week.practice_program)
    };
  }

  function preclass(d) {
    const warm = exerciseData(d.cond.warmup, d.stage, 'preclass');
    return block('수업 전 10분 · 워밍업과 가동성', list([
      itemHTML('0–2분', '제자리 걷기와 캣카우', '', '처음에는 천천히 걷고, 네발 자세에서 등과 허리를 부드럽게 움직이세요.'),
      itemHTML('2–4분', '발목·고관절·목 준비', '', '뒤꿈치를 바닥에 둔 채 무릎을 발끝 방향으로 좌우 각 8회 움직이세요. 목은 돌리거나 꺾지 말고, 손바닥을 이마와 옆머리에 대고 가볍게 버티세요.'),
      ...(warm.length
        ? [itemHTML('4–8분', '이번 주 ' + d.name + ' 맞춤 워밍업', '', '아래 동작을 4분에 나눠 가볍게 한 세트씩 하세요. 수업 전에 전체 세트를 모두 할 필요는 없습니다.') ]
        : [itemHTML('4–8분', '90/90 고관절 전환과 글루트 브리지', '', '앉아서 양 무릎을 좌우로 천천히 옮기고, 누워서 엉덩이를 8~10회 들어 올리세요.')]),
      itemHTML('8–10분', '가벼운 새우빼기와 테크니컬 스탠드업', '', '양쪽으로 천천히 움직이세요. 무릎이 아프지 않은 범위에서 끝내고, 수업 전에 숨이 찰 정도로 힘들게 하지 마세요.')
    ]) + (warm.length ? details('이번 주 맞춤 워밍업 보기', list(warm)) : ''));
  }

  function classDay(i, d) {
    const drills = arr(d.practice.drills).map(obj);
    const planned = d.week.status === 'planned';
    const st = STAGES[d.stage];
    const dayGoal = i === 0
      ? (d.stage === 4 ? '이번 달 기술을 천천히 복습하고, 지난 3주 동안 가장 자주 막힌 지점을 하나 고르세요.' : st.main)
      : i === 2
        ? (d.stage === 1 ? '월요일에 어색했던 한 동작을 다시 연습하세요. 도복과 노기에서 잡는 위치가 어떻게 달라지는지도 확인하세요.'
          : d.stage === 4 ? '막혔던 지점에서 시작해, 파트너의 가벼운 저항에 맞춰 다시 연결해 보세요.'
          : '파트너가 프레임을 만들거나 몸을 돌리면 무리하게 힘을 쓰지 말고 각도를 바꿔 보세요. 같은 상황에서 두세 번 반복해 확인하세요.')
        : (d.stage === 1 ? '스파링 한두 라운드에서 이번 기술을 쓸 수 있는 상황이 언제 나오는지 살펴보세요.'
          : d.stage === 4 ? '처음 한 라운드는 이번 달 기술의 포지셔널 스파링으로 시작하고, 이후 일반 스파링에서 연결할 수 있는지 확인하세요.'
          : '스파링에서 이번 기술을 최소 두 번 시도해 보세요. 성공 여부보다 어떤 상황에서 시작했고 어디서 막혔는지 기억하세요.');

    let drill = '';
    if (drills.length) {
      const idx = i === 0 ? 0 : i === 2 ? Math.min(1, drills.length - 1) : Math.min(2, drills.length - 1);
      const x = drills[idx];
      drill = '<div class="td-goal"><b>오늘 확인할 드릴</b><p><strong>' + esc(x.title) + '</strong></p>' +
        (x.detail ? details('드릴 방법 보기', p(x.detail)) : '') + '</div>';
    } else if (arr(d.week.planned_focus).length) {
      const focus = arr(d.week.planned_focus).map(txt);
      drill = goal(planned ? '공개 전 예정된 학습 포인트' : '이번 주 학습 포인트', focus[Math.min(i / 2, focus.length - 1)]);
    }

    let extra = '';
    if (i === 0) {
      extra += goal('이번 주 목표', txt(d.brief.goal) || txt(d.week.subtopic));
    } else if (i === 2) {
      const compactBrief = Boolean(txt(d.brief.body_cue));
      if (compactBrief) {
        extra += goal('오늘 기억할 느낌', txt(d.brief.body_cue));
        if (txt(d.brief.avoid_mistake)) extra += goal('피할 실수', txt(d.brief.avoid_mistake));
        if (txt(d.brief.entry_note)) extra += goal('도복·노기 차이', txt(d.brief.entry_note));
      } else {
        extra += goal('핵심 디테일', txt(d.brief.key_detail) || txt(d.week.subtopic));
      }
      const gi = compactBrief ? '' : txt(d.brief.entry_gi), nogi = compactBrief ? '' : txt(d.brief.entry_nogi);
      if (gi || nogi) extra += details('도복·노기 진입 차이', goal('도복 (Gi)', gi) + goal('노기 (No-Gi)', nogi));
    } else {
      extra += goal('스파링 과제', txt(d.practice.sparring_mission) || txt(d.brief.sparring_cue) || (d.name + '에 들어갈 기회를 만들고, 시도한 횟수와 막힌 지점을 기록하세요.'));
    }

    return preclass(d) + block('체육관 수업 90분 · ' + d.name, p(dayGoal) +
      '<p class="td-note">관장님의 수업 순서를 먼저 따르세요. 연습 시간에 파트너에게 남은 몇 분만 이 목표를 해 보자고 부탁하면 됩니다.</p>' +
      drill + extra) +
      block('수업 후', p(i === 4
        ? '이번 주에 성공한 동작 하나와 막힌 동작 하나를 스파링 로그에 적으세요. 물과 단백질을 챙기고, 내일 솔로 드릴에서 다시 볼 장면을 정하세요.'
        : '물을 마시고 단백질이 든 식사를 챙기세요. 막힌 지점이 있었다면 스파링 로그에 한 줄만 남기세요.') +
        '<a class="td-link" href="#sparringLogSection">스파링 로그 쓰기 →</a>');
  }

  function tuesday(d) {
    const st = STAGES[d.stage];
    const strength = exerciseData(d.cond.strength, d.stage, 'strength');
    const light = d.stage === 4;
    const rx = (n) => n + ' × ' + st.sets;
    const main = strength.length ? strength : [
      itemHTML('', '스플릿 스쿼트 또는 맨몸 스쿼트', rx('좌우 각 8~10회'), '무릎이 발끝과 같은 방향을 향하게 앉았다 일어나세요.'),
      itemHTML('', '데드버그', rx('좌우 각 8회'), '허리가 뜨지 않게 유지하며 반대쪽 팔과 다리를 뻗으세요.')
    ];
    return p(light
      ? '약 30분 · 디로드. 이번 주 근력운동은 1~2세트만 하고, 시간이 부족하면 추가 운동을 한 세트씩만 하세요.'
      : '약 35~40분 · 휴식은 세트 사이 45~60초입니다. 이번 주 근력운동을 본운동으로 사용하므로 중복해서 더 하지 마세요.') +
      block('5분 · 준비 운동', p('가벼운 제자리 걷기와 고관절 돌리기로 시작하세요. 첫 세트는 가벼운 강도로 합니다.')) +
      block('본운동 · ' + (txt(d.cond.title) || d.name + ' 근력'), list(main)) +
      block('추가 운동 · 고관절, 무릎, 후면 사슬', list([
        itemHTML('', '내전근 스퀴즈 글루트 브리지', rx('10~12회'), '무릎 사이에 수건이나 공을 끼우고 가볍게 누르세요. 발뒤꿈치로 바닥을 밀며 엉덩이를 들고, 허리를 꺾지 마세요. 하프가드에서 상대 다리를 끼우는 힘을 기릅니다.'),
        itemHTML('', '한 발 루마니안 데드리프트', rx('좌우 각 8회'), '물병 두 개나 맨몸으로 시작하세요. 무릎을 살짝 굽히고 엉덩이를 뒤로 보내며 등을 곧게 유지합니다. 무릎이 발끝 방향에서 안쪽으로 무너지지 않게 하세요.'),
        itemHTML('', '밴드 사이드 워크 또는 사이드 클램', rx('좌우 각 10~12회'), '무릎 위에 밴드를 걸고 반쯤 앉아 옆으로 이동하세요. 밴드가 없으면 옆으로 누워 발뒤꿈치를 붙인 채 위쪽 무릎을 여세요.')
      ].slice(0, strength.length >= 4 || light ? 2 : 3))) +
      p('이번 주 근력운동과 추가 운동을 합쳐 30분 안에 마치세요. 운동이 많으면 서로 다른 부위의 운동을 번갈아 하거나 세트를 하나씩 줄이세요. ' + st.effort, 'td-note') +
      block('마지막 2~3분 · 정리', p(txt(d.cond.recovery_tip) || '고관절 앞쪽과 허벅지 안쪽을 좌우 각 30초씩 부드럽게 스트레칭하세요.'));
  }

  function thursday(d) {
    const st = STAGES[d.stage];
    const rx = (n) => n + ' × ' + st.sets;
    const warm = exerciseData(d.cond.warmup, d.stage, 'preclass');
    return p((d.stage === 4 ? '약 30분 · 디로드.' : '약 30~40분.') + ' 금요일 수업에 손이 피로하지 않도록 악력을 끝까지 소진하지 마세요.') +
      block('5분 · 준비 운동', warm.length
        ? p('이번 주 워밍업을 5분 동안 가볍게 반복하세요.') + list(warm)
        : p('팔 돌리기, 캣카우, 밴드 풀 어파트를 가볍게 진행하세요.')) +
      block('본운동 · 등, 후면 사슬, 그립', list([
        itemHTML('', '도복·수건 그립 인버티드 로우 또는 밴드 로우', rx('8~12회'), '안정적으로 고정된 봉이나 밴드를 사용하세요. 팔꿈치를 뒤로 당기며 어깨뼈를 모으고, 목을 앞으로 빼지 마세요.'),
        itemHTML('', '수건 홀드', rx('15~20초'), '수건이나 도복을 양손으로 잡고 서로 반대 방향으로 당겨 버티세요. 손가락 두 개만 걸지 말고 손 전체로 잡으세요.'),
        itemHTML('', '고무밴드 손가락 벌리기', rx('10~15회'), '다섯 손가락에 고무밴드를 걸고 천천히 벌렸다가 돌아오세요. 도복을 많이 잡는 날 이후 손의 균형을 맞추는 운동입니다.'),
        itemHTML('', '사이드 플랭크', rx(d.stage === 4 ? '좌우 각 15~20초' : '좌우 각 20~30초'), '니쉴드를 유지할 때처럼 옆구리로 버티세요. 힘들면 아래쪽 무릎을 바닥에 대세요.'),
        itemHTML('', '글루트 브리지 정지', rx('15~20초'), '발뒤꿈치와 엉덩이로 힘을 주고, 상대가 하프가드 위에서 눌러도 골반을 움직일 수 있도록 엉덩이와 햄스트링을 쓰세요.'),
        itemHTML('', '목 등척성 운동', '앞·뒤·좌·우 각 5초 × ' + (d.stage === 4 ? '1회' : '2~3회'), '손바닥으로 머리를 가볍게 밀고, 목으로 같은 정도의 힘을 줘서 머리는 움직이지 않게 하세요. 머리가 움직이거나 통증이 생길 정도로 밀지 마세요.')
      ])) +
      p('시간이 부족하면 각 운동의 세트를 하나씩 줄이세요. ' + st.effort, 'td-note') +
      block('마지막 2~3분 · 정리', p('손목과 전완을 아프지 않은 범위에서 좌우 각 20~30초 풀고, 어깨를 천천히 움직이세요.'));
  }

  function saturday(d) {
    const moves = arr(obj(d.week.action_guide).steps).map(obj).map((x) => txt(x.title)).filter(Boolean);
    const focus = moves.length ? moves : arr(d.week.planned_focus).map(txt);
    return p('약 20~30분 · ' + (d.stage === 4 ? '이번 주는 20분 정도로 줄이고 모빌리티 위주로 회복하세요.' : '피로를 쌓기보다 이번 주 동작을 머리에 정리하는 날입니다.')) +
      list([
        itemHTML('3분', '가볍게 몸풀기', '', '걷기, 캣카우, 발목 움직이기로 시작하세요.'),
        itemHTML(d.stage === 4 ? '5분' : '7분', '하프가드 연결 솔로 드릴', '', '옆으로 누워 하프가드에서 팔꿈치로 바닥을 짚고 일으켜 오세요. 무릎을 가슴 앞으로 가져와 Z가드처럼 발을 세운 뒤, 엉덩이를 빼는 새우빼기와 테크니컬 스탠드업을 천천히 연습하세요.'),
        itemHTML(d.stage === 4 ? '5분' : '8분', d.name + ' 복습', '', '이번 주차의 메인 영상을 떠올리며 동작을 순서대로 흉내 내거나 말로 설명하세요. 지난 금요일에 막힌 지점부터 다시 보세요.'),
        itemHTML(d.stage === 4 ? '7분' : '5~10분', '모빌리티', '', '고관절 앞쪽, 허벅지 안쪽, 종아리를 좌우 각 30초씩 늘리세요. 튕기듯 늘리지 말고 편하게 호흡하세요.')
      ]) +
      (focus.length ? block('복습할 순서', '<ol>' + focus.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ol>') : '') +
      block('선택 · 가벼운 유산소', p('몸이 괜찮으면 대화가 가능한 속도로 15~20분 걷기나 자전거를 추가하세요. 피로하면 생략해도 됩니다.'));
  }

  function renderDay() {
    const mount = $('#tdDay');
    if (!mount) return;
    const now = dayIndex(today());
    document.querySelectorAll('[data-td-day]').forEach((b) => {
      const i = Number(b.dataset.tdDay);
      b.classList.toggle('active', i === selectedDay);
      b.setAttribute('aria-pressed', String(i === selectedDay));
      const mark = b.querySelector('.td-today');
      if (mark) mark.hidden = i !== now;
    });
    const d = data();
    const i = selectedDay;
    let body;
    if (i === 0 || i === 2 || i === 4) body = classDay(i, d);
    else if (i === 1) body = tuesday(d);
    else if (i === 3) body = thursday(d);
    else if (i === 5) body = saturday(d);
    else body = p('완전한 휴식일입니다. 근력운동이나 드릴을 따로 하지 않아도 됩니다.') +
      ul(['원하면 10~20분 가볍게 산책하세요.', '도복과 래시가드를 세탁하고 다음 주 수업 준비물을 챙기세요.', '다음 주에 하프가드에서 확인할 목표 하나를 정하세요.', '단백질은 수업일과 비슷하게 먹고, 탄수화물은 조금 줄이세요.']) +
      (d.cond.recovery_tip ? goal('이번 주 회복 팁', txt(d.cond.recovery_tip)) : '');
    const titles = ['수업 · 기본 순서 확인', '하체·고관절·무릎 근력', '수업 · 디테일과 상대 반응', '등·그립·목·후면 사슬', '수업 · 스파링에 적용', '솔로 드릴과 모빌리티', '휴식'];
    const durations = ['수업 전 10분 + 수업 90분', d.stage === 4 ? '약 30분' : '약 35~40분', '수업 전 10분 + 수업 90분', d.stage === 4 ? '약 30분' : '약 30~40분', '수업 전 10분 + 수업 90분', d.stage === 4 ? '약 20분' : '약 20~30분', '휴식'];
    mount.innerHTML = '<div class="td-day-head"><h3>' + DAYS[i] + '요일 · ' + esc(titles[i]) + '</h3><span class="td-rx">' + esc(durations[i]) + '</span></div>' + body;
  }

  function renderTraining() {
    const mount = $('#tdTraining');
    if (!mount || !context) return;
    const d = data();
    const isCurrent = d.month.month_id === today().slice(0, 7);
    const monthLabel = txt(d.month.month_id).replace(/^(\d{4})-(\d{2})$/, (_, y, m) => y + '년 ' + Number(m) + '월');
    mount.innerHTML =
      '<div class="td-card td-context"><span class="eyebrow">' + esc(monthLabel) + ' · ' + esc(d.week.label || '') + '</span>' +
      '<h3>' + esc(d.name) + '</h3>' + p(txt(d.week.subtopic)) +
      p(isCurrent ? '위에서 선택한 월과 주차에 맞춰 훈련 내용이 바뀝니다.' : '현재 보고 있는 달의 훈련표입니다. 오늘 날짜의 훈련을 보려면 상단에서 이번 달을 선택하세요.', 'td-note') +
      (d.week.status === 'planned' ? p('이 주차는 아직 공개 전이라 예정된 학습 포인트와 기본 보조운동을 보여 드립니다.', 'td-note') : '') + '</div>' +
      '<div class="td-days" role="group" aria-label="요일별 훈련 선택">' + DAYS.map((day, i) =>
        '<button type="button" data-td-day="' + i + '" class="td-day-btn' + (i % 7 === 0 || i === 2 || i === 4 ? ' is-class' : '') + '" aria-controls="tdDay" aria-pressed="false"><b>' + day + '</b><span>' +
        (i === 0 || i === 2 || i === 4 ? '수업' : i === 1 || i === 3 ? '근력' : i === 5 ? '솔로' : '휴식') +
        '</span><small class="td-today" hidden>오늘</small></button>').join('') + '</div>' +
      '<article class="td-card" id="tdDay" aria-live="polite"></article>' +
      details('하프가드와 연결 가드 연습', p('주 가드는 하프가드입니다. 스파링에서 아래 가드가 되면 한 라운드 정도는 하프가드에서 옆으로 누워 프레임을 만드는 것부터 시작하세요.') +
        ul(['상대가 상체를 일으켜 거리를 두면 니쉴드(Z가드)로 무릎과 정강이를 사이에 넣으세요.', '상대가 일어서면 싱글 레그 X로 한 다리를 잡고, 상대 몸이 내 머리 쪽으로 기울면 X가드로 연결할 수 있는지 보세요.', '상대 상체가 가까이 들어오고 두 다리로 허리를 감을 수 있으면 클로즈드 가드로 돌아오세요.', '이번 달 기술이 패스라면, 아래에서 하프가드를 할 때 상대가 어떤 압박을 쓰는지도 관찰하세요.']) +
        p('한 번에 모든 연결을 연습하지 말고, 한 스파링 라운드에 연결 하나만 시도하세요.')) +
      details('4주 동안 운동량 조절하기', '<ol class="td-stages">' + [1, 2, 3, 4].map((n) =>
        '<li' + (n === d.stage ? ' class="active"' : '') + '><b>' + n + '주차 · ' + STAGES[n].name + (n === d.stage ? ' (보고 있는 주차)' : '') + '</b>' + p(STAGES[n].note) + '</li>').join('') + '</ol>' +
        p('화·목 보조운동은 주짓수 실력을 높이기 위한 준비입니다. 수업에 피로를 남길 정도로 하지 말고, 실패 지점까지 반복하지 마세요.')) +
      details('무릎·목·손가락 부상 예방', ul([
        '무릎: 하프가드에서 상대가 다리를 강하게 끌거나 비틀어 무릎이 아프면 바로 탭하세요. 니쉴드를 세울 때는 발이 바닥에 걸려 무릎만 비틀리지 않게 엉덩이도 함께 움직이세요.',
        '무릎: 스쿼트와 런지에서는 무릎을 발끝 방향으로 움직이세요. 통증이 있는 깊이까지 내려가지 말고, 무릎을 꿇는 동작이 아프면 매트를 덧대세요.',
        '목: 머리로 매트를 짚고 버티거나 목을 세게 돌리지 마세요. 크로스페이스를 받으면 머리만 버티지 말고 손으로 프레임을 만들어 몸 전체를 움직이세요.',
        '손가락: 도복은 가능한 한 네 손가락 전체로 잡고, 상대가 그립을 끊으면 끝까지 매달리지 말고 놓으세요. 손가락을 억지로 껴서 잡는 그립은 피하세요.',
        '손가락: 손가락이 붓거나 아프면 테이프를 감고 무리하기보다 그립 운동을 쉬세요. 테이핑은 통증을 참고 운동하기 위한 방법이 아닙니다.',
        '날카로운 통증, 저림, 관절 부기가 있으면 해당 운동을 멈추세요. 계속되거나 심해지면 진료를 받으세요.'
      ])) +
      details('수면과 회복', ul([
        '하루 7~9시간 주무시고, 가능하면 매일 같은 시간에 자고 일어나세요.',
        '늦은 수업 후에는 샤워하고 조명을 줄이세요. 잠들기 어려우면 오후 늦은 시간의 커피를 줄여 보세요.',
        '수면이 부족하거나 이틀 이상 피로가 심하면 화·목 보조운동을 절반으로 줄이거나 쉬세요.',
        '수업 후 단백질과 탄수화물을 먹고 물을 충분히 마시세요. 회복이 안 되면 감량 속도보다 회복을 우선하세요.'
      ]));
    renderDay();
  }

  /* ---------- 2027년 연간 목표 ---------- */
  const YEAR_START = '2027-01-01';
  const YEAR_END = '2027-12-31';

  function daysInMonth(month) {
    return new Date(Date.UTC(2027, month, 0)).getUTCDate();
  }
  function yearFraction(date) {
    if (date <= YEAR_START) return 0;
    if (date >= YEAR_END) return 1;
    const m = Number(date.slice(5, 7));
    const d = Number(date.slice(8, 10));
    // 각 달의 마지막 날을 해당 월의 목표점으로 맞춥니다.
    return (m - 1 + (d - 1) / (daysInMonth(m) - 1)) / 12;
  }
  function expectedWeight(date) {
    return START - (START - TARGET) * yearFraction(date);
  }
  function monthEnd(m) {
    return '2027-' + String(m).padStart(2, '0') + '-' + String(daysInMonth(m)).padStart(2, '0');
  }
  function monthlyAverages(weights) {
    const groupsByMonth = {};
    Object.keys(weights).sort().forEach((date) => {
      const key = date.slice(0, 7);
      if (!groupsByMonth[key]) groupsByMonth[key] = [];
      groupsByMonth[key].push(weights[date]);
    });
    const out = {};
    Object.entries(groupsByMonth).forEach(([key, values]) => {
      out[key] = { avg: values.reduce((a, b) => a + b, 0) / values.length, count: values.length };
    });
    return out;
  }
  function milestoneHTML(weights, withActual) {
    const monthly = monthlyAverages(weights || {});
    const current = today().slice(0, 7);
    return '<div class="td-milestones">' + Array.from({ length: 12 }, (_, i) => {
      const m = i + 1;
      const key = monthEnd(m).slice(0, 7);
      const actual = monthly[key];
      return '<div class="td-milestone' + (key === current ? ' active' : '') + '"><b>' + m + '월 말</b>' +
        '<span>' + (withActual ? '예상 ' : '약 ') + fmt(expectedWeight(monthEnd(m))) + ' kg</span>' +
        (withActual ? '<small>실제 평균 ' + (actual ? fmt(actual.avg) + ' kg' : '–') + '</small>' : '') +
        '</div>';
    }).join('') + '</div>';
  }

  /* ---------- 식단 ---------- */
  function renderDiet() {
    const mount = $('#tdDiet');
    const isClass = [0, 2, 4].includes(dayIndex(today()));
    mount.innerHTML =
      '<div class="td-card">' +
      '<div class="td-stats">' +
      '<div><span>감량 속도</span><b>월 약 0.4 kg</b><small>주 약 0.1 kg</small></div>' +
      '<div><span>하루 단백질</span><b>130–160 g</b><small>약 1.6–2.2 g/kg</small></div>' +
      '<div><span>하루 열량 (kcal)</span><b>2,100–2,600</b><small>추정치</small></div>' +
      '</div>' +
      '<p>2027년 1월 80 kg에서 시작해 2027년 12월~2028년 1월에 약 75 kg을 목표로 하는 1년 계획입니다. 가장 중요한 것은 훈련 수행 능력과 회복입니다. 천천히 줄여야 스파링에 필요한 힘과 근육을 지킬 수 있으니, 굶거나 땀으로 급하게 빼지 마세요.</p>' +
      '<p class="td-note">키, 나이, 성별 등을 반영하지 않은 추정치입니다. 하루 유지 열량을 약 2,500–2,600 kcal로 가정하고, 하루 약 200–300 kcal만 줄여 유지 열량에 가깝게 시작합니다. 아래 예시의 주간 평균은 하루 약 2,310 kcal입니다. 실제 필요한 열량은 월간 평균 체중 추이를 보고 조절하세요.</p></div>' +

      '<div class="td-grid td-two">' +
      '<article class="td-card' + (isClass ? ' td-current' : '') + '"><div class="td-day-head"><h3>수업일 · 월·수·금</h3>' + (isClass ? '<span class="td-rx">오늘</span>' : '') + '</div>' +
      '<p class="td-big">약 2,300–2,600 kcal</p><p>탄수화물을 더 먹고, 수업 전후에 나눠 드세요.</p>' +
      ul(['하루 예시 약 2,450 kcal (추정)', '단백질 145 g · 탄수화물 약 315 g · 지방 약 68 g', '밥은 평소 한 공기로 먹고, 수업 전 바나나나 떡을 추가하세요.']) + '</article>' +
      '<article class="td-card' + (!isClass ? ' td-current' : '') + '"><div class="td-day-head"><h3>수업 없는 날 · 화·목·토·일</h3>' + (!isClass ? '<span class="td-rx">오늘</span>' : '') + '</div>' +
      '<p class="td-big">약 2,100–2,400 kcal</p><p>밥과 간식의 탄수화물을 줄이고, 단백질은 그대로 유지하세요.</p>' +
      ul(['하루 예시 약 2,200 kcal (추정)', '단백질 145 g · 탄수화물 약 250 g · 지방 약 69 g', '화·목 근력운동 전에는 완전히 굶지 말고 필요하면 밥을 나눠 드세요.']) + '</article>' +
      '</div>' +
      '<p class="td-note td-indent">단백질은 한 끼에 몰아 먹지 말고 3~4회로 나눠 30~40 g씩 드세요. 예를 들어 계란 1개 약 6 g, 익힌 닭가슴살 100 g 약 30 g, 두부 반 모(150 g) 약 12~15 g, 우유 200 ml 약 6 g입니다. 제품과 조리법에 따라 차이가 있습니다.</p>' +

      '<div class="td-card td-year">' +
      '<h3>2027년 월별 목표</h3>' +
      '<p class="td-note">2027년 1월 1일 80 kg에서 12월 말 약 75 kg까지 이어지는 예상치입니다. 한 달 정도 차이가 나더라도 훈련과 회복이 잘되면 서두르지 마세요.</p>' +
      milestoneHTML({}, false) + '</div>' +

      details('하루 식사 예시 · 아침부터 저녁까지', 
        '<div class="td-meals">' +
        meal('아침', [
          '밥 150~200 g + 계란 2개 + 두부 반 모 또는 그릭요거트 150 g + 채소.',
          '수업 없는 날에는 밥을 100~150 g으로 줄이세요.',
          '바쁜 아침에는 우유 200 ml, 계란 2개, 바나나 1개로 대신하고 점심에 부족한 단백질을 채우세요.'
        ]) +
        meal('점심 · 외식', [
          '백반: 고등어구이, 제육볶음, 불고기 등 고기나 생선이 있는 메뉴를 고르세요. 나물은 먹고, 튀김과 밥 추가 공기는 줄이세요.',
          '국밥·설렁탕: 살코기 추가를 주문하고, 국물은 몇 숟가락만 드세요. 밥을 전부 말아 넣지 말고 먹을 만큼만 나눠 드세요.',
          '밥 양: 수업일에는 한 공기(약 200 g), 수업 없는 날에는 2/3공기(약 130~150 g)를 기준으로 하세요.',
          '김밥·샌드위치만 먹는다면 계란이나 닭가슴살을 추가하세요. 탄산음료 대신 물을 드세요.'
        ]) +
        meal('수업 2~3시간 전', [
          '저녁 수업이라면 늦은 오후 간식으로 밥 한 공기 정도의 간단한 식사를 하거나, 바나나 1개와 그릭요거트를 드세요.',
          '점심을 늦은 시간에 먹었다면 점심밥을 한 공기 먹고 수업 전 간식을 줄여도 됩니다.'
        ]) +
        meal('수업 30~60분 전', [
          '배가 고프면 바나나 1개 또는 가래떡 2~3조각처럼 소화하기 쉬운 탄수화물을 조금 드세요.',
          '직전에는 튀김, 김치찌개처럼 기름지거나 자극적인 음식, 많은 양의 밥을 피하세요.'
        ]) +
        meal('수업 후 1~2시간 이내', [
          '수업 전에 저녁을 먹었다면 우유 200~300 ml와 계란 1~2개, 또는 닭가슴살 100 g과 고구마 작은 것 1개를 드세요.',
          '수업 후에 저녁을 먹는다면 아래 저녁을 한 번만 드세요. 저녁과 수업 후 식사를 겹쳐서 추가하지 마세요.'
        ]) +
        meal('저녁', [
          '닭가슴살·고등어·살코기 150~200 g 또는 두부 1모와 달걀 2개에 채소 두 줌을 더하세요.',
          '수업일에는 밥 150~200 g, 수업 없는 날에는 밥 100~150 g을 기준으로 하세요.',
          '늦게 먹더라도 저녁을 통째로 굶지 마세요. 배부름이 부담되면 양을 줄이고 소화하기 쉬운 음식으로 드세요.'
        ]) +
        meal('편의점 선택', [
          '닭가슴살 1~2팩 + 삼각김밥 1개 + 삶은 계란 2개. 수업일에는 바나나나 삼각김밥을 하나 더하세요.',
          '우유 또는 무가당 두유 1개 + 그릭요거트 + 고구마.',
          '도시락은 고기가 있는 메뉴를 고르고, 단백질이 적으면 계란이나 닭가슴살을 추가하세요. 영양성분표에서 단백질과 열량을 먼저 확인하세요.'
        ]) +
        '</div><p class="td-note">위 항목을 모두 더해 먹는 식단이 아닙니다. 하루 식사 시간에 맞춰 한 끼에 하나씩 골라 조합하세요. 하루에 먹은 양이 위 목표보다 적거나 훈련 중 힘이 부족하면 밥, 고구마, 바나나 같은 탄수화물을 조금 더해 훈련에 필요한 에너지를 채우세요. 정확한 식품 열량을 계산하기 어렵다면 매일 세 끼에 손바닥 크기의 단백질 식품을 넣고, 월간 평균 체중으로 조절하세요.</p>') +

      details('수분 섭취', ul([
        '평소 하루 약 2.5~3 L의 음료를 기준으로 삼으세요. 추정치이며, 땀이 많거나 날씨가 더우면 더 마시고 음식에 들어 있는 수분도 고려하세요.',
        '수업 2~3시간 전에 물 400~500 ml를 나눠 마시고, 수업 중에는 쉬는 시간마다 100~200 ml씩 드세요.',
        '수업 후에는 물을 충분히 보충하세요. 땀을 많이 흘렸다면 수업 전후 체중 차이 1 kg당 약 1~1.5 L를 다음 몇 시간에 걸쳐 식사와 함께 마시세요.',
        '소변이 연한 노란색이면 대체로 충분합니다. 한 번에 많은 물을 억지로 마시지는 말고, 수분 감량을 위해 물을 끊지 마세요.',
        '단 음료와 술은 줄이세요. 물병을 책상에 두고 조금씩 자주 마시는 방법이 편합니다.'
      ])) +
      details('체중 확인하는 방법 · 월간 평균', 
        '<ol><li>가능한 매일, 어렵더라도 매주 같은 요일(예: 월요일) 아침에 일어나 화장실에 다녀온 뒤, 식사 전에 같은 체중계로 재세요.</li>' +
        '<li>매일 기록할 수 있으면 한 달 동안 잰 체중의 평균을 계산하세요. 하루나 한 주의 오르내림보다 이번 달과 지난달의 평균을 비교하세요.</li>' +
        '<li>일주일에 한 번만 잰다면 항상 같은 요일과 같은 조건에서 재세요.</li></ol>' +
        ul([
          '월간 평균이 한 달에 약 0.4 kg(주 약 0.1 kg)씩 줄고 훈련 상태가 괜찮으면 그대로 유지하세요.',
          '약 4~6주 동안 평균 체중이 거의 변하지 않으면 먼저 간식, 음료, 외식, 주말 식사를 확인하세요. 그래도 변화가 없으면 하루 약 100~200 kcal를 줄이세요. 수업 전후 식사보다 수업 없는 날의 간식부터 줄이는 것이 좋습니다.',
          '한 달에 1 kg 이상 빠지거나 스파링 중 힘이 크게 떨어지고 어지러우면 하루 100~200 kcal를 늘리세요. 주로 수업 전후 탄수화물을 추가하세요.',
          '짠 음식, 탄수화물 증가, 크레아틴 시작 후에는 수분 때문에 체중이 일시적으로 늘 수 있습니다. 한 번 조정하면 다시 4~6주 동안 지켜보세요.',
          '75 kg에 도달하면 하루 100~200 kcal씩 서서히 늘리며 유지 열량을 찾으세요.'
        ])) +
      details('선택 가능한 기본 보충제', ul([
        '단백질 파우더: 식사로 단백질을 채우지 못했을 때만 한 번 분량(보통 단백질 약 20~25 g)을 드세요. 식사를 대신하기보다 부족한 양을 채우는 용도입니다.',
        '크레아틴 모노하이드레이트: 원하면 매일 3~5 g을 물과 함께 드세요. 처음에 근육 속 수분이 늘어 체중이 1~2 kg 정도 늘 수 있으니, 이때 지방이 늘었다고 생각하지 마세요.',
        '둘 다 필수는 아닙니다. 신장 질환이 있거나 약을 복용 중이라면 먹기 전에 의사나 약사와 상담하세요.'
      ])) +
      '<p class="td-note td-indent">이 훈련·식단 안내는 일반적인 정보이며 의학적 조언이 아닙니다. 질환이 있거나 복용 중인 약이 있다면 의사 또는 영양사와 상담하세요.</p>';
  }

  function meal(title, items) {
    return '<div class="td-meal"><h4>' + esc(title) + '</h4>' + ul(items) + '</div>';
  }

  /* ---------- 체중 기록 화면 ---------- */
  let showAll = false;
  function groups(weights) {
    const g = {};
    Object.keys(weights).sort().forEach((date) => {
      const w = monday(date);
      if (!g[w]) g[w] = [];
      g[w].push(weights[date]);
    });
    const out = {};
    Object.entries(g).forEach(([w, values]) => {
      out[w] = { avg: values.reduce((a, b) => a + b, 0) / values.length, count: values.length };
    });
    return out;
  }

  function trend(weights) {
    const dates = Object.keys(weights).sort();
    const monthly = monthlyAverages(weights);
    const months = Object.keys(monthly);
    const now = today();
    const completed = months.filter((m) => m < now.slice(0, 7));
    let prefix = '';
    if (completed.length >= 2) {
      const a = completed[completed.length - 2];
      const b = completed[completed.length - 1];
      const change = monthly[b].avg - monthly[a].avg;
      prefix = '완료된 월 평균: ' + a.slice(0, 4) + '년 ' + Number(a.slice(5)) + '월 ' + fmt(monthly[a].avg) +
        ' kg → ' + b.slice(0, 4) + '년 ' + Number(b.slice(5)) + '월 ' + fmt(monthly[b].avg) +
        ' kg (' + (change > 0 ? '+' : '') + fmt(change) + ' kg). ';
    }

    const last = dates[dates.length - 1];
    const average = (from, to) => {
      const values = dates.filter((d) => d >= from && d <= to).map((d) => weights[d]);
      return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
    };
    // 최근 2주와 4~6주 전 2주의 평균을 비교합니다.
    const recent = average(addDays(last, -13), last);
    const earlierStart = addDays(last, -41);
    const earlier = average(earlierStart, addDays(last, -28));
    const span = (Date.parse(last) - Date.parse(dates[0])) / 86400000;
    if (span < 28 || recent === null || earlier === null) {
      return prefix + '4~6주 동안 기록을 쌓으면 월간 평균 추이에 맞춘 조절 방법을 여기에 표시합니다.';
    }
    const change = recent - earlier;
    let advice;
    if (recent <= TARGET) advice = '목표 체중에 도달했습니다. 유지 열량을 찾아가세요.';
    else if (Math.abs(change) < 0.2) advice = '약 4~6주 동안 변화가 작습니다. 식사와 음료를 확인하고, 필요하면 하루 100~200 kcal를 줄여 보세요.';
    else if (change <= -1) advice = '계획보다 빠르게 줄고 있습니다. 힘과 회복을 위해 하루 100~200 kcal를 늘리고, 수업 전후 탄수화물을 추가하세요.';
    else if (change > 0) advice = '평균 체중이 늘었습니다. 수분 변화인지 확인하고 간식과 외식을 점검하세요. 계속 늘거나 변화가 없으면 하루 100~200 kcal를 줄여 보세요.';
    else advice = '체중이 천천히 줄고 있습니다. 훈련 상태가 괜찮으면 현재 식단을 유지하세요.';
    return prefix + '약 4~6주 전 기록과 비교: ' + fmt(earlier) + ' kg → ' + fmt(recent) + ' kg (' +
      (change > 0 ? '+' : '') + fmt(change) + ' kg). ' + advice;
  }

  function yearChart(weights) {
    const now = today();
    const dates = Object.keys(weights).sort().filter((d) => d >= YEAR_START && d <= YEAR_END);
    const values = dates.map((d) => weights[d]);
    const low = Math.min(74, ...values.map((v) => Math.floor(v)));
    const high = Math.max(81, ...values.map((v) => Math.ceil(v)));
    const left = 34, right = 348, top = 14, bottom = 184;
    const x = (date) => left + yearFraction(date) * (right - left);
    const y = (kg) => top + (high - kg) / (high - low) * (bottom - top);
    const step = Math.max(1, Math.ceil((high - low) / 7));
    let grid = '';
    for (let v = Math.ceil(low); v <= high; v += step) {
      grid += '<line class="td-chart-grid" x1="' + left + '" x2="' + right + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '"/>' +
        '<text x="' + (left - 6) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end">' + v + '</text>';
    }
    const labels = [[1, '1월'], [4, '4월'], [7, '7월'], [10, '10월']].map(([m, label]) =>
      '<text x="' + x('2027-' + String(m).padStart(2, '0') + '-01').toFixed(1) + '" y="204" text-anchor="' + (m === 1 ? 'start' : 'middle') + '">' + label + '</text>'
    ).join('') + '<text x="' + right + '" y="204" text-anchor="end">12월 말</text>';
    const points = dates.map((d) => x(d).toFixed(1) + ',' + y(weights[d]).toFixed(1)).join(' ');
    const monthly = monthlyAverages(weights);
    const monthPoints = Object.keys(monthly).filter((k) => k.startsWith('2027-')).map((k) => {
      const md = dates.filter((d) => d.startsWith(k));
      const mid = md.reduce((sum, d) => sum + x(d), 0) / md.length;
      return '<circle class="td-chart-month" cx="' + mid.toFixed(1) + '" cy="' + y(monthly[k].avg).toFixed(1) + '" r="4"><title>' +
        Number(k.slice(5)) + '월 평균 ' + fmt(monthly[k].avg) + ' kg</title></circle>';
    }).join('');
    const todayLine = now >= YEAR_START && now <= YEAR_END
      ? '<line class="td-chart-today" x1="' + x(now).toFixed(1) + '" x2="' + x(now).toFixed(1) + '" y1="' + top + '" y2="' + bottom + '"/>'
      : '';
    return '<svg class="td-chart" viewBox="0 0 360 214" role="img" aria-label="2027년 예상 체중과 실제 체중 그래프. 예상 체중은 1월 1일 80 kg에서 12월 31일 75 kg으로 줄어듭니다.">' +
      grid + todayLine + labels +
      '<line class="td-chart-expected" x1="' + left + '" y1="' + y(START).toFixed(1) + '" x2="' + right + '" y2="' + y(TARGET).toFixed(1) + '"/>' +
      (dates.length ? '<polyline class="td-chart-actual" points="' + points + '"/>' : '') +
      dates.map((d) => '<circle class="td-chart-dot" cx="' + x(d).toFixed(1) + '" cy="' + y(weights[d]).toFixed(1) + '" r="2"><title>' + esc(d) + ' ' + fmt(weights[d]) + ' kg</title></circle>').join('') +
      monthPoints + '</svg>' +
      '<div class="td-legend"><span><i class="td-key-expected"></i>예상 체중</span><span><i class="td-key-actual"></i>실제 체중</span><span><i class="td-key-month"></i>월간 평균</span><span><i class="td-key-today"></i>오늘</span></div>';
  }

  function renderWeight() {
    const mount = $('#tdWeightView');
    if (!mount) return;
    const weights = readWeights();
    const dates = Object.keys(weights).sort().reverse();
    const latest = dates.length ? weights[dates[0]] : START;
    const progress = Math.max(0, Math.min(100, (START - latest) / (START - TARGET) * 100));
    const now = today();
    const expected = expectedWeight(now);
    const expectedProgress = yearFraction(now) * 100;
    const compareDate = dates.length ? dates[0] : now;
    const difference = latest - expectedWeight(compareDate);
    const comparison = !dates.length ? '체중을 기록하면 같은 날짜의 예상 체중과 비교해 드립니다.'
      : Math.abs(difference) < 0.05 ? shortDate(compareDate) + ' 실제 체중이 그날의 예상 체중과 같습니다.'
      : shortDate(compareDate) + ' 실제 체중은 그날의 예상 체중 ' + fmt(expectedWeight(compareDate)) + ' kg보다 ' +
        fmt(Math.abs(difference)) + ' kg ' + (difference > 0 ? '높습니다.' : '낮습니다.');
    const g = groups(weights);
    const weeks = Object.keys(g).sort().reverse();
    const current = monday(today());
    const shownWeek = g[current] ? current : weeks[0];
    const week = shownWeek ? g[shownWeek] : null;
    const remaining = Math.max(0, latest - TARGET);

    mount.innerHTML =
      '<div class="td-stats">' +
      '<div><span>' + (dates.length ? '최근 기록 · ' + esc(shortDate(dates[0])) : '시작 체중') + '</span><b>' + fmt(latest) + ' kg</b></div>' +
      '<div><span>' + (shownWeek && shownWeek !== current ? '최근 기록 주 평균' : '이번 주 평균') + '</span><b>' + (week ? fmt(week.avg) + ' kg' : '–') + '</b><small>' +
      (week ? esc(shortDate(shownWeek) + ' – ' + shortDate(addDays(shownWeek, 6))) + ' · ' + week.count + '회' : '월~일 기준') + '</small></div>' +
      '<div><span>75 kg까지</span><b>' + fmt(remaining) + ' kg</b><small>2027년 말 목표</small></div></div>' +
      '<div class="td-year-progress"><h4>2027년 연간 진행률</h4>' +
      '<div class="td-progress-label"><span>예상 · ' + esc(now) + '</span><b>' + fmt(expected) + ' kg · ' + Math.round(expectedProgress) + '%</b></div>' +
      '<div class="td-progress td-progress-expected" role="progressbar" aria-label="2027년 예상 진행률" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(expectedProgress) + '"><span style="width:' + expectedProgress.toFixed(1) + '%"></span></div>' +
      '<div class="td-progress-label"><span>실제 · ' + (dates.length ? esc(dates[0]) : '기록 없음') + '</span><b>' + (dates.length ? fmt(latest) + ' kg · ' : '') + Math.round(progress) + '%</b></div>' +
      '<div class="td-progress" role="progressbar" aria-label="75 kg 목표 실제 진행률" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(progress) + '"><span style="width:' + progress.toFixed(1) + '%"></span></div>' +
      '<div class="td-progress-label"><span>2027.1.1 · 80 kg</span><span>2027.12.31 · 75 kg</span></div>' +
      '<p class="td-note">' + esc(comparison) + '</p></div>' +
      yearChart(weights) + details('2027년 월별 예상·실제 체중', milestoneHTML(weights, true)) +

      (dates.length ? '<p class="td-note">' + esc(trend(weights)) + '</p>' : '<p class="td-note">아직 기록이 없습니다. 오늘 아침 체중부터 기록해 보세요.</p>') +
      (weeks.length ? details('주간 평균 보기', '<ul class="td-records">' + weeks.slice(0, 12).map((w) =>
        '<li><span>' + esc(w.slice(0, 4) + '.' + shortDate(w)) + ' – ' + esc(shortDate(addDays(w, 6))) + '</span><b>' + fmt(g[w].avg) + ' kg <small>(' + g[w].count + '회)</small></b></li>').join('') + '</ul>') : '') +
      (dates.length ? '<h4 class="td-subhead">기록 목록</h4><ul class="td-records">' + (showAll ? dates : dates.slice(0, 7)).map((date) =>
        '<li><span>' + esc(date) + ' (' + DAYS[dayIndex(date)] + ')</span><span class="td-record-actions"><b>' + fmt(weights[date]) + ' kg</b>' +
        '<button type="button" class="btn" data-td-edit="' + esc(date) + '" aria-label="' + esc(date) + ' 체중 수정">수정</button>' +
        '<button type="button" class="btn" data-td-delete="' + esc(date) + '" aria-label="' + esc(date) + ' 체중 삭제">삭제</button></span></li>').join('') + '</ul>' +
        (dates.length > 7 ? '<button type="button" class="btn" id="tdMore">' + (showAll ? '최근 7개만 보기' : '전체 기록 보기 (' + dates.length + '개)') + '</button>' : '') : '');
  }

  function status(message, error = false) {
    const el = $('#tdWeightStatus');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('td-error', error);
  }

  function saveWeight(date, kg) {
    const bridge = context && context.sync;
    try {
      const weights = readWeights();
      if (kg === null) delete weights[date];
      else weights[date] = kg;
      const before = localStorage.getItem(KEY);
      localStorage.setItem(KEY, JSON.stringify(weights));
      try {
        if (bridge) bridge(date);
      } catch (error) {
        if (before === null) localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, before);
        throw error;
      }
      renderWeight();
      status(kg === null ? '체중 기록을 삭제했습니다.' : '체중을 저장했습니다.');
      return true;
    } catch (error) {
      status('체중을 저장하지 못했습니다. 브라우저 저장 공간과 설정을 확인해 주세요.', true);
      return false;
    }
  }

  function navigate(id) {
    const target = document.getElementById(id);
    if (!target) return;
    target.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
    try {
      const url = new URL(window.location.href);
      url.hash = id;
      history.replaceState(null, '', url);
    } catch (error) { /* 주소 변경이 불가능해도 이동은 유지합니다. */ }
  }

  function mount() {
    const main = $('#main');
    if (!main || $('#trainingSection')) return;
    const nav = document.createElement('nav');
    nav.className = 'td-nav';
    nav.setAttribute('aria-label', '훈련과 식단 바로가기');
    nav.innerHTML =
      '<a href="#trainingSection">주간 훈련표</a>' +
      '<a href="#dietSection">식단 80→75 kg</a>' +
      '<a href="#weightSection">체중 기록</a>';
    const filters = $('.filters');
    if (filters) {
      const holder = document.createElement('div');
      holder.className = 'wrap td-nav-holder';
      holder.append(nav);
      filters.before(holder);
    } else main.prepend(nav);

    const wrap = document.createElement('div');
    wrap.id = 'trainingDietMount';
    wrap.innerHTML =
      '<section class="section td-section" id="trainingSection" aria-labelledby="trainingHeading">' +
      '<div class="section-head"><h2 id="trainingHeading">주간 훈련표</h2><p>월·수·금 수업 중심</p></div><div id="tdTraining"><p>훈련 데이터를 불러오는 중입니다.</p></div></section>' +
      '<section class="section td-section" id="dietSection" aria-labelledby="dietHeading">' +
      '<div class="section-head"><h2 id="dietHeading">식단 · 80 kg에서 75 kg</h2></div><div id="tdDiet"></div></section>' +
      '<section class="section td-section" id="weightSection" aria-labelledby="weightHeading">' +
      '<div class="section-head"><h2 id="weightHeading">체중 기록</h2></div><div class="td-card">' +
      '<form id="tdWeightForm" class="td-form" novalidate>' +
      '<label>날짜<input type="date" id="tdWeightDate" required></label>' +
      '<label>체중 (kg)<input type="number" id="tdWeightKg" min="30" max="250" step="0.1" inputmode="decimal" placeholder="예: 79.8" required></label>' +
      '<button class="btn primary" type="submit">저장</button></form>' +
      '<p id="tdWeightStatus" class="td-note" role="status" aria-live="polite"></p>' +
      '<div id="tdWeightView"></div>' +
      '<p class="td-note">같은 날짜에 다시 저장하면 기존 기록을 바꿉니다. 기록은 이 브라우저에 저장되며, 기존 동기화와 JSON 내보내기·가져오기로 휴대폰과 PC 사이에서 옮길 수 있습니다.</p>' +
      '<button type="button" class="btn" id="tdSync">동기화·내보내기</button></div></section>';
    const anchor = $('#roadmapSection') || $('#sparringLogSection');
    if (anchor) anchor.before(wrap);
    else main.append(wrap);

    renderDiet();
    renderWeight();
    const dateInput = $('#tdWeightDate');
    dateInput.value = today();
    dateInput.max = today();

    nav.addEventListener('click', (event) => {
      const a = event.target.closest('a[href^="#"]');
      if (!a) return;
      event.preventDefault();
      navigate(a.getAttribute('href').slice(1));
    });
    wrap.addEventListener('click', (event) => {
      const day = event.target.closest('[data-td-day]');
      if (day) {
        selectedDay = Number(day.dataset.tdDay);
        renderDay();
        return;
      }
      const edit = event.target.closest('[data-td-edit]');
      if (edit) {
        const date = edit.dataset.tdEdit;
        dateInput.value = date;
        dateInput.max = today();
        $('#tdWeightKg').value = readWeights()[date];
        $('#tdWeightKg').focus();
        status('수정할 체중을 입력하고 저장하세요.');
        return;
      }
      const del = event.target.closest('[data-td-delete]');
      if (del) {
        const date = del.dataset.tdDelete;
        if (window.confirm(date + ' 체중 기록을 삭제할까요?')) saveWeight(date, null);
        return;
      }
      if (event.target.closest('#tdMore')) {
        showAll = !showAll;
        renderWeight();
      } else if (event.target.closest('#tdSync')) {
        $('#syncBtn')?.click();
      }
    });
    $('#tdWeightForm').addEventListener('submit', (event) => {
      event.preventDefault();
      const date = dateInput.value;
      const raw = $('#tdWeightKg').value.trim();
      const kg = Number(raw);
      dateInput.max = today();
      if (!validDate(date) || date > today()) {
        status('오늘 또는 이전 날짜를 선택해 주세요.', true);
        dateInput.focus();
        return;
      }
      if (!raw || !Number.isFinite(kg) || kg < 30 || kg > 250) {
        status('체중은 30~250 kg 사이의 숫자로 입력해 주세요.', true);
        $('#tdWeightKg').focus();
        return;
      }
      if (saveWeight(date, Math.round(kg * 10) / 10)) $('#tdWeightKg').value = '';
    });
    window.addEventListener('storage', (event) => {
      if (event.key === KEY || event.key === null) renderWeight();
    });
  }

  let initialHashDone = false;
  function update(next) {
    try {
      mount();
      context = next;
      const key = JSON.stringify([next.month && next.month.month_id, next.month && next.month.updated_at, next.week, today()]);
      if (key !== contentKey) {
        contentKey = key;
        renderTraining();
      }
      renderWeight();
      if (!initialHashDone) {
        initialHashDone = true;
        const id = location.hash.slice(1);
        if (['trainingSection', 'dietSection', 'weightSection'].includes(id)) {
          window.setTimeout(() => navigate(id), 100);
        }
      }
    } catch (error) {
      console.error('훈련표와 식단을 표시하지 못했습니다.', error);
    }
  }

  // 검색이나 필터 입력 중에는 체중 기록 화면을 계속 다시 그리지 않도록 합니다.
  let lastWeightKey = null;
  const fullRenderWeight = renderWeight;
  renderWeight = function () {
    let key = today();
    try { key += '|' + (localStorage.getItem(KEY) || ''); } catch (error) { /* 무시 */ }
    if (key === lastWeightKey && $('#tdWeightView') && $('#tdWeightView').childElementCount) return;
    const opened = $('#tdWeightView details')?.open;
    lastWeightKey = key;
    fullRenderWeight();
    const detail = $('#tdWeightView details');
    if (detail && opened) detail.open = true;
  };

  window.BJJTraining = {
    update,
    exportSync,
    mergeWeights,
    renderWeight: () => { if ($('#tdWeightView')) renderWeight(); }
  };

  // 전체 기록 보기 버튼을 누르면 같은 데이터로도 다시 그려야 합니다.
  document.addEventListener('click', (event) => {
    if (event.target.closest && event.target.closest('#tdMore')) {
      lastWeightKey = null;
      renderWeight();
    }
  }, false);
})();

#!/usr/bin/env node
/**
 * Build a 3-month BJJ technique roadmap from the latest diagnostic data.
 *
 * The OpenCode Go API key is read from .env or the process environment and is
 * never written into data/*.json or any frontend file.
 *
 * Usage:
 *   node scripts/generate-quarter.mjs
 *   node scripts/generate-quarter.mjs --out data/roadmaps/next-quarter.json
 *   node scripts/generate-quarter.mjs --dry-run
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeLearningChannels, learningPromptContext, learningPromptRules } from './learning-channels.mjs';
import { teachingStyleRules, actionGuideSchema } from './teaching-style.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_BASE_URL = 'https://opencode.ai/zen/go/v1';
const DEFAULT_MODEL = 'deepseek-v4.1-flash';
const SESSION_ID = process.env.OPENCODE_GO_SESSION_ID || `bjj-quarter-${process.pid}-${Date.now()}`;

function loadEnv() {
  const envPath = resolve(ROOT, '.env');
  if (!existsSync(envPath)) return;
  for (const rawLine of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[match[1]] === undefined) process.env[match[1]] = value;
  }
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) continue;
    const body = token.slice(2);
    const equals = body.indexOf('=');
    if (equals >= 0) {
      args[body.slice(0, equals)] = body.slice(equals + 1);
    } else if (argv[index + 1] && !argv[index + 1].startsWith('--')) {
      args[body] = argv[index + 1];
      index += 1;
    } else {
      args[body] = true;
    }
  }
  return args;
}

function printHelp() {
  console.log(`3개월 BJJ 커리큘럼 로드맵 생성기

사용법:
  node scripts/generate-quarter.mjs [options]

옵션:
  --config <path>   설정 파일 경로 (기본: data/config.json)
  --out <path>      저장 경로 (기본: data/roadmaps/next-quarter.json, '-'이면 stdout)
  --dry-run         파일을 쓰지 않고 결과만 출력
  --help            이 도움말

환경변수 (.env 또는 셸):
  OPENCODE_GO_BASE_URL   예: ${DEFAULT_BASE_URL}
  OPENCODE_GO_API_KEY    OpenCode Go API 키
  OPENCODE_GO_MODEL      DeepSeek 모델 ID (예: ${DEFAULT_MODEL})
`);
}

function requireEnv(name) {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`${name}가 비어 있습니다. .env.example을 .env로 복사하고 값을 채워 주세요.`);
  }
  return value.trim();
}

async function chat(messages, maxTokens = 8000) {
  const baseUrl = (process.env.OPENCODE_GO_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const apiKey = requireEnv('OPENCODE_GO_API_KEY');
  const model = (process.env.OPENCODE_GO_MODEL || DEFAULT_MODEL).trim();
  const endpoint = `${baseUrl}/chat/completions`;
  const body = {
    model,
    messages,
    temperature: 0.4,
    max_tokens: maxTokens,
    response_format: { type: 'json_object' }
  };
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
    'User-Agent': 'bjj-study-quarter-generator/1.0',
    'x-opencode-session': SESSION_ID
  };
  const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(180000)
    : undefined;

  let response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal
  });

  if (!response.ok) {
    const firstText = await response.text();
    if (response.status === 400 && /response_format|json_object/i.test(firstText)) {
      delete body.response_format;
      response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal
      });
    } else {
      throw new Error(`OpenCode Go API 오류 ${response.status}: ${firstText.slice(0, 600)}`);
    }
  }

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`OpenCode Go API 오류 ${response.status}: ${text.slice(0, 600)}`);
  }

  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('API 응답에 message.content가 없습니다. 모델과 엔드포인트를 확인해 주세요.');
  }
  return { content, model };
}

function extractJSON(raw) {
  let text = String(raw).trim();
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) {
    throw new Error(`JSON 객체를 찾지 못했습니다. 응답 앞부분: ${text.slice(0, 240)}`);
  }
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch (error) {
    throw new Error(`JSON 파싱 실패: ${error.message}\n응답 앞부분: ${text.slice(0, 400)}`);
  }
}

function assertString(value, label) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`모델 응답에 ${label} 문자열이 없습니다.`);
  }
}

function validateActionGuide(guide, label) {
  if (!guide || typeof guide !== 'object' || Array.isArray(guide)) {
    throw new Error('모델 응답에 ' + label + ' 객체가 없습니다.');
  }
  for (const key of ['steps', 'reactions', 'most_important']) {
    if (!Array.isArray(guide[key]) || !guide[key].length) {
      throw new Error(label + '.' + key + ' 배열이 필요합니다.');
    }
  }
  guide.steps.forEach((step, i) => {
    assertString(step?.title, label + '.steps[' + i + '].title');
    assertString(step?.text, label + '.steps[' + i + '].text');
  });
  guide.reactions.forEach((reaction, i) => {
    for (const key of ['if', 'then', 'why']) {
      assertString(reaction?.[key], label + '.reactions[' + i + '].' + key);
    }
  });
  guide.most_important.forEach((item, i) => assertString(item, label + '.most_important[' + i + ']'));
}

function validateResult(result) {
  if (!result || typeof result !== 'object') throw new Error('모델 응답이 객체가 아닙니다.');
  if (!Array.isArray(result.roadmap) || result.roadmap.length !== 3) {
    throw new Error('roadmap은 정확히 3개월이어야 합니다.');
  }
  for (const [index, month] of result.roadmap.entries()) {
    ['month', 'technique_ko', 'technique_en', 'category', 'target_level', 'selection_rationale', 'monthly_goal'].forEach((key) => {
      assertString(month?.[key], `roadmap[${index}].${key}`);
    });
    if (!/^\d{4}-\d{2}$/.test(month.month)) {
      throw new Error(`roadmap[${index}].month는 YYYY-MM 형식이어야 합니다.`);
    }
    if (!Array.isArray(month.key_concepts) || month.key_concepts.length < 3) {
      throw new Error(`roadmap[${index}].key_concepts는 3개 이상이어야 합니다.`);
    }
    validateActionGuide(month.action_guide, 'roadmap[' + index + '].action_guide');
    if (!Array.isArray(month.weekly_focus) || month.weekly_focus.length !== 4) {
      throw new Error(`roadmap[${index}].weekly_focus는 4개여야 합니다.`);
    }
  }
  const first = result.first_month_technique;
  if (!first || typeof first !== 'object') throw new Error('first_month_technique 객체가 없습니다.');
  ['name_ko', 'name_en', 'category', 'target_level', 'selection_rationale', 'monthly_goal'].forEach((key) => {
    assertString(first[key], `first_month_technique.${key}`);
  });
  validateActionGuide(first.action_guide, 'first_month_technique.action_guide');
  if (!Array.isArray(first.key_concepts) || first.key_concepts.length < 3) {
    throw new Error('first_month_technique.key_concepts는 3개 이상이어야 합니다.');
  }
}

async function main() {
  loadEnv();
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const configPath = resolve(ROOT, String(args.config || 'data/config.json'));
  if (!existsSync(configPath)) throw new Error(`설정 파일이 없습니다: ${configPath}`);
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  const profile = config.profile || {};
  const learning = normalizeLearningChannels(config.learning_channels);
  const history = Array.isArray(profile.diagnostic_history) ? profile.diagnostic_history : [];
  const diagnostics = [];
  const seen = new Set();
  for (const item of [profile.latest_diagnostic, ...history]) {
    if (!item || !item.date || seen.has(item.date)) continue;
    seen.add(item.date);
    diagnostics.push(item);
    if (diagnostics.length === 3) break;
  }

  const startMonth = String(profile.next_diagnostic_date || '').slice(0, 7)
    || new Date().toISOString().slice(0, 7);

  const context = {
    today: new Date().toISOString().slice(0, 10),
    timezone: config.timezone || 'Asia/Seoul',
    site_title: config.site_title,
    current_technique: config.current_technique || null,
    profile: {
      current_belt: profile.current_belt,
      current_stripes: profile.current_stripes,
      target_belt: profile.target_belt,
      promotion_target_date: profile.promotion_target_date,
      gi_preference: profile.gi_preference,
      focus_area: profile.focus_area,
      sparring_style: profile.sparring_style,
      next_diagnostic_date: profile.next_diagnostic_date,
      diagnostic_interval_months: profile.diagnostic_interval_months || 3
    },
    recent_diagnostics: diagnostics,
    learning_channels: learningPromptContext(learning),
    requested_start_month: startMonth,
    constraints: [
      '도복(Gi)과 노기(No-Gi) 병행 — 각 달 기술에 도복 그립과 노기 컨트롤(언더훅·칼라 타이·손목 컨트롤) 적용을 함께 설계',
      '블루벨트 무그랄(Blue 0) — 다음 목표는 블루벨트 1그랄',
      '가드 패스(오픈·하프가드 돌파)를 최우선 보완',
      '월 1기술, 주 1회 업데이트, 4주 커리큘럼',
      '초보자가 실제 수업과 스파링에서 재현할 수 있는 기술만 선택'
    ]
  };

  const system = `당신은 도복(Gi)과 노기(No-Gi)를 함께 다루는 주짓수 커리큘럼 설계자입니다.
학습자의 진단 결과와 승급 목표를 읽고, 다음 3개월 동안 월 1기술씩 집중할 로드맵을 설계합니다.
기술은 유행보다 재현성과 연결성을 우선하고, 각 달의 기술이 다음 달로 자연스럽게 이어지게 하세요.
${teachingStyleRules}
- 각 달의 4주는 반드시 고정 커리큘럼을 따르세요: 1주차 베이직(전체 흐름) / 2주차 디테일(그립·압박) / 3주차 심화(방어 돌파·카운터) / 4주차 연습 및 롤링(실전·노기 통합·점검).
- 각 달의 action_guide와 first_month_technique.action_guide를 반드시 작성하세요. first_month_technique에도 nogi_note를 포함하세요.
반드시 한국어 JSON 객체만 출력하세요. 설명, 마크다운, 코드 펜스는 쓰지 마세요.
${learningPromptRules(learning)}
${learningPromptRules(learning) ? '- 각 달의 selection_rationale 또는 weekly_focus에 학습 채널 활용 방법을 반영하세요.' : ''}

출력 스키마:
{
  "roadmap": [
    {
      "month": "YYYY-MM",
      "technique_ko": "월간 기술명",
      "technique_en": "English technique name",
      "category": "가드 패스 | 가드 | 탑 컨트롤 | 서브미션 | 테이크다운 중 하나",
      "target_level": "예: Blue 0 · Gi/No-Gi",
      "selection_rationale": "왜 이 학습자에게 이 기술인지 2~3문장",
      "monthly_goal": "한 달 후 측정 가능한 목표 1문장",
      "key_concepts": ["핵심 개념 4개"],
      "nogi_note": "노기에서 그립 대신 쓰는 컨트롤과 적용 포인트 1~2문장",
      "weekly_focus": ["1주차", "2주차", "3주차", "4주차"],
      "action_guide": ${JSON.stringify(actionGuideSchema, null, 2)}
    }
  ],
  "first_month_technique": {
    "name_ko": "첫 달 기술명",
    "name_en": "English name",
    "category": "카테고리",
    "target_level": "레벨",
    "selection_rationale": "선정 이유",
    "monthly_goal": "월간 목표",
    "key_concepts": ["핵심 개념 4개"],
    "nogi_note": "노기에서 잡을 신체 부위와 몸의 위치",
    "action_guide": ${JSON.stringify(actionGuideSchema, null, 2)}
  }
}

roadmap은 정확히 3개월, 첫 달은 requested_start_month와 같아야 합니다.
first_month_technique은 roadmap[0]과 같은 기술의 메타데이터 초안입니다.`;

  const user = `다음 학습자 데이터를 바탕으로 3개월 로드맵을 만들어 주세요.

${JSON.stringify(context, null, 2)}

요구사항:
- roadmap의 month는 ${startMonth}부터 3개월 연속이어야 합니다.
- 각 달은 서로 다른 기술이되, 이전 달의 기술을 다음 달에 연결할 수 있어야 합니다.
- 첫 달은 가드 패스 보완 목표를 직접 다뤄 주세요.
- weekly_focus는 각 주차에 실제로 연습할 구체적인 신체 동작과 확인할 점을 쉬운 말로 씁니다.
- 각 달 key_concepts에는 내 행동, 상대 반응에 따른 대응, 가장 중요한 이유를 서로 구분하여 담으세요.
- 존재하지 않는 유튜브 ID나 URL은 만들지 마세요. 로드맵에는 URL을 넣지 않습니다.`;

  const { content, model } = await chat([
    { role: 'system', content: system },
    { role: 'user', content: user }
  ], 8000);

  const result = extractJSON(content);
  validateResult(result);

  const output = {
    generated_at: new Date().toISOString(),
    model,
    based_on: {
      start_month: startMonth,
      profile: context.profile,
      diagnostics: diagnostics.map((item) => ({
        date: item.date,
        belt: item.belt_label || item.belt,
        stripes: item.stripes,
        gi_preference: item.gi_preference,
        blocked_area: item.blocked_area,
        sparring_style: item.sparring_style,
        notes: item.notes
      }))
    },
    ...result
  };

  const outPath = args.out === '-' ? '-' : resolve(ROOT, String(args.out || 'data/roadmaps/next-quarter.json'));
  const json = `${JSON.stringify(output, null, 2)}\n`;

  if (args['dry-run'] || outPath === '-') {
    process.stdout.write(json);
  } else {
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, json, 'utf8');
    console.log(`저장 완료: ${outPath}`);
    console.log(`모델: ${model}`);
    console.log(`기간: ${result.roadmap.map((month) => month.month).join(' → ')}`);
    console.log(`첫 달 기술: ${result.first_month_technique.name_ko}`);
    console.log('다음 단계: 첫 달 기술로 data/months/YYYY-MM.json을 만들고 generate-week.mjs로 주차를 채우세요.');
  }
}

main().catch((error) => {
  console.error(`\n생성 실패: ${error.message}`);
  if (/OPENCODE_GO_API_KEY/.test(error.message)) {
    console.error('힌트: cp .env.example .env 후 OPENCODE_GO_API_KEY와 OPENCODE_GO_MODEL을 채우세요.');
  }
  process.exitCode = 1;
});

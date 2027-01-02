// Judge only. Does not regenerate or modify month content.
// Usage: node scripts/judge-only.mjs --month 2027-01 --week 1 --out /tmp/judge
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { requestCurriculum } from './opencode-chat.mjs';
import { buildFlashJudgeMessages } from './prompts.mjs';
import { validateBriefing, validateCoachStyle, validateMentalImage, validateNogiAdaptation, validatePracticeProgram, validateExpertCoachDepth, validateCoachBrief } from './briefing-check.mjs';
import { validateConceptSection } from './content-match.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = {};
for (let i = 2; i < process.argv.length; i += 1) {
  const a = process.argv[i];
  if (a.startsWith('--')) {
    const [k, v] = a.slice(2).split('=');
    args[k] = v ?? process.argv[++i];
  }
}
const envPath = resolve(ROOT, '.env');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}
const monthId = String(args.month || '');
const weekNumber = Number(args.week || 0);
const outDir = resolve(ROOT, String(args.out || 'judge-results'));
mkdirSync(outDir, { recursive: true });

const month = JSON.parse(readFileSync(resolve(ROOT, 'data/months', monthId + '.json'), 'utf8'));
const week = month.weeks.find((w) => Number(w.week_number) === weekNumber);
if (!week) throw new Error('week not found');
const inputPath = resolve(ROOT, 'data/inputs', monthId, 'week-' + weekNumber + '.json');
const input = existsSync(inputPath) ? JSON.parse(readFileSync(inputPath, 'utf8')) : {};

function transcript(id, limit) {
  if (!id) return '';
  const file = resolve(ROOT, 'data/transcripts', id + '.txt');
  if (!existsSync(file)) return '';
  const text = readFileSync(file, 'utf8');
  return limit ? text.slice(0, limit) : text;
}

const issues = [];
for (const f of [validateCoachStyle, validateBriefing, validatePracticeProgram, validateExpertCoachDepth, validateCoachBrief]) issues.push(...(f(week).issues || []));
issues.push(...(validateMentalImage(week, ROOT).issues || []));
issues.push(...(validateNogiAdaptation(week, ROOT).issues || []));
try { issues.push(...validateConceptSection(week, ROOT, { radius: 20 }).issues.map((i) => '핵심 원리 개념: ' + i)); } catch (e) { issues.push('concept err ' + e.message); }

const main = (week.videos || []).find((v) => v.role === 'main' || v.is_primary) || week.videos?.[0];
const short = week.mat_briefing?.shorts?.[0];
const nogi = week.nogi_adaptation?.video;
const evidence = {
  transcript: transcript(main?.video_id, 12000),
  nogi_video_transcript: nogi?.video_id ? { video_id: nogi.video_id, transcript: transcript(nogi.video_id, 6000) } : null,
  briefing_short_transcript: short?.video_id ? { video_id: short.video_id, transcript: transcript(short.video_id, 3000) } : null
};

const draft = structuredClone(week);
delete draft.caption_review;
delete draft.__principleResults;

const started = Date.now();
const messages = buildFlashJudgeMessages({ monthId, weekNumber, draft, codeIssues: issues, evidence });
let result = null;
let usage = null;
let error = null;
for (let attempt = 1; attempt <= 3; attempt += 1) {
  try {
    const res = await requestCurriculum({ messages, sessionId: 'bjj-judge-' + monthId + '-w' + weekNumber + '-' + Date.now() });
    usage = res.usage || usage;
    const text = String(res.content || '');
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    result = JSON.parse(text.slice(start, end + 1));
    error = null;
    break;
  } catch (e) {
    error = e.message;
    console.error('judge attempt ' + attempt + ' failed: ' + e.message);
  }
}
const report = {
  month: monthId,
  week: weekNumber,
  elapsed_sec: Math.round((Date.now() - started) / 1000),
  usage,
  code_issues: issues,
  judge: result,
  error
};
const out = resolve(outDir, monthId + '-w' + weekNumber + '.json');
writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ month: monthId, week: weekNumber, pass: result?.pass ?? null, failing: result?.failing_ids ?? null, tokens: usage?.total_tokens ?? null, elapsed_sec: report.elapsed_sec, error }));
if (!result) process.exit(1);

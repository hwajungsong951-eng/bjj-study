#!/usr/bin/env node
/**
 * 박스에서 실행: Phase A가 고른 공개 영상의 자막을 받아 data/transcripts/<videoId>.txt 에 저장합니다.
 *   node scripts/fetch-transcripts-local.mjs --month 2027-02
 *   node scripts/fetch-transcripts-local.mjs --month 2027-02 --commit --push
 * 회원 전용 영상은 자막이 없어 건너뜁니다.
 * 이미 저장된 자막은 다시 받지 않습니다 (--force 로 다시 받기).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { getTranscript, renderTranscript } from './transcripts.mjs';
import { reviewWeekSelection, alignPrincipleCards } from './content-match.mjs';
import { buildTranscriptNotes } from './transcript-notes.mjs';
import { transcribeMembershipVideo, membershipBrowserProfile } from './membership-transcripts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const args = { month: null, commit: false, push: false, force: false };
  for (let i = 2; i < argv.length; i += 1) {
    const t = argv[i];
    if (t === '--month') args.month = argv[++i];
    else if (t === '--commit') args.commit = true;
    else if (t === '--push') { args.push = true; args.commit = true; }
    else if (t === '--force') args.force = true;
  }
  return args;
}

function readJSON(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
}

function collectSelected(monthId) {
  const monthPath = path.join(ROOT, 'data', 'months', monthId + '.json');
  if (!fs.existsSync(monthPath)) throw new Error('월간 JSON이 없습니다: ' + monthPath);
  const month = readJSON(monthPath);
  const inputDir = path.join(ROOT, 'data', 'inputs', monthId);
  const videos = new Map();
  const add = (video, week, role) => {
    const id = video?.video_id;
    if (!id || String(id).includes('PLACEHOLDER')) return;
    if (!videos.has(id)) videos.set(id, { video_id: id, title: video.title || '', weeks: [], roles: [], is_membership: Boolean(video.is_membership) });
    if (video.is_membership) videos.get(id).is_membership = true;
    const item = videos.get(id);
    if (!item.weeks.includes(week)) item.weeks.push(week);
    if (!item.roles.includes(role)) item.roles.push(role);
  };
  const weeks = [];
  if (month.technique?.membership_core_video?.video_id) add({ ...month.technique.membership_core_video, is_membership: true }, 0, 'membership-core');
  for (const week of month.weeks || []) {
    const n = Number(week.week_number);
    const inputFile = path.join(inputDir, 'week-' + n + '.json');
    if (fs.existsSync(inputFile)) {
      const input = readJSON(inputFile);
      weeks.push(n);
      for (const v of input.videos || []) add(v, n, v.role === 'main' || v.is_primary ? 'main' : 'reference');
      for (const v of input.principle_videos || []) add(v, n, 'principle');
      for (const v of input.briefing_shorts || []) add(v, n, 'short');
      for (const v of input.concept_clip_candidates || []) add(v, n, 'concept');
      if (input.nogi_video?.video_id) add(input.nogi_video, n, 'nogi');
      for (const v of input.membership_candidates || []) add({ ...v, is_membership: true }, n, 'membership');
    }
    if (week.status === 'published') {
      if (!weeks.includes(n)) weeks.push(n);
      for (const v of week.videos || []) add(v, n, v.role === 'main' || v.is_primary ? 'main' : 'reference');
      for (const v of week.ai_summary?.principle_videos || []) add(v, n, 'principle');
      for (const v of week.mat_briefing?.shorts || []) add(v, n, 'short');
      for (const v of week.ai_summary?.concept_clips || []) add(v, n, 'concept');
      if (week.nogi_adaptation?.video?.video_id) add(week.nogi_adaptation.video, n, 'nogi');
      if (week.mat_briefing?.membership_assignment?.video_id) add({ ...week.mat_briefing.membership_assignment, is_membership: true }, n, 'membership');
      for (const v of week.membership_candidates || []) add({ ...v, is_membership: true }, n, 'membership');
    }
  }
  return { month, weeks, videos: [...videos.values()] };
}

async function main() {
  const args = parseArgs(process.argv);
  if (!/^\d{4}-\d{2}$/.test(String(args.month || ''))) throw new Error('--month YYYY-MM 형식이 필요합니다.');
  const { weeks, videos } = collectSelected(args.month);
  if (!weeks.length) throw new Error(args.month + ' 의 Phase A 선정 파일(data/inputs/' + args.month + '/week-N.json)이 없습니다. 먼저 Phase A를 실행하세요.');
  console.error(args.month + ' 선정 주차: ' + weeks.join(', ') + ' · 영상 ' + videos.length + '개 (멤버십 ' + videos.filter((v) => v.is_membership).length + '개, 브라우저 프로필 ' + (membershipBrowserProfile() || '없음') + ')');
  const outDir = path.join(ROOT, 'data', 'transcripts');
  fs.mkdirSync(outDir, { recursive: true });
  const summary = [];
  for (const video of videos) {
    const file = path.join(outDir, video.video_id + '.txt');
    if (fs.existsSync(file) && !args.force) {
      summary.push({ ...video, status: 'exists' });
      console.error(video.video_id + ' 이미 저장됨');
      continue;
    }
    if (video.is_membership) {
      const mt = transcribeMembershipVideo(video.video_id);
      if (!mt.ok) {
        summary.push({ ...video, status: 'missing', reason: mt.reason });
        console.error(video.video_id + ' 멤버십 받아쓰기 실패: ' + mt.reason);
        continue;
      }
      const body = [
        '# video_id: ' + video.video_id,
        '# title: ' + String(video.title || '').replace(/\s+/g, ' '),
        '# method: ' + mt.method,
        '# membership: true',
        '# weeks: ' + video.weeks.join(','),
        mt.text,
        ''
      ].join('\n');
      fs.writeFileSync(file, body);
      summary.push({ ...video, status: 'saved', method: mt.method, paragraphs: mt.lines });
      console.error(video.video_id + ' 멤버십 받아쓰기 저장 (' + mt.method + ')');
      continue;
    }
    const t = await getTranscript(video.video_id);
    if (!t.ok) {
      summary.push({ ...video, status: 'missing', reason: t.reason });
      continue;
    }
    const body = [
      '# video_id: ' + video.video_id,
      '# title: ' + String(video.title || '').replace(/\s+/g, ' '),
      '# method: ' + t.method,
      '# weeks: ' + video.weeks.join(','),
      renderTranscript(t.groups),
      ''
    ].join('\n');
    fs.writeFileSync(file, body);
    summary.push({ ...video, status: 'saved', method: t.method, paragraphs: t.groups.length });
  }
  const saved = summary.filter((s) => s.status === 'saved').length;
  const exists = summary.filter((s) => s.status === 'exists').length;
  const missing = summary.filter((s) => s.status === 'missing');
  console.error('자막 저장 ' + saved + '개 · 기존 ' + exists + '개 · 실패 ' + missing.length + '개');
  for (const m of missing) console.error('  실패 ' + m.video_id + ' ' + m.title + ' — ' + m.reason);
  // 자막으로 이번 주 디테일이 실제로 나오는지 확인하고, 공개된 주차의 원리 카드를 자막이 맞는 영상과 시작 시간으로 맞춥니다.
  const monthNow = readJSON(monthPath);
  const contentReview = [];
  for (const week of monthNow.weeks || []) {
    if (week.status !== 'published' && !(week.ai_summary?.core_principles)) continue;
    const required = [week.subtopic, monthNow.name_en, monthNow.name_ko, ...(monthNow.key_concepts || [])].filter(Boolean).join(' ');
    const selection = reviewWeekSelection(week, ROOT, required);
    const principles = week.ai_summary?.core_principles ? alignPrincipleCards(structuredClone(week), ROOT) : [];
    contentReview.push({ week: week.week_number, selection, principles });
    for (const row of selection) if (row.status !== 'covers-most' && row.status !== 'covers-detail') console.error('내용 검토: ' + week.week_number + '주차 ' + row.role + ' ' + row.video_id + ' ' + row.status);
  }
  if (contentReview.length) {
    const reviewDir = path.join(ROOT, 'data', 'inputs', args.month);
    fs.mkdirSync(reviewDir, { recursive: true });
    fs.writeFileSync(path.join(reviewDir, 'content-review.json'), JSON.stringify({ month: args.month, weeks: contentReview }, null, 2) + '\n');
  }

  // 자막이 준비된 영상은 DeepSeek Flash로 정리·타임스탬프 디테일(.notes.json)을 추출합니다.
  if (process.env.OPENCODE_GO_API_KEY) {
    for (const item of summary) {
      if (item.status !== 'exists' && item.status !== 'saved') continue;
      try {
        const res = await buildTranscriptNotes({
          videoId: item.video_id,
          title: item.title,
          roles: item.roles,
          technique: [monthNow.name_ko, monthNow.name_en].filter(Boolean).join(' '),
          root: ROOT
        });
        item.notes_status = res.ok ? (res.cached ? 'cached' : 'generated') : res.reason;
      } catch (error) {
        item.notes_status = 'error: ' + error.message.slice(0, 120);
        console.error(item.video_id + ' Flash 노트 생성 경고: ' + error.message);
      }
    }
  } else {
    console.error('OPENCODE_GO_API_KEY가 없어 Flash 자막 노트(.notes.json) 단계는 Phase B(GitHub Actions)에서 실행합니다.');
  }

  fs.writeFileSync(path.join(ROOT, 'data', 'inputs', args.month, 'transcripts-status.json'), JSON.stringify({
    month: args.month,
    fetched_at: new Date().toISOString(),
    weeks,
    videos: summary.map((s) => ({ video_id: s.video_id, title: s.title, weeks: s.weeks, roles: s.roles, status: s.status, method: s.method || null, reason: s.reason || null }))
  }, null, 2) + '\n');

  if (args.commit) {
    git(['add', 'data/transcripts', 'data/inputs/' + args.month]);
    if (!git(['diff', '--cached', '--name-only']).trim()) {
      console.error('커밋할 자막 변경이 없습니다.');
    } else {
      git(['-c', 'user.name=hwajungsong951-eng', '-c', 'user.email=hwajungsong951-eng@users.noreply.github.com', 'commit', '-m', 'Add ' + args.month + ' video transcripts for draft generation']);
      console.error('자막 커밋 완료');
    }
  }
  if (args.push) {
    const active = git(['status', '-sb']);
    git(['pull', '--rebase', 'origin', 'main']);
    git(['push', 'origin', 'HEAD:main']);
    console.error('자막 푸시 완료\n' + active);
  }
}

main().catch((error) => {
  console.error('자막 수집 실패: ' + error.message);
  process.exit(1);
});

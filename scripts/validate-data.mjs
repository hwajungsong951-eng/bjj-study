#!/usr/bin/env node
/**
 * Validate the static data before committing / deploying.
 *
 * Usage:
 *   node scripts/validate-data.mjs
 *
 * Published weeks must contain exactly 4 videos and 3 translated sources.
 * Weeks marked "planned" are checked for roadmap metadata only.
 */

import { readFile } from 'node:fs/promises';
import { validateBriefing, isCompactBriefing, validateCoachStyle, validateMentalImage, validateNogiAdaptation, validatePracticeProgram, validateExpertCoachDepth, validateCoachBrief } from './briefing-check.mjs';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const warnings = [];
const checks = [];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function fail(where, message) {
  errors.push(`${where}: ${message}`);
}

function warn(where, message) {
  warnings.push(`${where}: ${message}`);
}

function pass(message) {
  checks.push(message);
}


/** R24: 한 달 안에서 멤버십 영상은 한 번만 나오고, 월 핵심 멤버십 영상은 주차별 멤버십 영상과 달라야 합니다. */
function validateMembershipUniqueness(month, file) {
  if (String(month.month_id || '') < '2027-01') return;
  const spots = new Map();
  const add = (video, where) => {
    const id = video?.video_id;
    if (!id || typeof id !== 'string') return;
    if (!spots.has(id)) spots.set(id, []);
    spots.get(id).push(where);
  };
  const addIfMember = (video, where) => { if (video?.is_membership) add(video, where); };
  add(month.technique?.membership_core_video, '월 핵심 멤버십');
  for (const week of month.weeks || []) {
    const label = week.week_number + '주차';
    add(week.mat_briefing?.membership_assignment, label + ' 시청 과제');
    for (const [i, v] of (week.videos || []).entries()) addIfMember(v, label + ' 영상 ' + (i + 1));
    for (const [i, v] of (week.ai_summary?.principle_videos || []).entries()) addIfMember(v, label + ' 원리 ' + (i + 1));
    for (const [i, v] of (week.ai_summary?.concept_clips || []).entries()) addIfMember(v, label + ' 개념 클립 ' + (i + 1));
    for (const [i, v] of (week.mat_briefing?.shorts || []).entries()) addIfMember(v, label + ' 쇼츠 ' + (i + 1));
    addIfMember(week.nogi_adaptation?.video, label + ' 노기');
  }
  const coreId = month.technique?.membership_core_video?.video_id;
  let problems = 0;
  for (const [id, places] of spots) {
    if (places.length < 2) continue;
    problems += 1;
    const coreNote = id === coreId ? ' (월 핵심 멤버십 영상이 주차에도 쓰였습니다)' : '';
    fail(file, `[R24] 멤버십 영상 ${id}가 이번 달에 ${places.length}번 나옵니다: ${places.join(', ')}${coreNote}`);
  }
  if (!problems) pass(`${file} — 멤버십 영상 중복 없음 (R24)`);
}


/** R23: 주차별 멤버십은 시청 과제 카드 1개(링크)로만 둡니다. 참고·원리·개념 클립·쇼츠·노기에는 멤버십 영상을 넣지 않습니다. 메인 기술 영상이 멤버십인 경우만 예외입니다. */
function validateMembershipLinkOnly(month, file) {
  if (String(month.month_id || '') < '2027-01') return;
  let problems = 0;
  for (const week of month.weeks || []) {
    if (week.status !== 'published') continue;
    const label = `${file}.weeks[week ${week.week_number}]`;
    const assignment = week.mat_briefing?.membership_assignment;
    if (!assignment?.video_id) {
      problems += 1;
      fail(label, '[R23] 주차별 멤버십 시청 과제 카드(membership_assignment)가 없습니다.');
    }
    const scan = (list, where) => {
      (Array.isArray(list) ? list : []).forEach((v, i) => {
        if (!v?.is_membership) return;
        if (where === 'videos' && (v.role === 'main' || v.is_primary || i === 0)) return;
        problems += 1;
        fail(`${label}.${where}[${i}]`, `[R23] 멤버십 영상 ${v.video_id}는 링크 카드로만 둡니다. 참고·원리·개념 클립·쇼츠·노기에는 넣지 않습니다.`);
      });
    };
    scan(week.videos, 'videos');
    scan(week.ai_summary?.principle_videos, 'principle_videos');
    scan(week.ai_summary?.concept_clips, 'concept_clips');
    scan(week.mat_briefing?.shorts, 'shorts');
    if (week.nogi_adaptation?.video?.is_membership) {
      problems += 1;
      fail(`${label}.nogi_adaptation.video`, `[R23] 노기 영상에 멤버십 영상 ${week.nogi_adaptation.video.video_id}를 넣지 않습니다.`);
    }
  }
  if (!problems) pass(`${file} — 주차별 멤버십은 링크 카드 1개 (R23)`);
}

async function readJSON(relativePath, label) {
  const path = resolve(ROOT, relativePath);
  if (!existsSync(path)) {
    fail(label, `파일이 없습니다 — ${relativePath}`);
    return null;
  }
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    fail(label, `JSON 파싱 실패 — ${error.message}`);
    return null;
  }
}

function requireString(object, key, where) {
  if (typeof object?.[key] !== 'string' || !object[key].trim()) {
    fail(where, `필수 문자열 필드가 없습니다: ${key}`);
    return false;
  }
  return true;
}

function requireArray(object, key, where, minLength = 1) {
  if (!Array.isArray(object?.[key]) || object[key].length < minLength) {
    fail(where, `${key} 배열은 최소 ${minLength}개가 필요합니다.`);
    return false;
  }
  return true;
}

function validateURL(value, where, label) {
  if (typeof value !== 'string' || !value.trim()) {
    fail(where, `${label} URL이 비어 있습니다.`);
    return;
  }
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      fail(where, `${label} URL은 http(s)여야 합니다: ${value}`);
    }
  } catch (error) {
    fail(where, `${label} URL 형식이 잘못됐습니다: ${value}`);
  }
}

function validateVideo(video, where) {
  requireString(video, 'video_id', where);
  requireString(video, 'title', where);
  requireString(video, 'title_ko', where);
  requireString(video, 'channel', where);
  requireString(video, 'language', where);
  requireString(video, 'duration', where);
  requireString(video, 'reason', where);
  requireArray(video, 'timestamps', where, 1);
  requireArray(video, 'tags', where, 1);

  if (typeof video?.video_id === 'string' && !video.video_id.includes('PLACEHOLDER')) {
    if (!/^[A-Za-z0-9_-]{11}$/.test(video.video_id)) {
      fail(where, `video_id가 YouTube 11자리 ID 형식이 아닙니다: ${video.video_id}`);
    }
    if (video.url) {
      validateURL(video.url, where, 'YouTube');
      try {
        const host = new URL(video.url).hostname;
        if (!host.endsWith('youtube.com') && !host.endsWith('youtu.be')) {
          fail(where, `YouTube URL 호스트가 아닙니다: ${video.url}`);
        }
      } catch (error) {
        /* validateURL already reported it */
      }
    }
  } else if (typeof video?.video_id === 'string') {
    warn(where, `video_id가 PLACEHOLDER입니다 — 실제 ID로 교체해야 재생됩니다.`);
  }
}

function validatePrincipleVideo(video, where) {
  ['id', 'video_id', 'title', 'title_ko', 'channel', 'url'].forEach((key) => requireString(video, key, where));
  requireArray(video, 'tags', where, 1);
  validateURL(video?.url, where, 'YouTube');

  if (typeof video?.video_id === 'string' && !video.video_id.includes('PLACEHOLDER') && !/^[A-Za-z0-9_-]{11}$/.test(video.video_id)) {
    fail(where, `video_id가 YouTube 11자리 ID 형식이 아닙니다: ${video.video_id}`);
  }
  if (typeof video?.video_id === 'string' && video.video_id.includes('PLACEHOLDER')) {
    warn(where, '핵심원리 영상 ID가 PLACEHOLDER입니다 — 실제 ID로 교체해야 재생됩니다.');
  }
  if (video?.start !== undefined && (!Number.isInteger(Number(video.start)) || Number(video.start) < 0)) {
    fail(where, 'start는 0 이상의 정수여야 합니다.');
  }
  try {
    const host = new URL(video.url).hostname;
    if (!host.endsWith('youtube.com') && !host.endsWith('youtu.be')) {
      fail(where, `YouTube URL 호스트가 아닙니다: ${video.url}`);
    }
  } catch (error) {
    /* validateURL already reported it */
  }
}

function validateSource(source, where) {
  requireString(source, 'source', where);
  requireString(source, 'source_type', where);
  requireString(source, 'author', where);
  requireString(source, 'title', where);
  requireString(source, 'title_ko', where);
  requireString(source, 'language', where);
  requireArray(source, 'translation_ko', where, 1);
  requireArray(source, 'key_comments', where, 1);
  requireArray(source, 'tags', where, 1);
  validateURL(source?.original_url, where, '원문');

  if (Array.isArray(source?.translation_ko)) {
    source.translation_ko.forEach((paragraph, index) => {
      if (typeof paragraph !== 'string' || !paragraph.trim()) {
        fail(where, `translation_ko[${index}]가 비어 있습니다.`);
      }
    });
  }
  if (Array.isArray(source?.key_comments)) {
    source.key_comments.forEach((comment, index) => {
      if (typeof comment?.text !== 'string' || !comment.text.trim()) {
        fail(where, `key_comments[${index}].text가 비어 있습니다.`);
      }
    });
  }
}

function validatePublishedWeek(week, where) {
  requireString(week, 'subtopic', where);
  requireArray(week, 'tags', where, 1);

  const summary = week.ai_summary;
  if (!summary || typeof summary !== 'object') {
    fail(where, 'ai_summary 객체가 없습니다.');
  } else {
    requireArray(summary, 'core_principles', `${where}.ai_summary`, 1);
    const principleVideos = summary.principle_videos;
    if (!Array.isArray(principleVideos) || principleVideos.length !== (summary.core_principles || []).length) {
      fail(`${where}.ai_summary`, 'principle_videos는 core_principles와 같은 개수여야 합니다.');
    } else {
      principleVideos.forEach((video, index) => validatePrincipleVideo(video, `${where}.ai_summary.principle_videos[${index}]`));
    }
    requireArray(summary, 'common_mistakes', `${where}.ai_summary`, 1);
    requireArray(summary, 'transition_links', `${where}.ai_summary`, 1);
    (summary.transition_links || []).forEach((link, index) => {
      ['from', 'to', 'note'].forEach((key) => {
        if (typeof link?.[key] !== 'string' || !link[key].trim()) {
          fail(`${where}.ai_summary.transition_links[${index}]`, `${key}가 비어 있습니다.`);
        }
      });
    });
    if (summary.key_grips !== undefined) {
      if (!Array.isArray(summary.key_grips) || summary.key_grips.length === 0) {
        fail(`${where}.ai_summary`, 'key_grips가 있다면 비어있지 않은 문자열 배열이어야 합니다.');
      } else {
        summary.key_grips.forEach((grip, index) => {
          if (typeof grip !== 'string' || !grip.trim()) {
            fail(`${where}.ai_summary.key_grips[${index}]`, '그립 설명이 비어 있습니다.');
          }
        });
      }
    }
  }

  const program = week.practice_program;
  if (!program || typeof program !== 'object') {
    fail(where, 'practice_program 객체가 없습니다.');
  } else {
    requireString(program, 'id', `${where}.practice_program`);
    requireString(program, 'title', `${where}.practice_program`);
    if (!Number.isFinite(Number(program.duration_min)) || Number(program.duration_min) <= 0) {
      fail(`${where}.practice_program`, 'duration_min은 1 이상의 숫자여야 합니다.');
    }
    requireArray(program, 'drills', `${where}.practice_program`, 3);
    requireString(program, 'sparring_mission', `${where}.practice_program`);
    (program.drills || []).forEach((drill, index) => {
      ['id', 'title', 'detail'].forEach((key) => {
        if (typeof drill?.[key] !== 'string' || !drill[key].trim()) {
          fail(`${where}.practice_program.drills[${index}]`, `${key}가 비어 있습니다.`);
        }
      });
    });
  }

  if (week.action_guide !== undefined) {
    const guide = week.action_guide;
    const at = where + '.action_guide';
    const nonEmpty = (value) => typeof value === 'string' && value.trim().length > 0;
    if (!guide || typeof guide !== 'object' || Array.isArray(guide)) {
      fail(at, 'action_guide는 객체여야 합니다.');
    } else {
      if (guide.start !== undefined && !nonEmpty(guide.start)) fail(at, 'start는 비어 있지 않은 문자열이어야 합니다.');
      if (requireArray(guide, 'steps', at, 1)) {
        guide.steps.forEach((step, index) => {
          if (!nonEmpty(step?.title) || !nonEmpty(step?.text)) fail(at + '.steps[' + index + ']', 'title과 text 문자열이 필요합니다.');
        });
      }
      if (requireArray(guide, 'reactions', at, 1)) {
        guide.reactions.forEach((reaction, index) => {
          ['if', 'then', 'why'].forEach((key) => {
            if (!nonEmpty(reaction?.[key])) fail(at + '.reactions[' + index + ']', key + ' 문자열이 필요합니다.');
          });
        });
      }
      if (requireArray(guide, 'most_important', at, 1)) {
        guide.most_important.forEach((item, index) => {
          if (!nonEmpty(item)) fail(at + '.most_important[' + index + ']', '비어 있지 않은 문자열이 필요합니다.');
        });
      }
    }
  }

  if (week.nogi_adaptation !== undefined) {
    const adaptation = week.nogi_adaptation;
    if (!adaptation || typeof adaptation !== 'object' || Array.isArray(adaptation)) {
      fail(where, 'nogi_adaptation은 객체여야 합니다.');
    } else {
      if (adaptation.summary !== undefined && (typeof adaptation.summary !== 'string' || !adaptation.summary.trim())) {
        fail(`${where}.nogi_adaptation`, 'summary가 비어 있습니다.');
      }
      if (adaptation.grip_swaps !== undefined) {
        if (!Array.isArray(adaptation.grip_swaps)) fail(`${where}.nogi_adaptation`, 'grip_swaps는 배열이어야 합니다.');
        else adaptation.grip_swaps.forEach((swap, index) => {
          if (typeof swap?.gi !== 'string' || !swap.gi.trim() || typeof swap?.nogi !== 'string' || !swap.nogi.trim()) {
            fail(`${where}.nogi_adaptation.grip_swaps[${index}]`, 'gi와 nogi 문자열이 필요합니다.');
          }
        });
      }
    }
  }

  if (week.mat_briefing !== undefined) {
    const briefing = week.mat_briefing;
    if (!briefing || typeof briefing !== 'object' || Array.isArray(briefing)) {
      fail(where, 'mat_briefing은 객체여야 합니다.');
    } else {
      const reqFlags = week.caption_review?.requirement_failures || {};
      const reportCheck = (scope, result) => {
        for (const issue of result.issues) {
          const m = String(issue).match(/^\[(R\d{2})\]/);
          const flagged = Boolean(week.caption_review?.briefing_validation?.ok === false || (m && Array.isArray(reqFlags[m[1]]) && reqFlags[m[1]].length));
          (flagged ? warn : fail)(scope, issue);
        }
      };
      if (isCompactBriefing(briefing) || week.caption_review?.briefing_validation) {
        reportCheck(where + '.mat_briefing', validateBriefing(week));
      }
      if (briefing.mental_image) {
        reportCheck(where + '.mat_briefing.mental_image', validateMentalImage(week, ROOT));
      }
      if (week.nogi_adaptation?.video || week.nogi_adaptation?.no_video_available) {
        reportCheck(where + '.nogi_adaptation', validateNogiAdaptation(week, ROOT));
      }
      if (week.practice_program?.isolated_drills) {
        reportCheck(where + '.practice_program', validatePracticeProgram(week));
      }
      if ((week.action_guide?.steps || []).some((s) => s?.video_cue)) {
        reportCheck(where + '.action_guide', validateCoachStyle(week));
        reportCheck(where + '.expert_depth', validateExpertCoachDepth(week));
      }
      if (week.coach_brief) {
        reportCheck(where + '.coach_brief', validateCoachBrief(week));
      }
      ['goal', 'body_cue', 'avoid_mistake', 'entry_note', 'mental_picture', 'entry_gi', 'entry_nogi', 'key_detail', 'sparring_cue'].forEach((key) => {
        if (briefing[key] !== undefined && (typeof briefing[key] !== 'string' || !briefing[key].trim())) {
          fail(`${where}.mat_briefing`, `${key}가 비어 있습니다.`);
        }
      });
      if (briefing.flow_steps !== undefined) {
        if (!Array.isArray(briefing.flow_steps) || !briefing.flow_steps.length) {
          fail(`${where}.mat_briefing`, 'flow_steps는 비어 있지 않은 배열이어야 합니다.');
        }
      }
      if (briefing.shorts !== undefined) {
        if (!Array.isArray(briefing.shorts)) {
          fail(`${where}.mat_briefing`, 'shorts는 배열이어야 합니다.');
        } else {
          briefing.shorts.forEach((short, idx) => {
            const at = `${where}.mat_briefing.shorts[${idx}]`;
            requireString(short, 'video_id', at);
            requireString(short, 'title', at);
            requireString(short, 'channel', at);
            validateURL(short?.url, at, 'YouTube Shorts');
            if (typeof short?.video_id === 'string' && !/^[A-Za-z0-9_-]{11}$/.test(short.video_id)) {
              fail(at, `video_id가 YouTube 11자리 ID 형식이 아닙니다: ${short.video_id}`);
            }
          });
        }
      }
      if (briefing.membership_assignment !== undefined) {
        const ma = briefing.membership_assignment;
        const at = `${where}.mat_briefing.membership_assignment`;
        if (!ma || typeof ma !== 'object' || Array.isArray(ma)) {
          fail(at, 'membership_assignment는 객체여야 합니다.');
        } else {
          requireString(ma, 'title', at);
          requireString(ma, 'channel', at);
          requireString(ma, 'watch_focus', at);
          validateURL(ma?.url, at, '멤버십 영상');
          if (ma.video_id !== undefined && (typeof ma.video_id !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(ma.video_id))) {
            fail(at, `video_id가 YouTube 11자리 ID 형식이 아닙니다: ${ma.video_id}`);
          }
        }
      }
    }
  }

  if (week.conditioning_program !== undefined) {
    const cond = week.conditioning_program;
    const at = `${where}.conditioning_program`;
    if (!cond || typeof cond !== 'object' || Array.isArray(cond)) {
      fail(at, 'conditioning_program은 객체여야 합니다.');
    } else {
      requireString(cond, 'title', at);
      ['warmup', 'strength'].forEach((section) => {
        if (requireArray(cond, section, at, 1)) {
          cond[section].forEach((item, idx) => {
            requireString(item, 'name', `${at}.${section}[${idx}]`);
            requireString(item, 'prescription', `${at}.${section}[${idx}]`);
            requireString(item, 'purpose', `${at}.${section}[${idx}]`);
          });
        }
      });
    }
  }

  if (!Array.isArray(week.videos) || week.videos.length !== 4) {
    fail(where, `videos는 정확히 4개여야 합니다. (현재 ${week.videos?.length ?? 0}개)`);
  } else {
    week.videos.forEach((video, index) => validateVideo(video, `${where}.videos[${index}]`));
    const ids = week.videos.map((video) => video?.video_id).filter(Boolean);
    if (new Set(ids).size !== ids.length) warn(where, '같은 주차에 중복 video_id가 있습니다.');
  }

  if (!Array.isArray(week.translated_sources) || week.translated_sources.length !== 3) {
    fail(where, `translated_sources는 정확히 3개여야 합니다. (현재 ${week.translated_sources?.length ?? 0}개)`);
  } else {
    week.translated_sources.forEach((source, index) => validateSource(source, `${where}.translated_sources[${index}]`));
  }
}

function validateLearningChannels(config) {
  if (config.learning_channels === undefined) return; // 이전 설정 파일과 호환
  const root = 'data/config.json.learning_channels';
  const learning = config.learning_channels;
  if (!learning || typeof learning !== 'object' || Array.isArray(learning)) {
    fail(root, 'learning_channels는 객체여야 합니다.');
    return;
  }
  const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
  const youtubeURL = (value, where, label, kind) => {
    validateURL(value, where, label);
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:' || !['www.youtube.com', 'youtube.com', 'm.youtube.com'].includes(url.hostname)) {
        fail(where, label + '은 https YouTube URL이어야 합니다.');
      }
      if (kind === 'playlist' && (url.pathname !== '/playlist' || !url.searchParams.get('list'))) {
        fail(where, label + '은 YouTube 재생목록 URL이어야 합니다.');
      }
      if (kind === 'channel' && !/^\/(@[^/]+|channel\/UC[^/]+|c\/[^/]+|user\/[^/]+)(\/playlists)?\/?$/.test(url.pathname)) {
        fail(where, label + '은 YouTube 채널 URL이어야 합니다.');
      }
    } catch {
      /* validateURL이 이미 오류를 기록했습니다. */
    }
  };
  const ids = new Set();
  for (const group of ['paid_memberships', 'priority_free_channels']) {
    if (!requireArray(learning, group, root, 0)) continue;
    learning[group].forEach((channel, index) => {
      const where = root + '.' + group + '[' + index + ']';
      if (!isObject(channel)) {
        fail(where, '채널은 객체여야 합니다.');
        return;
      }
      ['id', 'name', 'handle', 'url', 'language', 'attire_focus'].forEach((key) => requireString(channel, key, where));
      if (ids.has(channel.id)) fail(where, '중복된 채널 id입니다: ' + channel.id);
      ids.add(channel.id);
      if (typeof channel.handle === 'string' && !/^@[^\s/?#]+$/.test(channel.handle)) {
        fail(where, 'handle은 @로 시작하는 YouTube 핸들이어야 합니다.');
      }
      if (!['ko', 'en'].includes(channel.language)) fail(where, 'language는 ko 또는 en이어야 합니다.');
      if (channel.channel_id !== undefined && !/^UC[A-Za-z0-9_-]{22}$/.test(channel.channel_id)) {
        fail(where, 'channel_id 형식이 잘못됐습니다.');
      }
      youtubeURL(channel.url, where, '채널', 'channel');
      if (channel.playlists_url !== undefined) youtubeURL(channel.playlists_url, where, '재생목록 모음', 'channel');
      if (channel.membership_playlist_url !== undefined) {
        youtubeURL(channel.membership_playlist_url, where, '멤버십 재생목록', 'playlist');
      }
      for (const key of ['aliases']) {
        if (channel[key] !== undefined && (!Array.isArray(channel[key]) || channel[key].some((item) => typeof item !== 'string' || !item.trim()))) {
          fail(where, key + '는 비어 있지 않은 문자열 배열이어야 합니다.');
        }
      }
      for (const key of ['description', 'note', 'search_hint', 'channel_title']) {
        if (channel[key] !== undefined) requireString(channel, key, where);
      }
      if (group === 'paid_memberships') {
        requireString(channel, 'note', where);
        if (typeof channel.subscribed !== 'boolean') fail(where, 'subscribed는 boolean이어야 합니다.');
      }
      for (const key of ['playlists', 'membership_playlists']) {
        if (channel[key] === undefined) continue;
        if (!requireArray(channel, key, where, 0)) continue;
        channel[key].forEach((playlist, playlistIndex) => {
          const location = where + '.' + key + '[' + playlistIndex + ']';
          requireString(playlist, 'title', location);
          youtubeURL(playlist?.url, location, '재생목록', 'playlist');
        });
      }
    });
  }
  pass('config.json learning_channels 확인');
}

async function main() {
  const config = await readJSON('data/config.json', 'data/config.json');
  if (config) {
    ['site_title', 'timezone', 'updated_at'].forEach((key) => requireString(config, key, 'data/config.json'));
    if (config.timezone !== 'Asia/Seoul') warn('data/config.json', 'timezone이 Asia/Seoul이 아닙니다.');
    const profile = config.profile;
    if (!profile || typeof profile !== 'object') {
      fail('data/config.json', 'profile 객체가 없습니다.');
    } else {
      ['current_belt', 'target_belt', 'promotion_target_date', 'last_diagnostic_date', 'next_diagnostic_date'].forEach((key) => {
        if (profile[key] === undefined || profile[key] === null || profile[key] === '') {
          fail('data/config.json.profile', `필수 필드가 없습니다: ${key}`);
        }
      });
      ['promotion_target_date', 'last_diagnostic_date', 'next_diagnostic_date'].forEach((key) => {
        if (typeof profile[key] === 'string' && !DATE_RE.test(profile[key])) {
          fail('data/config.json.profile', `${key}는 YYYY-MM-DD 형식이어야 합니다.`);
        }
      });
      if (profile.promoted_to_blue_at !== undefined && !DATE_RE.test(String(profile.promoted_to_blue_at))) {
        fail('data/config.json.profile', 'promoted_to_blue_at는 YYYY-MM-DD 형식이어야 합니다.');
      }
      if (Number(profile.diagnostic_interval_months) !== 3) {
        warn('data/config.json.profile', 'diagnostic_interval_months가 3이 아닙니다.');
      }
    }
    if (!Array.isArray(config.belt_options) || config.belt_options.length === 0) {
      fail('data/config.json', 'belt_options 배열이 필요합니다.');
    }
    validateLearningChannels(config);
    pass('config.json 기본 구조 확인');
  }

  const index = await readJSON('data/months/index.json', 'data/months/index.json');
  if (!index) {
    summarize();
    return;
  }

  requireString(index, 'default_month', 'data/months/index.json');
  if (!Array.isArray(index.months) || index.months.length === 0) {
    fail('data/months/index.json', 'months 배열이 필요합니다.');
    summarize();
    return;
  }

  const monthIds = new Set();
  for (const [indexNumber, entry] of index.months.entries()) {
    const where = `data/months/index.json.months[${indexNumber}]`;
    ['id', 'label', 'technique_ko', 'technique_en', 'category', 'level_tag', 'file'].forEach((key) => requireString(entry, key, where));
    if (entry?.id && monthIds.has(entry.id)) fail(where, `월 id가 중복됩니다: ${entry.id}`);
    if (entry?.id) monthIds.add(entry.id);
    if (!entry?.file) continue;

    const month = await readJSON(entry.file, entry.file);
    if (!month) continue;

    if (month.month_id !== entry.id) fail(entry.file, `month_id(${month.month_id})와 index id(${entry.id})가 다릅니다.`);
    const technique = month.technique;
    if (!technique || typeof technique !== 'object') {
      fail(entry.file, 'technique 객체가 없습니다.');
    } else {
      ['name_ko', 'name_en', 'category', 'target_level', 'selection_rationale', 'monthly_goal'].forEach((key) => {
        requireString(technique, key, `${entry.file}.technique`);
      });
      requireArray(technique, 'key_concepts', `${entry.file}.technique`, 1);
    }

    if (month.self_test !== undefined) {
      const criteria = month.self_test?.criteria;
      if (!Array.isArray(criteria) || criteria.length === 0) {
        fail(`${entry.file}.self_test`, 'criteria 배열이 필요합니다.');
      } else {
        criteria.forEach((item, index) => {
          if (typeof item?.id !== 'string' || !item.id.trim() || typeof item?.text !== 'string' || !item.text.trim()) {
            fail(`${entry.file}.self_test.criteria[${index}]`, 'id와 text가 필요합니다.');
          }
        });
      }
    }

    if (!Array.isArray(month.weeks) || month.weeks.length === 0) {
      fail(entry.file, 'weeks 배열이 필요합니다.');
      continue;
    }

    const seenWeeks = new Set();
    let published = 0;
    let planned = 0;
    for (const week of month.weeks) {
      const where = `${entry.file}.weeks[week ${week?.week_number ?? '?'}]`;
      if (!Number.isInteger(week?.week_number) || week.week_number < 1) {
        fail(where, 'week_number는 1 이상의 정수여야 합니다.');
        continue;
      }
      if (seenWeeks.has(week.week_number)) fail(where, 'week_number가 중복됩니다.');
      seenWeeks.add(week.week_number);

      ['label', 'date_range', 'subtopic'].forEach((key) => requireString(week, key, where));
      requireArray(week, 'tags', where, 1);

      if (week.status === 'planned') {
        planned += 1;
        if (!Array.isArray(week.planned_focus) || week.planned_focus.length === 0) {
          warn(where, 'planned 주차에 planned_focus가 없습니다.');
        }
        continue;
      }

      published += 1;
      validatePublishedWeek(week, where);
    }

    pass(`${entry.file} — 공개 ${published}주 / 예정 ${planned}주`);
    validateMembershipUniqueness(month, entry.file);
    validateMembershipLinkOnly(month, entry.file);
  }

  if (!monthIds.has(index.default_month)) {
    fail('data/months/index.json', `default_month(${index.default_month})가 months 목록에 없습니다.`);
  }

  summarize();
}

function summarize() {
  console.log('BJJ study data validation\n');
  checks.forEach((line) => console.log(`  ✔ ${line}`));
  if (warnings.length) {
    console.log('');
    warnings.forEach((line) => console.log(`  ! ${line}`));
  }
  if (errors.length) {
    console.log('');
    errors.forEach((line) => console.error(`  ✘ ${line}`));
    console.error(`\n검증 실패: ${errors.length}개 오류, ${warnings.length}개 경고`);
    process.exitCode = 1;
    return;
  }
  console.log(`\n검증 통과: ${warnings.length}개 경고`);
}

main().catch((error) => {
  console.error('검증 중 예상하지 못한 오류:', error);
  process.exitCode = 1;
});

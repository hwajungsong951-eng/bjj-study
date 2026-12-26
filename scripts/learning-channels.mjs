import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function normalizeLearningChannels(value) {
  const list = (items) => Array.isArray(items) ? items.filter((item) => item && typeof item === 'object') : [];
  return {
    paid_memberships: list(value?.paid_memberships),
    priority_free_channels: list(value?.priority_free_channels)
  };
}

export async function readLearningChannels() {
  const path = resolve(ROOT, 'data/config.json');
  if (!existsSync(path)) return normalizeLearningChannels(null);
  try {
    const config = JSON.parse(await readFile(path, 'utf8'));
    return normalizeLearningChannels(config.learning_channels);
  } catch (error) {
    console.warn(`data/config.json 학습 채널을 읽지 못했습니다: ${error.message}`);
    return normalizeLearningChannels(null);
  }
}

export function normalizeChannelName(value) {
  return String(value || '').normalize('NFC').toLowerCase().replace(/\s+/g, '').trim();
}

export function matchLearningChannel(video, channels) {
  const id = video?.channel_id || '';
  const names = [video?.channel, video?.channel_handle].map(normalizeChannelName).filter(Boolean);
  return channels.find((channel) => {
    if (id && channel.channel_id) return id === channel.channel_id;
    return [channel.name, channel.channel_title, channel.handle, ...(Array.isArray(channel.aliases) ? channel.aliases : [])]
      .map(normalizeChannelName)
      .filter(Boolean)
      .some((name) => names.includes(name));
  }) || null;
}

export function activeLearningChannels(learning) {
  return [
    ...learning.priority_free_channels,
    ...learning.paid_memberships.filter((channel) => channel.subscribed !== false)
  ];
}

export function learningPromptContext(learning) {
  const simplify = (channel) => ({
    name: channel.name,
    handle: channel.handle,
    url: channel.url,
    language: channel.language,
    attire_focus: channel.attire_focus,
    description: channel.description || '',
    search_hint: channel.search_hint || channel.name,
    playlists: [
      ...(Array.isArray(channel.playlists) ? channel.playlists : []),
      ...(Array.isArray(channel.membership_playlists) ? channel.membership_playlists : [])
    ].map((playlist) => ({ title: playlist.title, url: playlist.url })),
    ...(channel.note ? { note: channel.note } : {})
  });
  return {
    paid_memberships: learning.paid_memberships.filter((channel) => channel.subscribed !== false).map(simplify),
    priority_free_channels: learning.priority_free_channels.map(simplify)
  };
}

export function learningPromptRules(learning) {
  if (!activeLearningChannels(learning).length) return '';
  return [
    '학습 채널 활용 지침:',
    '- learning_channels.paid_memberships는 학습자가 이미 가입한 유료 YouTube 멤버십이며, priority_free_channels는 우선 활용할 무료 해외 채널입니다.',
    '- 요약 또는 연습 프로그램/로드맵에 이 채널들을 복습·보충 학습 자료로 자연스럽게 1~3회 연결하세요. 가입한 멤버십 채널에서는 해당 기술을 검색해 보고, 무료 채널에서는 관련 재생목록이나 채널 내 검색으로 원리와 실전 적용을 비교하도록 제안하세요.',
    '- 제공되지 않은 특정 강의 제목, 강의 내용, 영상 ID, URL, 타임스탬프를 지어내지 마세요. 멤버십 강의 내용을 직접 확인한 것처럼 쓰지 마세요.',
    '- 멤버십 영상은 YouTube 앱/웹에서 시청하도록 안내하고, 추가 유료 구독을 권하지 마세요. 로드맵에는 URL을 넣지 마세요.'
  ].join('\n');
}

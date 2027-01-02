#!/usr/bin/env node
// DeepSeek Flash 기반 자막 정리·타임스탬프 기술 디테일 추출·개념 클립/노기 영상 매칭 검사기.
// 결과는 data/transcripts/<videoId>.notes.json 에 저장해 Phase B에서 재사용합니다.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requestCurriculum } from './opencode-chat.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function extractJSON(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('JSON 객체가 없습니다.');
  return JSON.parse(text.slice(start, end + 1));
}

export function notesPathFor(videoId, root = ROOT) {
  return path.join(root, 'data', 'transcripts', String(videoId) + '.notes.json');
}

export function loadTranscriptNotes(videoId, root = ROOT) {
  const file = notesPathFor(videoId, root);
  if (!fs.existsSync(file)) return null;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

export async function buildTranscriptNotes({ videoId, title = '', roles = [], technique = '', root = ROOT, force = false }) {
  const txFile = path.join(root, 'data', 'transcripts', String(videoId) + '.txt');
  if (!fs.existsSync(txFile)) return { ok: false, reason: 'transcript_missing' };
  const outFile = notesPathFor(videoId, root);
  if (!force && fs.existsSync(outFile)) return { ok: true, cached: true, notes: loadTranscriptNotes(videoId, root) };
  if (!process.env.OPENCODE_GO_API_KEY) return { ok: false, reason: 'no_api_key' };

  const raw = fs.readFileSync(txFile, 'utf8').slice(0, 14000);
  const messages = [
    {
      role: 'system',
      content: '당신은 블루벨트 0그랄(하프가드 주력) 화중 님을 지도하는 블랙벨트 주짓수 코치입니다. 자동자막의 오타를 주짓수 용어에 맞게 바로잡고, 타임스탬프별 기술 디테일과 노기/개념 적합성을 JSON 객체 하나로만 추출하세요. 자막에 없는 시간이나 동작은 절대 지어내지 마세요.'
    },
    {
      role: 'user',
      content: JSON.stringify({
        video_id: videoId,
        title,
        roles,
        technique,
        schema: {
          cleaned_summary: '이 영상이 다루는 핵심 내용 2~3문장(한국어 존댓말)',
          is_nogi: true,
          nogi_match_note: '노기 영상으로 적합한지, 어떤 노기 그립/반응을 다루는지 1문장',
          concept_match_note: '어떤 역학/원리를 설명하는지 1문장',
          details: [{ time: 'M:SS', seconds: 0, topic: '핵심 동작/원리', detail: '구체적 신체 위치·체중·주의점', warning: '강사가 경고한 실수(있으면)' }],
          key_terms_en: ['자막에 실제로 나온 영어 핵심 용어 3~6개']
        },
        transcript: raw
      })
    }
  ];

  const res = await requestCurriculum({
    messages,
    sessionId: 'bjj-notes-' + videoId + '-' + Date.now(),
    userAgent: 'bjj-study-notes/1.0'
  });
  const parsed = extractJSON(res.content);
  const notes = {
    video_id: videoId,
    title,
    roles,
    generated_at: new Date().toISOString(),
    model: res.model,
    usage: res.usage || null,
    ...parsed
  };
  fs.writeFileSync(outFile, JSON.stringify(notes, null, 2) + '\n');
  return { ok: true, cached: false, notes, usage: res.usage || null };
}

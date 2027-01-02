// Shared OpenCode Go client for monthly and weekly curriculum generation.
// Reasoning models count reasoning tokens against max_tokens, so requests use a
// generous output budget and stream the response to avoid gateway timeouts.

const DEFAULT_BASE_URL = 'https://opencode.ai/zen/go/v1';
const DEFAULT_MODEL = 'deepseek-v4.1-flash';

function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === 'string' ? part : (typeof part?.text === 'string' ? part.text : ''))).join('');
  }
  return '';
}

class FatalError extends Error {}

async function readCompletion(response) {
  const type = response.headers.get('content-type') || '';
  if (!type.includes('text/event-stream') || !response.body) {
    const text = await response.text();
    if (!text.trimStart().startsWith('data:')) {
      const payload = JSON.parse(text);
      const choice = payload?.choices?.[0];
      return {
        content: textOf(choice?.message?.content),
        reasoningLength: textOf(choice?.message?.reasoning_content || choice?.message?.reasoning).length,
        finish: choice?.finish_reason || null,
        usage: payload?.usage || null,
        responseModel: payload?.model || null
      };
    }
  }

  let content = '';
  let reasoningLength = 0;
  let finish = null;
  let usage = null;
  let responseModel = null;
  let buffer = '';

  const handleLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const data = trimmed.slice(5).trim();
    if (!data || data === '[DONE]') return;
    let chunk;
    try {
      chunk = JSON.parse(data);
    } catch {
      throw new Error('스트리밍 응답의 JSON 조각을 읽지 못했습니다.');
    }
    if (chunk.error) {
      throw new Error('OpenCode Go 스트리밍 오류: ' + JSON.stringify(chunk.error).slice(0, 400));
    }
    if (chunk.model) responseModel = chunk.model;
    if (chunk.usage) usage = chunk.usage;
    const choice = chunk.choices?.find((c) => (c.index ?? 0) === 0) || chunk.choices?.[0];
    if (!choice) return;
    const delta = choice.delta || choice.message || {};
    content += textOf(delta.content);
    reasoningLength += textOf(delta.reasoning_content || delta.reasoning).length;
    if (choice.finish_reason) finish = choice.finish_reason;
  };

  if (!type.includes('text/event-stream')) {
    for (const line of (await response.text()).split(/\r?\n/)) handleLine(line);
  } else {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) {
        handleLine(buffer.slice(0, index));
        buffer = buffer.slice(index + 1);
      }
    }
    buffer += decoder.decode();
    if (buffer) handleLine(buffer);
  }
  return { content, reasoningLength, finish, usage, responseModel };
}

function hasJSONObject(content) {
  const start = content.indexOf('{');
  const end = content.lastIndexOf('}');
  if (start < 0 || end < start) return false;
  try {
    const value = JSON.parse(content.slice(start, end + 1));
    return Boolean(value && typeof value === 'object' && !Array.isArray(value));
  } catch {
    return false;
  }
}

export async function requestCurriculum({ messages, sessionId, userAgent = 'bjj-study-generator/1.0' }) {
  const baseUrl = (process.env.OPENCODE_GO_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const apiKey = String(process.env.OPENCODE_GO_API_KEY || '').trim();
  if (!apiKey) throw new Error('OPENCODE_GO_API_KEY가 비어 있습니다. .env 또는 환경변수에 값을 설정하세요.');
  const model = (process.env.OPENCODE_GO_MODEL || DEFAULT_MODEL).trim();
  const endpoint = baseUrl + '/chat/completions';
  const headers = {
    'Content-Type': 'application/json',
    Authorization: 'Bearer ' + apiKey,
    'User-Agent': userAgent,
    'x-opencode-session': sessionId
  };

  const budgets = [32000, 64000];
  let useJSON = true;
  let lastError = null;

  for (let attempt = 0; attempt < budgets.length; attempt += 1) {
    const started = Date.now();
    const body = {
      model,
      messages,
      temperature: 0.35,
      max_tokens: budgets[attempt],
      stream: true
    };
    if (useJSON) body.response_format = { type: 'json_object' };
    try {
      console.log('OpenCode Go model is deepseek-v4.1-flash=' + (model === 'deepseek-v4.1-flash'));
      console.log('OpenCode Go 요청: model=' + model + ', 시도 ' + (attempt + 1) + '/' + budgets.length + ', max_tokens=' + body.max_tokens);
      const signal = AbortSignal.timeout(10 * 60 * 1000);
      const post = () => fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body), signal });
      let response = await post();
      if (!response.ok) {
        const firstText = await response.text();
        if (response.status === 400 && useJSON && /response_format|json_object/i.test(firstText)) {
          useJSON = false;
          delete body.response_format;
          response = await post();
        } else {
          const message = 'OpenCode Go API 오류 ' + response.status + ': ' + firstText.slice(0, 600);
          if (response.status === 408 || response.status === 409 || response.status === 429 || response.status >= 500) throw new Error(message);
          throw new FatalError(message);
        }
      }
      if (!response.ok) {
        const message = 'OpenCode Go API 오류 ' + response.status + ': ' + (await response.text()).slice(0, 600);
        if (response.status >= 400 && response.status < 500 && response.status !== 429 && response.status !== 408) throw new FatalError(message);
        throw new Error(message);
      }

      const result = await readCompletion(response);
      console.log(
        'OpenCode Go 응답: model=' + (result.responseModel || model) +
        ', finish_reason=' + result.finish +
        ', content=' + result.content.length + '자' +
        ', reasoning=' + result.reasoningLength + '자' +
        ', 시간=' + Math.round((Date.now() - started) / 1000) + '초' +
        (result.usage ? ', usage=' + JSON.stringify(result.usage) : '')
      );
      if (!result.content.trim()) {
        throw new Error('API 응답에 message.content가 없습니다. finish_reason=' + result.finish);
      }
      if (result.finish === 'length') {
        throw new Error('API 응답이 출력 토큰 한도에서 잘렸습니다. finish_reason=length');
      }
      if (!hasJSONObject(result.content)) {
        throw new Error('API 응답이 완전한 JSON 객체가 아닙니다. finish_reason=' + result.finish);
      }
      return { content: result.content, model: result.responseModel || model, usage: result.usage || null, elapsedMs: Date.now() - started };
    } catch (error) {
      if (error instanceof FatalError) throw error;
      lastError = error;
      console.error('OpenCode Go 시도 ' + (attempt + 1) + ' 실패: ' + error.message);
      if (attempt < budgets.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
  }
  throw new Error('OpenCode Go 생성 실패: ' + (lastError?.message || '알 수 없는 오류'));
}

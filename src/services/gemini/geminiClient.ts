import { GoogleGenAI } from '@google/genai';
import type { LocalGradeRoster } from '../../types/classBalance';
import { assertZeroPiiPayload } from '../privacy/gradeAnonymizer';

export const GEMINI_MODEL = 'gemini-3.5-flash-lite';

export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

export function isRateLimitError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as { status?: number; code?: number; message?: string };
  if (anyErr.status === 429 || anyErr.code === 429) return true;
  const msg = String(anyErr.message ?? '').toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('rate limit') ||
    msg.includes('quota')
  );
}

export function extractJsonString(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    return fenced[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export interface InteractionRequestOptions {
  apiKey: string;
  input: string;
  jsonSchema: Record<string, unknown>;
  thinkingLevel: ThinkingLevel;
  enableCodeExecution?: boolean;
  rosterForZeroPiiCheck?: LocalGradeRoster;
  maxRetries?: number;
  onRateLimit?: () => void;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Gemini 3.5 Flash-Lite Interactions API 통합 래퍼
 * - 구형 파라미터(temperature, top_p, top_k) 배제, generation_config.thinking_level만 제어
 * - store: false로 서버 저장 비활성화 (Zero-PII 원칙 준수)
 * - 전송 직전 assertZeroPiiPayload로 실명·주민번호 0건 강제 단언
 */
export async function runStructuredInteraction<T>(
  options: InteractionRequestOptions
): Promise<T> {
  const trimmedKey = options.apiKey.trim();
  if (!trimmedKey) {
    throw new Error(
      'Google AI Studio API 키가 설정되지 않았습니다. 상단 [API 키] 버튼에서 키를 입력해 주세요.'
    );
  }

  if (options.rosterForZeroPiiCheck) {
    const check = assertZeroPiiPayload(options.input, options.rosterForZeroPiiCheck);
    if (!check.safe) {
      throw new Error(
        `[Zero-PII 차단] API 전송 페이로드에서 개인정보(${check.leakedTokens.slice(0, 5).join(', ')})가 감지되어 전송을 중단했습니다.`
      );
    }
  }

  const ai = new GoogleGenAI({ apiKey: trimmedKey });
  const maxRetries = options.maxRetries ?? 2;
  let attempt = 0;

  while (true) {
    try {
      const requestBody: Record<string, unknown> = {
        model: GEMINI_MODEL,
        input: options.input,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: options.jsonSchema,
        },
        generation_config: {
          thinking_level: options.thinkingLevel,
        },
      };

      if (options.enableCodeExecution) {
        requestBody.tools = [{ type: 'code_execution' }];
      }

      const interaction = await ai.interactions.create(
        requestBody as Parameters<typeof ai.interactions.create>[0]
      );

      const outputText =
        'output_text' in interaction && typeof interaction.output_text === 'string'
          ? interaction.output_text
          : '';

      if (!outputText) {
        throw new Error('Gemini API 응답에서 JSON 본문(output_text)을 받지 못했습니다.');
      }

      const jsonStr = extractJsonString(outputText);
      return JSON.parse(jsonStr) as T;
    } catch (error) {
      attempt += 1;
      if (isRateLimitError(error)) {
        options.onRateLimit?.();
        if (attempt <= maxRetries) {
          const backoffMs = Math.min(10000, 1500 * Math.pow(2, attempt - 1));
          await sleep(backoffMs);
          continue;
        }
      }
      throw error;
    }
  }
}

/**
 * API 키 연결 진단 (최소 토큰, Zero-PII)
 */
export async function testGeminiApiConnection(apiKey: string): Promise<{
  ok: boolean;
  latencyMs: number;
  model: string;
  message: string;
}> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    return {
      ok: false,
      latencyMs: 0,
      model: GEMINI_MODEL,
      message: 'API 키를 먼저 입력해 주세요.',
    };
  }
  const start = Date.now();
  try {
    const res = await runStructuredInteraction<{ status: string }>({
      apiKey: trimmedKey,
      input: '연결 테스트입니다. JSON으로 {"status":"ok"}만 반환해 주세요.',
      jsonSchema: {
        type: 'object',
        properties: { status: { type: 'string' } },
        required: ['status'],
      },
      thinkingLevel: 'minimal',
      maxRetries: 1,
    });
    const latencyMs = Date.now() - start;
    return {
      ok: Boolean(res.status),
      latencyMs,
      model: GEMINI_MODEL,
      message: `연결 성공 (${GEMINI_MODEL} · ${latencyMs}ms)`,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      model: GEMINI_MODEL,
      message: err instanceof Error ? err.message : 'API 연결에 실패했습니다.',
    };
  }
}

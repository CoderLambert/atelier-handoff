/**
 * @file 复用已配置的 Google Gemini 提供商进行 Telegram 语音消息转写（STT）。
 * @implementation 优先读取 Atelier 中已启用的 google-gemini 提供商配置与密钥，回退读取环境变量 GEMINI_API_KEY/GOOGLE_API_KEY。
 * @updated 2026-12-02T22:35:00-06:00
 */
import { AppError } from '../../../shared/errors.js';
import type { Store } from '../../store.js';
import { resolveProviderToken } from '../providers/resolver.js';

export interface VoiceTranscribeInput {
  audioBase64: string;
  mimeType: string;
  model?: string;
}

export interface VoiceTranscribeResult {
  text: string;
  model: string;
}

const DEFAULT_GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_STT_MODEL = 'gemini-2.5-flash';

export function resolveGeminiSttConfig(store: Pick<Store, 'config'>): {
  apiKey: string;
  baseUrl: string;
  model: string;
} {
  const config = store.config();
  const providers = config.providers ?? [];
  const geminiProvider = providers.find(
    (p) => p.enabled !== false && p.protocol === 'google-gemini',
  );
  if (geminiProvider) {
    const token = resolveProviderToken(geminiProvider);
    if (token) {
      const configuredModel =
        process.env.ATELIER_STT_MODEL?.trim() ||
        geminiProvider.models?.[0]?.trim() ||
        DEFAULT_STT_MODEL;
      const baseUrl = (geminiProvider.baseUrl || DEFAULT_GEMINI_BASE).replace(/\/+$/u, '');
      return { apiKey: token, baseUrl, model: configuredModel };
    }
  }
  const envKey = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
  if (envKey) {
    return {
      apiKey: envKey,
      baseUrl: DEFAULT_GEMINI_BASE,
      model: process.env.ATELIER_STT_MODEL?.trim() || DEFAULT_STT_MODEL,
    };
  }
  throw new AppError(
    'STT_UNAVAILABLE',
    '未检测到可用的 Google Gemini 提供商密钥，请在 Atelier 模型设置中配置 Gemini 提供商或设置 GEMINI_API_KEY。',
    400,
  );
}

export async function transcribeVoiceWithGemini(
  store: Pick<Store, 'config'>,
  input: VoiceTranscribeInput,
  fetcher: typeof fetch = fetch,
): Promise<VoiceTranscribeResult> {
  const { apiKey, baseUrl, model: defaultModel } = resolveGeminiSttConfig(store);
  const model = (input.model?.trim() || defaultModel).replace(/^models\//u, '');
  const endpoint = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetcher(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: '请准确转写这段语音为纯文本，保持原语言，不要添加任何解释、引号或前后缀。',
            },
            {
              inlineData: {
                mimeType: input.mimeType || 'audio/ogg',
                data: input.audioBase64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
      },
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new AppError(
      'STT_FAILED',
      `Gemini 语音转写失败（HTTP ${response.status}）：${detail.slice(0, 200)}`,
      502,
    );
  }

  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const transcript = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? '')
    .join('')
    .trim();
  if (!transcript) {
    throw new AppError('STT_EMPTY', '未能从语音中识别出有效文字，请重发或改用文字输入。', 422);
  }
  return { text: transcript, model };
}

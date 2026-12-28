/**
 * @file 维护 Atelier 内置的跨厂商模型协议兼容画像与上下文窗口动态解析策略。
 * @implementation 仅维护协议兼容属性与显式窗口后缀（`[1m]`/`[200k]`）解析，不在静态规则中硬编码模型上下文窗口；由厂商实时发现、`models.dev` 目录、用户配置覆写与保守兜底按优先级推导单调非降的自动压缩窗口并记录来源。
 * @updated 2026-12-27T06:15:00-06:00
 */

import { z } from 'zod';

export const reasoningEfforts = ['off', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ReasoningEffort = (typeof reasoningEfforts)[number];

export const magpieModelPrefix = 'magpie:';

export type ModelVendor =
  | 'anthropic'
  | 'deepseek'
  | 'zhipu'
  | 'openai'
  | 'google'
  | 'volcengine'
  | 'moonshot'
  | 'unknown';
export type ThinkingDefault = 'enabled' | 'disabled';
export type ThinkingControl = 'toggleable' | 'always-on' | 'unsupported';
export type ToolChoiceInThinking = 'auto-only' | 'full';

export interface InputModalities {
  image?: boolean;
  pdf?: boolean;
  audio?: boolean;
  video?: boolean;
}
export type WebSearchProtocol = 'anthropic' | 'none';
export type SystemRole = 'system' | 'developer';

export interface ModelProfile {
  vendor: ModelVendor;
  contextWindow?: number;
  maxOutputTokens?: number;
  thinkingDefault?: ThinkingDefault;
  thinkingControl?: ThinkingControl;
  toolChoiceInThinking?: ToolChoiceInThinking;
  systemRole?: SystemRole;
  webSearch?: WebSearchProtocol;
  supportedEfforts?: readonly ReasoningEffort[];
  imageInput?: boolean;
  inputModalities?: InputModalities;
  reasoning?: boolean;
  toolCalling?: boolean;
  streaming?: boolean;
}

interface ModelProfileRule {
  pattern: RegExp;
  profile: ModelProfile;
}

const CONTEXT_SUFFIX_PATTERN = /\[(\d+(?:\.\d+)?)([km])\]$/iu;

const MODEL_PROFILE_RULES: readonly ModelProfileRule[] = [
  {
    pattern: /(?:^|[:/])deepseek-v4-flash-vision(?:$|[-:@.a-z0-9])/iu,
    profile: {
      vendor: 'deepseek',
      maxOutputTokens: 384_000,
      thinkingDefault: 'enabled',
      thinkingControl: 'toggleable',
      toolChoiceInThinking: 'auto-only',
      webSearch: 'anthropic',
      supportedEfforts: ['off', 'low', 'high', 'max'],
      imageInput: true,
      reasoning: true,
      toolCalling: true,
      streaming: true,
    },
  },
  {
    pattern: /(?:^|[:/])deepseek-(?:flash|v4-flash)(?:$|[-:@.a-z0-9])/iu,
    profile: {
      vendor: 'deepseek',
      maxOutputTokens: 384_000,
      thinkingDefault: 'enabled',
      thinkingControl: 'toggleable',
      toolChoiceInThinking: 'auto-only',
      webSearch: 'anthropic',
      supportedEfforts: ['off', 'low', 'high', 'max'],
      imageInput: true,
      reasoning: true,
      toolCalling: true,
      streaming: true,
    },
  },
  {
    pattern: /(?:^|[:/])deepseek-v4-pro(?:$|[-:@.])/iu,
    profile: {
      vendor: 'deepseek',
      maxOutputTokens: 384_000,
      thinkingDefault: 'enabled',
      thinkingControl: 'toggleable',
      toolChoiceInThinking: 'auto-only',
      webSearch: 'anthropic',
      supportedEfforts: ['off', 'low', 'high', 'max'],
      imageInput: false,
      reasoning: true,
      toolCalling: true,
      streaming: true,
    },
  },
  {
    pattern: /(?:^|[:/])deepseek-(?:reasoner|r1)(?:$|[-:@.])/iu,
    profile: {
      vendor: 'deepseek',
      thinkingDefault: 'enabled',
      thinkingControl: 'always-on',
      toolChoiceInThinking: 'auto-only',
      supportedEfforts: ['low', 'high', 'max'],
      imageInput: false,
      reasoning: true,
      toolCalling: true,
      streaming: true,
    },
  },
  {
    pattern: /(?:^|[:/])deepseek-(?:chat|v3)(?:$|[-:@.])/iu,
    profile: {
      vendor: 'deepseek',
      thinkingDefault: 'disabled',
      thinkingControl: 'toggleable',
      toolChoiceInThinking: 'auto-only',
      supportedEfforts: ['off', 'low', 'high', 'max'],
      imageInput: false,
      reasoning: true,
      toolCalling: true,
      streaming: true,
    },
  },
  {
    pattern: /(?:^|[:/])claude-(?:$|[-:@.a-z0-9])/iu,
    profile: {
      vendor: 'anthropic',
      thinkingDefault: 'disabled',
      thinkingControl: 'toggleable',
      toolChoiceInThinking: 'auto-only',
      webSearch: 'anthropic',
      supportedEfforts: ['off', 'low', 'medium', 'high', 'max'],
      imageInput: true,
      reasoning: true,
      toolCalling: true,
      streaming: true,
    },
  },
  {
    pattern: /(?:^|[:/])(?:gpt-5|gpt-6|codex|o1|o3|o4)(?:$|[-:@.a-z0-9])/iu,
    profile: {
      vendor: 'openai',
      systemRole: 'developer',
      thinkingControl: 'always-on',
      supportedEfforts: ['low', 'medium', 'high'],
      imageInput: true,
      reasoning: true,
      toolCalling: true,
      streaming: true,
    },
  },
  {
    pattern: /(?:^|[:/])(?:gpt-4o|gpt-4\.1)(?:$|[-:@.a-z0-9])/iu,
    profile: {
      vendor: 'openai',
      thinkingControl: 'unsupported',
      supportedEfforts: [],
      imageInput: true,
      reasoning: false,
      toolCalling: true,
      streaming: true,
    },
  },
  {
    // Verified general-purpose Gemini 3.x chat models only (excludes -tts, -image, -live, robotics, etc.)
    pattern:
      /(?:^|[:/])gemini-3(?:\.\d+)?-(?:pro|flash(?:-lite)?)(?:$|-(?:preview|latest|\d{2,4}))$/iu,
    profile: {
      vendor: 'google',
      thinkingDefault: 'enabled',
      thinkingControl: 'always-on',
      supportedEfforts: ['low', 'medium', 'high'],
      imageInput: true,
      reasoning: true,
      toolCalling: true,
      streaming: true,
    },
  },
  {
    // Verified general-purpose Gemini 2.5 chat models only (excludes -tts, -image, -computer-use, etc.)
    pattern:
      /(?:^|[:/])gemini-2\.5-(?:pro|flash(?:-lite)?)(?:$|-(?:preview|latest|\d{2,4})(?:-\d{2,4})*)$/iu,
    profile: {
      vendor: 'google',
      thinkingControl: 'toggleable',
      supportedEfforts: ['off', 'low', 'medium', 'high'],
      imageInput: true,
      reasoning: true,
      toolCalling: true,
      streaming: true,
    },
  },
  {
    // Verified general-purpose Gemini 2.0 chat models
    pattern: /(?:^|[:/])gemini-2\.0-(?:pro|flash(?:-lite)?)(?:$|-(?:exp|latest|\d{2,4}))$/iu,
    profile: {
      vendor: 'google',
      thinkingControl: 'unsupported',
      supportedEfforts: [],
      imageInput: true,
      reasoning: false,
      toolCalling: true,
      streaming: true,
    },
  },
  {
    // Other specialized/preview Gemini endpoints: vendor only, no guessed reasoning/vision labels
    pattern: /(?:^|[:/])gemini-(?:$|[-:@.a-z0-9])/iu,
    profile: {
      vendor: 'google',
      toolCalling: true,
      streaming: true,
    },
  },
  {
    pattern: /(?:^|[:/])glm-(?:$|[-:@.a-z0-9])/iu,
    profile: {
      vendor: 'zhipu',
      thinkingDefault: 'disabled',
      thinkingControl: 'toggleable',
      toolChoiceInThinking: 'auto-only',
      supportedEfforts: ['off', 'low', 'high'],
      imageInput: true,
      reasoning: true,
      toolCalling: true,
      streaming: true,
    },
  },
  // 方舟 Agent Plan 文本模型：仅声明厂商归属与基础模态，不硬编码上下文窗口。
  {
    pattern: /(?:^|[:/])ark-code-latest(?:$|[-:@.a-z0-9])/iu,
    profile: { vendor: 'volcengine', toolCalling: true, streaming: true },
  },
  {
    pattern: /(?:^|[:/])doubao-seed-2\.0-mini(?:$|[-:@.a-z0-9])/iu,
    profile: {
      vendor: 'volcengine',
      maxOutputTokens: 128_000,
      imageInput: true,
      inputModalities: { image: true, video: true, audio: true },
      toolCalling: true,
      streaming: true,
    },
  },
  {
    pattern: /(?:^|[:/])doubao-(?:seed-2\.1-(?:lite|pro)|seed-evolving)(?:$|[-:@.a-z0-9])/iu,
    profile: {
      vendor: 'volcengine',
      maxOutputTokens: 256_000,
      imageInput: true,
      inputModalities: { image: true, video: true },
      toolCalling: true,
      streaming: true,
    },
  },
  {
    pattern: /(?:^|[:/])kimi-k3\.1-pro(?:$|[-:@.a-z0-9])/iu,
    profile: {
      vendor: 'moonshot',
      maxOutputTokens: 1_000_000,
      imageInput: true,
      inputModalities: { image: true, video: true },
      toolCalling: true,
      streaming: true,
    },
  },
  {
    pattern: /(?:^|[:/])kimi-(?:k2\.8-preview|k3)(?:$|[-:@.a-z0-9])/iu,
    profile: {
      vendor: 'moonshot',
      maxOutputTokens: 128_000,
      imageInput: true,
      inputModalities: { image: true, video: true },
      toolCalling: true,
      streaming: true,
    },
  },
  {
    pattern: /(?:^|[:/])deepseek-v4\.1-flash(?:-economy)?(?:$|[-:@.a-z0-9])/iu,
    profile: {
      vendor: 'deepseek',
      maxOutputTokens: 384_000,
      imageInput: true,
      inputModalities: { image: true, video: true },
      toolCalling: true,
      streaming: true,
    },
  },
];

export function stripModelRoutingPrefix(modelId: string): string {
  const trimmed = modelId.trim();
  return trimmed.startsWith(magpieModelPrefix) ? trimmed.slice(magpieModelPrefix.length) : trimmed;
}

export function parseContextWindowSuffix(modelId: string): {
  baseId: string;
  contextWindow?: number;
} {
  const match = CONTEXT_SUFFIX_PATTERN.exec(modelId);
  if (!match) return { baseId: modelId };
  const amount = Number(match[1]);
  const unit = match[2]?.toLowerCase();
  if (!Number.isFinite(amount) || amount <= 0) return { baseId: modelId };
  const multiplier = unit === 'm' ? 1_000_000 : 1_000;
  return {
    baseId: modelId.slice(0, match.index),
    contextWindow: Math.round(amount * multiplier),
  };
}

function mergeDefined<T extends object>(base: T, overrides?: Partial<T>): T {
  if (!overrides) return { ...base };
  const next = { ...base };
  for (const [key, value] of Object.entries(overrides) as [keyof T, T[keyof T]][]) {
    if (value !== undefined) next[key] = value;
  }
  return next;
}

export function resolveModelProfile(
  modelId: string,
  overrides?: Partial<ModelProfile>,
): ModelProfile {
  const withoutPrefix = stripModelRoutingPrefix(modelId);
  const { baseId, contextWindow: suffixWindow } = parseContextWindowSuffix(withoutPrefix);
  const matched = MODEL_PROFILE_RULES.find((rule) => rule.pattern.test(baseId))?.profile;
  const base: ModelProfile = matched
    ? {
        ...matched,
        ...(suffixWindow !== undefined ? { contextWindow: suffixWindow } : {}),
      }
    : {
        vendor: 'unknown',
        ...(suffixWindow !== undefined ? { contextWindow: suffixWindow } : {}),
      };
  return mergeDefined(base, overrides);
}

export const contextWindowSources = [
  'suffix',
  'config',
  'provider',
  'models-dev',
  'default',
] as const;
export type ContextWindowSource = (typeof contextWindowSources)[number];

export const resolvedContextWindowSchema = z.object({
  /** Native/effective model context window when reported by suffix/config/provider/models.dev. */
  contextWindow: z.number().int().positive().optional(),
  /** Explicit CLAUDE_CODE_AUTO_COMPACT_WINDOW passed to Claude Agent SDK. */
  autoCompactWindow: z.number().int().positive(),
  /** Provenance of the effective context window used for compaction budgeting. */
  source: z.enum(contextWindowSources),
});

export type ResolvedContextWindow = z.infer<typeof resolvedContextWindowSchema>;

/**
 * Default effective context window passed to Claude Agent SDK when a model's
 * real context window is unspecified (e.g. dynamic routers such as ark-code-latest
 * or offline endpoints without metadata). SDK 0.3.332 otherwise assumes 1,000,000
 * tokens and disables auto-compaction until ~967K tokens.
 */
export const DEFAULT_AUTO_COMPACT_WINDOW = 200_000;
export const MIN_AUTO_COMPACT_WINDOW = 4_000;
export const MAX_AUTO_COMPACT_WINDOW = 786_432;

function normalizePositiveWindow(value: number | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const floored = Math.floor(value);
  return floored > 0 ? floored : undefined;
}

/**
 * Computes a monotonically non-decreasing CLAUDE_CODE_AUTO_COMPACT_WINDOW from
 * the model's resolved context window. The SDK reserves ~33K autocompact buffer
 * inside this window (e.g. 200K -> auto-compacts around 167K; 128K -> around 95K;
 * 256K -> 200K window; 400K -> 300K window; >= 1M -> 786,432).
 */
export function autoCompactWindowForProfile(profile: Pick<ModelProfile, 'contextWindow'>): number {
  const window = normalizePositiveWindow(profile.contextWindow);
  if (window === undefined) {
    return DEFAULT_AUTO_COMPACT_WINDOW;
  }
  if (window >= 1_000_000) return MAX_AUTO_COMPACT_WINDOW;
  if (window > DEFAULT_AUTO_COMPACT_WINDOW) {
    return Math.max(
      DEFAULT_AUTO_COMPACT_WINDOW,
      Math.min(MAX_AUTO_COMPACT_WINDOW, Math.floor(window * 0.75)),
    );
  }
  return Math.max(MIN_AUTO_COMPACT_WINDOW, window);
}

/**
 * Resolves the effective model context window and auto-compact budget using a
 * strict, non-hardcoded precedence chain:
 *   1. Explicit model ID suffix (`[1m]`, `[200k]`)
 *   2. User-configured per-model override (`provider.modelContextWindows`)
 *   3. Dynamically discovered metadata (provider `/models` or `models.dev`)
 *   4. Conservative fallback (`DEFAULT_AUTO_COMPACT_WINDOW = 200_000`)
 */
export function resolveEffectiveContextWindow(params: {
  modelId: string;
  configuredContextWindow?: number;
  discoveredContextWindow?: number;
  discoveredSource?: Extract<ContextWindowSource, 'provider' | 'models-dev'>;
}): ResolvedContextWindow {
  const suffixWindow = normalizePositiveWindow(
    parseContextWindowSuffix(stripModelRoutingPrefix(params.modelId)).contextWindow,
  );
  if (suffixWindow !== undefined) {
    return {
      contextWindow: suffixWindow,
      autoCompactWindow: autoCompactWindowForProfile({ contextWindow: suffixWindow }),
      source: 'suffix',
    };
  }
  const configured = normalizePositiveWindow(params.configuredContextWindow);
  if (configured !== undefined) {
    return {
      contextWindow: configured,
      autoCompactWindow: autoCompactWindowForProfile({ contextWindow: configured }),
      source: 'config',
    };
  }
  const discovered = normalizePositiveWindow(params.discoveredContextWindow);
  if (discovered !== undefined) {
    return {
      contextWindow: discovered,
      autoCompactWindow: autoCompactWindowForProfile({ contextWindow: discovered }),
      source: params.discoveredSource ?? 'provider',
    };
  }
  return {
    autoCompactWindow: DEFAULT_AUTO_COMPACT_WINDOW,
    source: 'default',
  };
}

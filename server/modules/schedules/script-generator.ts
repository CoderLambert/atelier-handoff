/**
 * @file 提供定时脚本任务的 AI 初始化草稿生成服务。
 * @implementation 复用统一模型目标解析器与 LlmClient，以流式 SSE 与空闲超时按项目上下文和用户目标生成结构化 Bash 脚本草稿与建议调度频率，不自动保存或执行。
 * @updated 2026-12-14T15:20:00+08:00
 */
import { AppError } from '#shared/errors.js';
import type { UiLocale } from '#shared/i18n/locale.js';
import {
  scriptDraftSchema,
  type GenerateScriptDraftInput,
  type ScriptDraft,
} from '#shared/schedules.js';
import type { AppConfig, Project } from '#shared/types.js';
import {
  createIdleAbort,
  defaultLlmClient,
  resolveModelTarget,
} from '#server/modules/providers/index.js';

// 测试接缝：单测可压缩到毫秒级，避免真实等待。
export const scriptGeneratorLimits = {
  idleTimeoutMs: 45_000,
  totalTimeoutMs: 300_000,
} as const;

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Missing JSON object');
  }
  return JSON.parse(candidate.slice(start, end + 1)) as unknown;
}

export async function generateScheduleScriptDraft(
  config: AppConfig,
  locale: UiLocale,
  project: Pick<Project, 'id' | 'name' | 'path'>,
  input: GenerateScriptDraftInput,
  signal: AbortSignal,
): Promise<ScriptDraft> {
  const target = resolveModelTarget(config);
  const langRule =
    locale === 'zh-CN'
      ? 'Write title and explanation in Simplified Chinese.'
      : 'Write title and explanation in English.';
  const idle = createIdleAbort({
    idleTimeoutMs: scriptGeneratorLimits.idleTimeoutMs,
    totalTimeoutMs: scriptGeneratorLimits.totalTimeoutMs,
    parentSignal: signal,
  });
  let response;
  try {
    response = await defaultLlmClient.send({
      target,
      taskKind: 'utility',
      maxTokens: 1600,
      maxResponseBytes: 128 * 1024,
      stream: true,
      onActivity: () => idle.noteActivity(),
      system:
        'You generate safe, deterministic, non-interactive Bash scripts for local scheduled automation tasks. ' +
        'Return ONLY a valid JSON object matching: ' +
        '{"title": string, "script": string, "suggestedTiming"?: {"kind":"interval","everySeconds":number}|{"kind":"daily","time":"HH:mm","everyDays":1}|{"kind":"weekly","time":"HH:mm","weekdays":[1..7]}|{"kind":"cron","expression":string}|{"kind":"manual"}, "explanation"?: string, "requiredTools"?: string[]}. ' +
        'Rules: ' +
        '1) Start scripts with `set -euo pipefail` when multi-line. ' +
        '2) Print clear, structured, traceable progress and result details (e.g. branch name, commit summary, changed counts, or issue list). Avoid suppressing useful command output with `2>/dev/null` unless checking optional tool existence, and avoid volatile per-second timestamps so `on_change` diff detection stays accurate. ' +
        '3) If the script should alert on special findings, print a line starting with `ATTENTION:`. ' +
        '4) Never include destructive commands (like `rm -rf /` or `git reset --hard`) unless explicitly requested. ' +
        langRule,
      messages: [
        {
          role: 'user',
          content: JSON.stringify({
            projectName: project.name,
            projectRoot: project.path,
            goal: input.goal,
            ...(input.existingScript?.trim() ? { existingScript: input.existingScript } : {}),
          }),
        },
      ],
      signal: idle.signal,
    });
  } catch (error) {
    signal.throwIfAborted();
    if (idle.firedReason !== null) {
      throw new AppError('SCRIPT_DRAFT_TIMEOUT', '生成脚本草稿超时，请重试。', 504, true);
    }
    throw error;
  } finally {
    idle.close();
  }

  if (response.stopReason === 'max_tokens' || response.stopReason === 'refusal') {
    throw new AppError('SCRIPT_DRAFT_FAILED', '模型未能完整生成脚本草稿，请精简描述后重试。', 502);
  }

  const text = response.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('\n')
    .trim();

  try {
    const parsed = extractJsonObject(text);
    const validated = scriptDraftSchema.safeParse(parsed);
    if (!validated.success) {
      throw new AppError('SCRIPT_DRAFT_INVALID', '生成的脚本草稿格式不符合预期，请重试。', 502);
    }
    return validated.data;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('SCRIPT_DRAFT_INVALID', '无法解析 AI 返回的脚本草稿，请重试。', 502);
  }
}

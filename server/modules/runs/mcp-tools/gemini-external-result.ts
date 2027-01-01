/**
 * @file 校验外置 Gemini MCP 回执。
 * @implementation 读取固定作业字段，限制模式和会话 URL，忽略远端错误文本与本地工件路径。
 * @updated 2027-01-01T21:45:13+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import { resolveGeminiPage } from '#server/modules/cloud-sessions/index.js';

const externalJobSchema = z.object({
  job_id: z.string().regex(/^\d{8}-\d{6}-[a-f0-9]{6}$/),
  status: z.enum([
    'queued',
    'pending',
    'running',
    'done',
    'attention',
    'failed',
    'canceled',
    'incomplete',
  ]),
  mode_requested: z.literal('task'),
  mode_verified: z.enum(['task', 'chat']).optional(),
  conversation_url: z.string().optional(),
  response_markdown: z.string().optional(),
  response_truncated: z.boolean().optional(),
  needs_user_action: z.enum(['login_required', 'human_verification_required']).optional(),
  error: z.object({ code: z.string() }).optional(),
});

export type ExternalGeminiJob = z.infer<typeof externalJobSchema>;

export function parseExternalGeminiJob(value: unknown): ExternalGeminiJob | undefined {
  const text =
    typeof value === 'string'
      ? value
      : value instanceof AppError &&
          value.code === 'MCP_TOOL_FAILED' &&
          value.message.includes('\n')
        ? value.message.slice(value.message.indexOf('\n') + 1)
        : undefined;
  if (!text) return;
  try {
    const parsed = externalJobSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export function externalGeminiThread(raw: string): string | undefined {
  const page = resolveGeminiPage(raw);
  return page?.sessionUrl === raw ? page.sessionUrl : undefined;
}

export function externalGeminiReply(job: ExternalGeminiJob) {
  const text = job.response_markdown
    ?.replace(
      /\n\n---\n\[Truncated inline response at \d+ bytes \(total \d+ bytes\)\. Full reply saved at: [^\n]*\]\s*$/u,
      '',
    )
    .trim();
  if (!text) return;
  const cap = 24_000;
  return {
    replyText: text.slice(0, cap),
    replyTruncated: job.response_truncated || text.length > cap || undefined,
  };
}

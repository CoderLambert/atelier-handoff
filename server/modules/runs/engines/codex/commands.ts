/**
 * @file 通过隔离的 app-server 连接读取 Codex 技能与额度，或分叉原生线程。
 * @implementation 复核登录、配置、源线程和分叉回执。只公开技能说明、额度窗口和账户使用汇总，结束后回收连接。可信项目还可查询脱敏的扩展目录。
 * @updated 2027-01-01T21:45:00+08:00
 */
import { AppError } from '#shared/errors.js';
import type { CodexExtensions } from '#shared/sessions/interop/codex.js';
import { listExtensions } from './extensions.js';
import { z } from 'zod';
import { startCodexTransport } from '#server/infra/agent/codex/transport.js';
import { rejectRequest } from './approvals.js';
import { handshake, inspectProfile } from './profile.js';
import type { CodexProfile } from './factory.js';
import { thread, type Transport } from './types.js';
import { history, lastCompletedTurn } from './history.js';
import { listSkills } from './skills.js';

const window = z
  .object({ usedPercent: z.int().nonnegative(), windowDurationMins: z.int().positive().nullish() })
  .nullish();
const limits = z.object({ rateLimits: z.object({ primary: window, secondary: window }) });
const count = z.int().nonnegative();
const account = z.object({
  summary: z.object({ lifetimeTokens: count.nullish() }),
  dailyUsageBuckets: z
    .array(z.object({ startDate: z.iso.date(), tokens: count }))
    .max(36525)
    .nullish(),
});
function formatWindows({ rateLimits }: z.infer<typeof limits>) {
  const values = [rateLimits.primary, rateLimits.secondary].flatMap((w) => {
    if (!w) return [];
    const m = w.windowDurationMins;
    const label = !m ? '' : m % 1440 === 0 ? m / 1440 + 'd' : m % 60 === 0 ? m / 60 + 'h' : m + 'm';
    return [(label ? label + ' · ' : '') + w.usedPercent + '%'];
  });
  return values.join(' / ');
}
async function usage(transport: Transport, signal: AbortSignal) {
  // Optional RPC payloads are validated independently. A schema mismatch for one
  // must not terminate the shared connection while the other request is pending.
  const [windows, tokens] = await Promise.all([
    transport.request('account/rateLimits/read', {}, z.unknown()).catch(() => undefined),
    transport.request('account/usage/read', {}, z.unknown()).catch(() => undefined),
  ]);
  signal.throwIfAborted();
  const parsed = limits.safeParse(windows);
  const usage = parsed.success ? formatWindows(parsed.data) : undefined;
  const summary = account.safeParse(tokens).data;
  const lifetimeTokens = summary?.summary.lifetimeTokens;
  const buckets = summary?.dailyUsageBuckets;
  if (!usage && lifetimeTokens == null && !buckets) throw new Error('usage_unavailable');
  return {
    ...(usage && { usage }),
    ...(lifetimeTokens != null && { lifetimeTokens }),
    ...(buckets && {
      activeDays: new Set(buckets.filter((day) => day.tokens > 0).map((day) => day.startDate)).size,
    }),
  };
}

async function fork(transport: Transport, cwd: string, threadId: string | null, side: boolean) {
  if (!threadId) throw new Error('thread_unavailable');
  const stored = await transport.request(
    'thread/read',
    { threadId, includeTurns: false },
    z.object({ thread }),
  );
  if (stored.thread.id !== threadId || stored.thread.cwd !== cwd)
    throw new Error('thread_mismatch');
  const lastTurnId = side ? await lastCompletedTurn(transport, threadId) : undefined;
  if (side && !lastTurnId)
    throw new AppError('CODEX_SIDE_NO_HISTORY', '完成至少一轮回复后再打开旁问。', 409);
  if (!side) await history(transport, threadId);
  const result = await transport.request(
    'thread/fork',
    {
      threadId,
      cwd,
      excludeTurns: true,
      ...(lastTurnId && { lastTurnId }),
      sandbox: 'read-only',
      approvalPolicy: 'on-request',
      approvalsReviewer: 'user',
      config: { web_search: 'disabled' },
    },
    z.object({
      thread: thread.extend({ forkedFromId: z.literal(threadId) }),
      cwd: z.literal(cwd),
      approvalPolicy: z.literal('on-request'),
      approvalsReviewer: z.literal('user'),
      sandbox: z.object({ type: z.literal('readOnly'), networkAccess: z.literal(false) }),
    }),
  );
  if (result.thread.id === threadId || result.thread.cwd !== cwd)
    throw new Error('thread_mismatch');
  return result.thread.id;
}

export async function codexCommand(
  options: CodexProfile,
  cwd: string,
  threadId: string | null,
  action: 'skills' | 'usage' | 'fork' | 'side-fork' | 'extensions',
  signal: AbortSignal,
): Promise<{
  skills?: { name: string; description: string }[];
  extensions?: CodexExtensions;
  usage?: string;
  lifetimeTokens?: number;
  activeDays?: number;
  threadId?: string;
}> {
  signal.throwIfAborted();
  const transport = startCodexTransport({
    executable: options.executable,
    cwd,
    personal: options.personal,
    trustedRoot: options.trustedRoot,
    validateTrust: options.validateTrust,
    env: options.env,
    controlled: true,
    timeoutMs: 12000,
    signal,
    receive(message) {
      rejectRequest(transport, message);
    },
    disconnected() {},
  });
  try {
    await handshake(transport, action === 'extensions' || action === 'side-fork');
    await inspectProfile(transport, cwd, options.personal, options.trustedRoot);
    if (action === 'extensions') {
      const extensions = await listExtensions(transport, cwd, options, signal);
      signal.throwIfAborted();
      return { extensions };
    }
    if (action === 'skills') {
      const skills = await listSkills(transport, cwd, { ...options, signal });
      return {
        skills: Array.from(skills.values(), ({ name, description }) => ({
          name,
          description: options.trustedRoot ? '' : description.slice(0, 300),
        })),
      };
    }
    if (action === 'usage') return await usage(transport, signal);
    if (action === 'fork' || action === 'side-fork')
      return { threadId: await fork(transport, cwd, threadId, action === 'side-fork') };
    throw new Error('unsupported_action');
  } finally {
    await transport.close();
  }
}

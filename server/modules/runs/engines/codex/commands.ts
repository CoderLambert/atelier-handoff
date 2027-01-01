/**
 * @file 通过隔离的 app-server 连接读取 Codex 技能与额度，或分叉原生线程。
 * @implementation 复核登录、配置、源线程和分叉回执。只公开技能说明和窗口百分比，结束后回收连接。可信项目还可查询脱敏的扩展目录。
 * @updated 2027-01-01T20:25:00+08:00
 */
import type { CodexExtensions } from '#shared/sessions/interop/codex.js';
import { listExtensions } from './extensions.js';
import { z } from 'zod';
import { startCodexTransport } from '#server/infra/agent/codex/transport.js';
import { rejectRequest } from './approvals.js';
import { handshake, inspectProfile } from './profile.js';
import type { CodexProfile } from './factory.js';
import { thread, type Transport } from './types.js';
import { history } from './history.js';
import { listSkills } from './skills.js';

const window = z
  .object({ usedPercent: z.int().nonnegative(), windowDurationMins: z.int().positive().nullish() })
  .nullish();
const limits = z.object({ rateLimits: z.object({ primary: window, secondary: window }) });
async function usage(transport: Transport) {
  const { rateLimits } = await transport
    .request('account/rateLimits/read', {}, limits)
    .catch(() => {
      throw new Error('usage_unavailable');
    });
  const values = [rateLimits.primary, rateLimits.secondary].flatMap((w) => {
    if (!w) return [];
    const m = w.windowDurationMins;
    const label = !m ? '' : m % 1440 === 0 ? m / 1440 + 'd' : m % 60 === 0 ? m / 60 + 'h' : m + 'm';
    return [(label ? label + ' · ' : '') + w.usedPercent + '%'];
  });
  if (!values.length) throw new Error('usage_unavailable');
  return values.join(' / ');
}

async function fork(transport: Transport, cwd: string, threadId: string | null) {
  if (!threadId) throw new Error('thread_unavailable');
  const stored = await transport.request(
    'thread/read',
    { threadId, includeTurns: false },
    z.object({ thread }),
  );
  if (stored.thread.id !== threadId || stored.thread.cwd !== cwd)
    throw new Error('thread_mismatch');
  await history(transport, threadId);
  const result = await transport.request(
    'thread/fork',
    {
      threadId,
      cwd,
      excludeTurns: true,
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
  action: 'skills' | 'usage' | 'fork' | 'extensions',
  signal: AbortSignal,
): Promise<{
  skills?: { name: string; description: string }[];
  extensions?: CodexExtensions;
  usage?: string;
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
    await handshake(transport, action === 'extensions');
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
    if (action === 'usage') return { usage: await usage(transport) };
    if (action === 'fork') return { threadId: await fork(transport, cwd, threadId) };
    throw new Error('unsupported_action');
  } finally {
    await transport.close();
  }
}

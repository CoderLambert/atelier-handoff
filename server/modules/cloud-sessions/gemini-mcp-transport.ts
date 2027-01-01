/**
 * @file 将固定 Gemini 工作流绑定到已授权的外置 MCP 调用器。
 * @implementation 按请求、作业、线程三层校验回执，提交不明时只允许指定作业的只读核对。
 * @updated 2027-01-02T00:00:25+08:00
 */
import { randomUUID } from 'node:crypto';
import { addAbortListener } from 'node:events';
import { z } from 'zod';
import type { CloudTurn } from '#shared/desktop/cloud-sessions.js';
import { AppError } from '#shared/errors.js';
import type { GeminiTransport } from './gemini-client.js';
import { resolveGeminiPage } from './gemini-submission.js';

export type GeminiMcpCall = (
  name: 'gemini_send' | 'gemini_result',
  args: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<unknown>;

const maxTurns = 256;
const maxReplyChars = 24_000;
const jobSchema = z.object({
  job_id: z.string().regex(/^\d{8}-\d{6}-[a-f0-9]{6}$/u),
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
});
const envelopeSchema = z.object({
  isError: z.boolean().optional(),
  structuredContent: z.unknown().optional(),
  content: z.array(z.unknown()).optional(),
});
const textBlockSchema = z.object({ type: z.literal('text'), text: z.string() });

type Job = z.infer<typeof jobSchema>;

interface TurnRecord {
  readonly turn: CloudTurn;
  readonly request: string;
  readonly lineage: string;
  jobId?: string;
  thread?: string;
  entry?: string;
  next?: true;
  identityConflict?: true;
  locallyStopped?: true;
  operation?: AbortController;
}

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
}

function parseJob(value: unknown): Job | undefined {
  const payload = parseJson(value);
  const envelope = envelopeSchema.safeParse(payload);
  if (envelope.data?.isError) return;
  const direct = jobSchema.safeParse(payload);
  if (direct.success) return direct.data;
  if (!envelope.success) return;
  const { structuredContent, content } = envelope.data;
  const text = content?.length === 1 ? textBlockSchema.safeParse(content[0]).data?.text : undefined;
  return jobSchema.safeParse(structuredContent ?? parseJson(text)).data;
}

function update(record: TurnRecord, status: CloudTurn['status'], message?: string): void {
  Object.assign(record.turn, {
    status,
    message,
    canFollowUp: status === 'completed' && !record.next,
  });
}

function complete(record: TurnRecord, job: Job): void {
  const reply = job.response_markdown
    ?.replace(
      /\n\n---\n\[Truncated inline response at \d+ bytes \(total \d+ bytes\)\. Full reply saved at: [^\n]*\]\s*$/u,
      '',
    )
    .trim();
  if (job.mode_verified !== 'task' || !job.conversation_url || !reply) {
    update(record, 'uncertain', 'external_result_unverified');
    return;
  }
  Object.assign(record.turn, {
    sessionUrl: job.conversation_url,
    replyText: reply.slice(0, maxReplyChars),
    replyTruncated: job.response_truncated || reply.length > maxReplyChars || undefined,
  });
  update(record, 'completed');
}

export function mcpGeminiTransport(call: GeminiMcpCall): GeminiTransport {
  const records = new Map<string, TurnRecord>();
  const requests = new Map<string, TurnRecord>();
  const jobOwners = new Map<string, string>();
  const threadOwners = new Map<string, string>();

  function requireTurn(turnId: string): TurnRecord {
    const record = records.get(turnId);
    if (!record) throw new AppError('CLOUD_TURN_NOT_FOUND', '找不到该 Gemini 任务。', 404);
    return record;
  }

  function verifyIdentity(record: TurnRecord, job: Job): boolean {
    const owner = jobOwners.get(job.job_id);
    if ((record.jobId && record.jobId !== job.job_id) || (owner && owner !== record.turn.turnId)) {
      record.identityConflict = true;
      update(record, 'uncertain', 'external_job_changed');
      return false;
    }
    record.jobId = job.job_id;
    jobOwners.set(job.job_id, record.turn.turnId);
    const thread = job.conversation_url;
    const page = thread ? resolveGeminiPage(thread) : undefined;
    // On first submission CDP can report the home page before the thread URL appears.
    if (
      page &&
      page.entryUrl === thread &&
      !record.thread &&
      (!record.entry || record.entry === thread) &&
      job.mode_verified !== 'chat' &&
      ['queued', 'pending', 'running'].includes(job.status)
    ) {
      record.entry = thread;
      return true;
    }
    const remoteId = thread?.split('/').at(-1);
    const threadOwner = remoteId && threadOwners.get(remoteId);
    if (
      job.mode_verified === 'chat' ||
      (thread !== undefined &&
        (page?.sessionUrl !== thread ||
          (record.entry && page.entryUrl !== record.entry) ||
          (record.thread && thread !== record.thread) ||
          (threadOwner && threadOwner !== record.lineage)))
    ) {
      record.identityConflict = true;
      update(record, 'uncertain', 'external_thread_unverified');
      return false;
    }
    if (thread && remoteId) {
      record.thread = thread;
      threadOwners.set(remoteId, record.lineage);
    }
    return true;
  }

  function applyJob(record: TurnRecord, job: Job): void {
    if (!verifyIdentity(record, job)) return;
    switch (job.status) {
      case 'done':
        complete(record, job);
        return;
      case 'attention':
        update(
          record,
          'paused',
          job.needs_user_action === 'login_required'
            ? 'auth'
            : (job.needs_user_action ?? 'external_attention'),
        );
        return;
      case 'failed':
        update(record, 'failed', 'external_job_failed');
        return;
      case 'canceled':
        update(record, 'stopped', 'external_job_stopped');
        return;
      case 'incomplete':
        update(record, 'uncertain', 'external_job_incomplete');
        return;
      default:
        update(record, 'waiting');
    }
  }

  async function invoke(
    record: TurnRecord,
    name: Parameters<GeminiMcpCall>[0],
    args: Parameters<GeminiMcpCall>[1],
    signal: AbortSignal | undefined,
  ): Promise<CloudTurn> {
    const operation = new AbortController();
    record.operation = operation;
    const activeSignal = signal ? AbortSignal.any([signal, operation.signal]) : operation.signal;
    let abortListener: ReturnType<typeof addAbortListener> | undefined;
    const aborted = new Promise<undefined>((resolve) => {
      abortListener = addAbortListener(activeSignal, () => resolve(undefined));
    });
    let job: Job | undefined;
    try {
      job = parseJob(await Promise.race([call(name, args, activeSignal), aborted]));
    } catch {
      // Raw MCP errors can include browser or artifact details.
    } finally {
      abortListener?.[Symbol.dispose]();
      if (record.operation === operation) {
        record.operation = undefined;
        if (job && !activeSignal.aborted) {
          record.locallyStopped = undefined;
          applyJob(record, job);
        } else if (name === 'gemini_send') {
          update(record, 'uncertain', 'submission_unconfirmed');
        } else if (!activeSignal.aborted) {
          update(record, 'uncertain', 'external_result_unavailable');
        }
      }
    }
    return { ...record.turn };
  }

  function readJob(turnId: string, recheck: boolean, signal?: AbortSignal): Promise<CloudTurn> {
    signal?.throwIfAborted();
    const record = requireTurn(turnId);
    const { status } = record.turn;
    const canRecheck =
      recheck && (status === 'uncertain' || status === 'paused' || record.locallyStopped);
    if (
      !record.jobId ||
      record.identityConflict ||
      record.operation ||
      (status !== 'waiting' && !canRecheck)
    )
      return Promise.resolve({ ...record.turn });
    return invoke(record, 'gemini_result', { job_id: record.jobId, wait_seconds: 0 }, signal);
  }

  return {
    async submit(input, signal) {
      signal?.throwIfAborted();
      const request = JSON.stringify([input.promptText, input.branchName, input.turnId]);
      const existing = requests.get(input.requestId);
      if (existing) {
        if (existing.request !== request)
          throw new AppError('CLOUD_REQUEST_CONFLICT', '该 Gemini 请求编号已用于另一项操作。', 409);
        return { ...existing.turn };
      }
      if (records.size >= maxTurns)
        throw new AppError('CLOUD_TURN_LIMIT', 'Gemini 任务记录已达到运行时上限。', 409);
      const previous = input.turnId === undefined ? undefined : requireTurn(input.turnId);
      if (previous && (!previous.jobId || !previous.thread || !previous.turn.canFollowUp)) {
        throw new AppError('CLOUD_TURN_NOT_READY', '只能沿用已完成的 Gemini 任务继续追问。', 409);
      }
      const turnId = randomUUID();
      const record: TurnRecord = {
        request,
        lineage: previous?.lineage ?? turnId,
        thread: previous?.thread,
        turn: {
          turnId,
          requestId: input.requestId,
          branchName: previous?.turn.branchName ?? input.branchName,
          turnCount: (previous?.turn.turnCount ?? 0) + 1,
          status: 'submitting',
        },
      };
      if (previous) {
        previous.next = true;
        previous.turn.canFollowUp = false;
      }
      records.set(turnId, record);
      requests.set(input.requestId, record);
      return invoke(
        record,
        'gemini_send',
        {
          prompt: input.promptText,
          mode: 'task',
          intent: 'light_edit',
          raw_prompt: true,
          model: 'default',
          thinking_level: 'default',
          wait_seconds: 0,
          reuse_current: false,
          force: false,
          continue_last: false,
          ...(previous?.jobId ? { continue_job_id: previous.jobId } : {}),
        },
        signal,
      );
    },
    async read(turnId, signal) {
      return readJob(turnId, false, signal);
    },
    async stop(turnId) {
      const record = requireTurn(turnId);
      if (['completed', 'failed', 'stopped'].includes(record.turn.status))
        return { ...record.turn };
      const operation = record.operation;
      record.operation = undefined;
      record.locallyStopped = true;
      update(record, 'stopped');
      operation?.abort();
      return { ...record.turn };
    },
    async recheck(turnId, signal) {
      return readJob(turnId, true, signal);
    },
    async findRequest(requestId, signal) {
      signal?.throwIfAborted();
      const record = requests.get(requestId);
      return record ? { ...record.turn } : undefined;
    },
  };
}

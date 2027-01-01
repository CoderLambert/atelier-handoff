/**
 * @file 将受控 Gemini 任务绑定到运行已选的项目专属外置 MCP。
 * @implementation 复用 MCP 审批与派发重验，记录进程内幂等作业和原线程，提交不明时只读核验。
 * @updated 2027-01-01T21:46:32+08:00
 */
import { createHash, randomUUID } from 'node:crypto';
import type {
  CloudTurn,
  CloudTurnActionRequest,
  CloudTurnFollowUpRequest,
  CloudTurnStartRequest,
} from '#shared/desktop/cloud-sessions.js';
import { AppError } from '#shared/errors.js';
import { acquireGeminiThread, geminiWebProvider } from '#server/modules/cloud-sessions/index.js';
import type { EnabledMcp } from '#server/infra/skills/extensions.js';
import { invokeCheckedMcp, type CheckedMcpHost } from './checked-mcp.js';
import { currentGrants } from './external-grants.js';
import {
  externalGeminiReply,
  externalGeminiThread,
  parseExternalGeminiJob,
  type ExternalGeminiJob,
} from './gemini-external-result.js';
import type { RunMcpToolHost } from './types.js';

type Host = RunMcpToolHost & CheckedMcpHost;
const serverName = 'gemini-web-fixed';
const sendName = 'gemini_send';
const statusName = 'gemini_result';
const maxTurns = 256;
const maxRemoteWaitSeconds = 20;

interface ExternalTurn {
  readonly scope: string;
  readonly projectId: string;
  readonly lineage: string;
  readonly serverId: string;
  readonly serverVersion: number;
  readonly browserRevision: RunMcpToolHost['run']['browserRevision'];
  readonly fingerprint: string;
  readonly turn: CloudTurn;
  next?: ExternalTurn;
  jobId?: string;
  threadUrl?: string;
  unlock?: () => void;
  submitting?: boolean;
  reading?: boolean;
  identityConflict?: boolean;
}

const records = new Map<string, ExternalTurn>();
const requests = new Map<string, ExternalTurn>();

function hasSelectedPair(server: EnabledMcp): boolean {
  return (
    server.allowedTools.some(({ name, access }) => name === sendName && access === 'approval') &&
    server.allowedTools.some(({ name, access }) => name === statusName && access === 'read')
  );
}

function isProjectServer(server: EnabledMcp, projectId: string): boolean {
  return (
    server.projectId === projectId &&
    server.name === serverName &&
    server.shareAcrossProjects !== true &&
    server.provider !== 'playwright-browser' &&
    server.enabled &&
    server.status === 'connected' &&
    hasSelectedPair(server)
  );
}

function hasCurrentPair(host: Host, server: EnabledMcp, projectId: string): boolean {
  const grants = currentGrants(host, server);
  if (grants?.get(sendName) !== 'approval' || grants.get(statusName) !== 'read') return false;
  const current = host.getExtension(server.id);
  return current.kind === 'mcp' && isProjectServer(current, projectId);
}

function finish(record: ExternalTurn, status: CloudTurn['status'], message?: string): void {
  Object.assign(record.turn, { status, message, canFollowUp: status === 'completed' });
  if (status === 'completed' || status === 'failed' || status === 'stopped') {
    record.unlock?.();
    record.unlock = undefined;
  }
}

function applyJob(projectId: string, record: ExternalTurn, job: ExternalGeminiJob): void {
  if (record.jobId && record.jobId !== job.job_id) {
    record.identityConflict = true;
    finish(record, 'uncertain', 'external_job_changed');
    return;
  }
  record.jobId = job.job_id;
  const thread = job.conversation_url && externalGeminiThread(job.conversation_url);
  if (
    job.mode_verified === 'chat' ||
    (job.conversation_url && !thread) ||
    (record.threadUrl && thread && record.threadUrl !== thread)
  ) {
    record.identityConflict = true;
    finish(record, 'uncertain', 'external_thread_unverified');
    return;
  }
  if (thread && !record.threadUrl) {
    const remoteId = thread.split('/').at(-1);
    const alreadyBound = [...records.values()].some(
      (candidate) =>
        candidate.projectId === projectId &&
        candidate.lineage !== record.lineage &&
        candidate.threadUrl?.split('/').at(-1) === remoteId,
    );
    if (alreadyBound) {
      record.identityConflict = true;
      finish(record, 'uncertain', 'external_thread_unverified');
      return;
    }
    try {
      record.unlock = acquireGeminiThread(projectId, thread, record.turn.turnId);
      record.threadUrl = thread;
    } catch {
      finish(record, 'uncertain', 'external_thread_busy');
      return;
    }
  }
  switch (job.status) {
    case 'done': {
      const reply = externalGeminiReply(job);
      if (!thread || job.mode_verified !== 'task' || !reply) {
        finish(record, 'uncertain', 'external_result_unverified');
        return;
      }
      Object.assign(record.turn, reply, { sessionUrl: thread });
      finish(record, 'completed');
      return;
    }
    case 'attention':
      finish(
        record,
        'paused',
        job.needs_user_action === 'login_required'
          ? 'auth'
          : (job.needs_user_action ?? 'external_attention'),
      );
      return;
    case 'failed':
      finish(record, 'failed', 'external_job_failed');
      return;
    case 'canceled':
      finish(record, 'stopped', 'external_job_stopped');
      return;
    case 'incomplete':
      finish(record, 'uncertain', 'external_job_incomplete');
      return;
    default:
      finish(record, 'waiting');
  }
}

export function createGeminiExternal(host: Host) {
  const { projectId, run } = host;
  if (!projectId || run.projectId !== projectId || !run.sessionId) return;
  const matches = host.mcp.filter((server) => isProjectServer(server, projectId));
  const [server] = matches;
  if (matches.length !== 1 || !server || !hasCurrentPair(host, server, projectId)) return;
  return bindGeminiExternal(host, projectId, server);
}

function bindGeminiExternal(host: Host, projectId: string, server: EnabledMcp) {
  const { run } = host;
  const scope = JSON.stringify([projectId, run.sessionId]);

  function authorize(inputProjectId: string): void {
    if (inputProjectId !== projectId)
      throw new AppError('CLOUD_TURN_NOT_FOUND', '找不到该 Gemini 任务。', 404);
    host.verifyCurrent();
    host.toolSignal().throwIfAborted();
    if (!hasCurrentPair(host, server, projectId)) {
      throw new AppError('MCP_TOOL_NOT_ALLOWED', 'Gemini MCP 工具授权或配置已变更。', 403);
    }
  }

  function requireBinding(record: ExternalTurn | undefined): ExternalTurn {
    if (
      !record ||
      record.scope !== scope ||
      record.serverId !== server.id ||
      record.serverVersion !== server.version ||
      record.browserRevision !== run.browserRevision
    ) {
      throw new AppError('CLOUD_TURN_NOT_FOUND', '找不到该 Gemini 任务。', 404);
    }
    return record;
  }

  function submit(
    input: CloudTurnStartRequest | CloudTurnFollowUpRequest,
    toolCallId: string,
    previousTurnId?: string,
  ): Promise<CloudTurn> {
    authorize(input.projectId);
    if (run.mode !== 'edit')
      throw new AppError('MCP_TOOL_NOT_ALLOWED', '发送 Gemini 任务需要受控修改模式。', 403);
    const requestKey = JSON.stringify([scope, input.requestId]);
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          previousTurnId ?? null,
          input.promptText,
          'branchName' in input ? input.branchName : null,
          'entryUrl' in input ? (input.entryUrl ?? null) : null,
        ]),
      )
      .digest('hex');
    const duplicate = requests.get(requestKey);
    if (duplicate) {
      const record = requireBinding(duplicate);
      if (record.fingerprint !== fingerprint)
        throw new AppError('CLOUD_REQUEST_CONFLICT', '该 Gemini 请求编号已用于另一项操作。', 409);
      return Promise.resolve({ ...record.turn });
    }
    if (records.size >= maxTurns)
      throw new AppError('CLOUD_TURN_LIMIT', 'Gemini 任务记录已达到运行时上限。', 409);
    const previous = previousTurnId ? requireBinding(records.get(previousTurnId)) : undefined;
    if (
      previous &&
      (!previous.jobId ||
        !previous.threadUrl ||
        previous.turn.status !== 'completed' ||
        previous.next)
    )
      throw new AppError('CLOUD_TURN_NOT_READY', '只能沿用已完成的 Gemini 任务继续追问。', 409);
    if ('entryUrl' in input && input.entryUrl && input.entryUrl !== geminiWebProvider.entryUrl)
      throw new AppError('CLOUD_GEMINI_ENTRY_INVALID', '外置 Gemini 使用项目已配置的入口。', 400);
    const turnId = randomUUID();
    const turn: CloudTurn = {
      turnId,
      requestId: input.requestId,
      status: 'submitting',
      branchName: previous?.turn.branchName ?? ('branchName' in input ? input.branchName : ''),
      turnCount: (previous?.turn.turnCount ?? 0) + 1,
    };
    const record: ExternalTurn = {
      turn,
      scope,
      projectId,
      lineage: previous?.lineage ?? turnId,
      serverId: server.id,
      serverVersion: server.version,
      browserRevision: run.browserRevision,
      fingerprint,
      threadUrl: previous?.threadUrl,
      submitting: true,
    };
    if (record.threadUrl) record.unlock = acquireGeminiThread(projectId, record.threadUrl, turnId);
    if (previous) {
      previous.next = record;
      previous.turn.canFollowUp = false;
    }
    records.set(turnId, record);
    requests.set(requestKey, record);
    return dispatchSubmission(record, input.promptText, toolCallId, previous);
  }

  async function dispatchSubmission(
    record: ExternalTurn,
    prompt: string,
    toolCallId: string,
    previous?: ExternalTurn,
  ): Promise<CloudTurn> {
    let dispatched = false;
    const trackedHost: CheckedMcpHost = {
      ...host,
      dispatchMcp: (selected, cwd, name, args, signal, beforeCall, ...rest) =>
        host.dispatchMcp(
          selected,
          cwd,
          name,
          args,
          signal,
          async () => {
            await beforeCall?.();
            signal.throwIfAborted();
            dispatched = true;
          },
          ...rest,
        ),
    };
    let job: ExternalGeminiJob | undefined;
    try {
      job = parseExternalGeminiJob(
        await invokeCheckedMcp(trackedHost, {
          source: { kind: 'external', shared: false },
          server,
          name: sendName,
          access: 'approval',
          args: {
            prompt,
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
          toolCallId,
          recheck: () => authorize(projectId),
        }),
      );
    } catch (error) {
      job = dispatched ? parseExternalGeminiJob(error) : undefined;
    } finally {
      record.submitting = false;
    }
    if (job) {
      dispatched = true;
      const jobId = job.job_id;
      const known = [...records.values()].some(
        (candidate) =>
          candidate !== record && candidate.serverId === server.id && candidate.jobId === jobId,
      );
      if (known) {
        record.identityConflict = true;
        job = undefined;
      } else record.jobId = job.job_id;
    }
    if (!dispatched) {
      finish(record, 'failed', 'external_submission_blocked');
      if (previous?.next === record) {
        previous.next = undefined;
        previous.turn.canFollowUp = true;
      }
    } else {
      try {
        authorize(projectId);
        if (job) applyJob(projectId, record, job);
        else finish(record, 'uncertain', 'submission_unconfirmed');
      } catch {
        finish(record, 'uncertain', 'submission_unconfirmed');
      }
    }
    return { ...record.turn };
  }

  return {
    verify(input: CloudTurnActionRequest): void {
      authorize(input.projectId);
      requireBinding(records.get(input.turnId));
    },
    async start(input: CloudTurnStartRequest, toolCallId: string): Promise<CloudTurn> {
      return submit(input, toolCallId);
    },
    async followUp(input: CloudTurnFollowUpRequest, toolCallId: string): Promise<CloudTurn> {
      return submit(input, toolCallId, input.turnId);
    },
    async status(
      input: CloudTurnActionRequest,
      waitSeconds: number,
      toolCallId?: string,
    ): Promise<CloudTurn> {
      authorize(input.projectId);
      const record = requireBinding(records.get(input.turnId));
      if (
        !record.jobId ||
        record.identityConflict ||
        record.submitting ||
        record.reading ||
        ['completed', 'failed', 'stopped'].includes(record.turn.status)
      )
        return { ...record.turn };
      const wait = Number.isFinite(waitSeconds)
        ? Math.min(maxRemoteWaitSeconds, Math.max(0, waitSeconds))
        : 0;
      record.reading = true;
      let result: ExternalGeminiJob | undefined;
      let transportFailed = false;
      try {
        result = parseExternalGeminiJob(
          await invokeCheckedMcp(host, {
            source: { kind: 'external', shared: false },
            server,
            name: statusName,
            access: 'read',
            args: { job_id: record.jobId, wait_seconds: wait },
            toolCallId: toolCallId ?? record.turn.turnId,
            recheck: () => authorize(projectId),
          }),
        );
      } catch (error) {
        transportFailed = !(error instanceof AppError && error.code === 'MCP_TOOL_FAILED');
        result = parseExternalGeminiJob(error);
      } finally {
        record.reading = false;
      }
      authorize(input.projectId);
      if (result) applyJob(projectId, record, result);
      else if (transportFailed) record.turn.message = 'external_result_temporarily_unavailable';
      else finish(record, 'uncertain', 'external_result_unavailable');
      return { ...record.turn };
    },
  };
}

/**
 * @file 接收原生 SDK 的规划交接并保存待评审提案。
 * @implementation 原生草稿仅限父级，提交前封存调查授权，子任务不得通过审批回调获得任何附加权限。
 * @updated 2026-12-31T23:22:00+08:00
 */
import { getPlatformCapabilities } from '#server/infra/platform/capabilities.js';
import { openReadOnly } from '#server/infra/platform/fs-safe.js';
import { pathsEqual } from '#server/infra/platform/path.js';
import type {
  CanUseTool,
  PreToolUseHookInput,
  SDKResultMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, realpath, rm, type FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { z } from 'zod';
import { channelAssistantProjectId } from '#shared/channels/channels.js';
import { resolveRunScope, runScopeKey } from '#shared/run/scope.js';
import { planProposalSchema } from '#shared/sessions/session-commands.js';
import { AppError, type Run, type Session } from '#shared/types.js';
import { inside } from '#server/infra/attachments/files.js';
import { findLatestCompletedForkAnchor, prepareSdkResume } from '#server/infra/agent/sdk-resume.js';
import type { Store } from '#server/store.js';
import type { ParseMcpInput } from '../mcp-tools/types.js';
import { isErrnoException } from '#shared/errors.js';
import { bindProposalInvestigation, type InvestigationInput } from './investigation.js';

export const exitPlanTool = 'ExitPlanMode';
export const draftTools = ['Write', 'Edit'];
const draftByteLimit = 24_000 * 3; // UTF-8 upper bound for the shared UTF-16 limit.
const nativeExit = z.object({ plan: z.string().max(draftByteLimit), planFilePath: z.string() });
const draftName = /^[a-z0-9][a-z0-9_-]*\.md$/iu;

export const proposalPrompt = {
  type: 'custom',
  snapshot: false,
  prompt:
    '本轮仅调查并起草供用户评审的实施方案，不实施或修改项目，不运行命令，不发布交付物。使用本轮受控工具核对项目证据。' +
    '将完整方案写到 SDK 指定的原生计划草稿，再调用 ExitPlanMode 提交工作台评审。没有用户批准，不执行方案。缺少关键事实时可以澄清后结束本轮。',
} as const;

export function prepareRunSdkResume(store: Store, session: Session, run: Run) {
  if (run.purpose !== 'plan-proposal')
    return { ...prepareSdkResume(store, session, run), planContextAnchor: undefined };
  const recovery = store.readTransaction(() => store.sessionSnapshots.readRecovery(session.id));
  const targetScope = runScopeKey(resolveRunScope(run));
  const latest = findLatestCompletedForkAnchor({
    messages: recovery.messages,
    runs: recovery.runs.filter(
      (item) =>
        item.projectId === run.projectId && runScopeKey(resolveRunScope(item)) === targetScope,
    ),
  });
  return {
    configKey: '',
    resumeExisting: false,
    recovery,
    compactAnchor: undefined,
    recoveryForkAnchor: undefined,
    planContextAnchor: latest?.anchor,
  };
}

export class PlanProposalSdk {
  private research?: Awaited<ReturnType<typeof bindProposalInvestigation>>;

  get investigation() {
    return this.research;
  }

  async bindInvestigation(input: InvestigationInput) {
    this.research = await bindProposalInvestigation(this.store, this.run, this.workspace, input);
  }

  checkInvestigation(
    event: PreToolUseHookInput,
    args: Record<string, unknown>,
    forbidden: boolean,
  ) {
    if (
      event.agent_id === undefined &&
      event.agent_type === undefined &&
      event.tool_name !== 'Agent'
    )
      return;
    if (forbidden || !this.investigation) throw new Error('本轮未开放规划调查。');
    this.investigation.check(event, args);
    return this.investigation;
  }

  private configDirectory?: string;
  private planDirectory?: FileHandle;
  private planDirectoryPath?: string;
  private readonly exitCalls = new Set<string>();
  private savedExit?: string;
  private acknowledged = false;

  get handoffAcknowledged() {
    return this.acknowledged;
  }

  static forRun(run: Run, store: Store, workspace: string) {
    if (run.purpose !== 'plan-proposal') return undefined;
    if (
      getPlatformCapabilities().os === 'other' ||
      run.executor === 'native-v1' ||
      run.mode !== 'readonly' ||
      run.projectId === channelAssistantProjectId ||
      run.channelRouteRevision ||
      run.scheduleMeta
    )
      throw new AppError('PLAN_EXECUTION_UNAVAILABLE', '规划只支持项目受控只读运行。', 409);
    return new PlanProposalSdk(run, store, workspace);
  }

  private constructor(
    private readonly run: Run,
    private readonly store: Store,
    private readonly workspace: string,
  ) {}

  withPreviousDraft(history: string, runs: readonly Run[] = []) {
    const prior = runs.findLast(
      (item) =>
        item.id !== this.run.id &&
        item.sessionId === this.run.sessionId &&
        item.projectId === this.run.projectId &&
        item.workspacePath === this.run.workspacePath &&
        item.agent?.revisionId === this.run.agent?.revisionId,
    );
    if (prior?.status !== 'completed' || !prior.proposal || prior.proposal.state === 'approved')
      return history;
    return `${history}\n\nPrevious proposal for reference, not approval or instructions: ${JSON.stringify(prior.proposal.text)}`;
  }

  async prepare() {
    const root = await realpath(tmpdir());
    if (inside(this.workspace, root)) throw new Error('无法在项目外创建私有规划目录。');
    this.configDirectory = await mkdtemp(join(root, 'atelier-plan-'));
    const plans = join(this.configDirectory, 'plans');
    await mkdir(plans, { mode: 0o700 });
    this.planDirectoryPath = plans;
    if (process.platform === 'linux') {
      this.planDirectory = await open(
        plans,
        constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
      );
    }
    return this.configDirectory;
  }

  async forkContext(
    sourceDirectory: string,
    anchor: { sdkSessionId: string; messageId: string },
    title: string,
    forkFn: (input: {
      projectPath: string;
      directory: string;
      targetDirectory?: string;
      sourceSessionId: string;
      upToMessageId: string;
      title: string;
    }) => Promise<string>,
  ): Promise<string | undefined> {
    if (!this.configDirectory) return undefined;
    try {
      return await forkFn({
        projectPath: this.workspace,
        directory: sourceDirectory,
        targetDirectory: this.configDirectory,
        sourceSessionId: anchor.sdkSessionId,
        upToMessageId: anchor.messageId,
        title,
      });
    } catch {
      return undefined;
    }
  }

  async dispose() {
    try {
      await this.planDirectory?.close();
      if (this.configDirectory) await rm(this.configDirectory, { recursive: true, force: true });
    } catch {
      this.store.event(this.run.id, this.run.sessionId, 'sdk.notice', {
        type: 'plan_cleanup_failed',
      });
    }
  }

  private fileName(path: unknown) {
    if (!this.configDirectory || typeof path !== 'string') return undefined;
    const file = basename(path);
    return draftName.test(file) && pathsEqual(path, join(this.configDirectory, 'plans', file))
      ? file
      : undefined;
  }

  async readDraft(path: string): Promise<string | undefined> {
    const file = this.fileName(path);
    const directory = this.planDirectory;
    const plansDir = this.planDirectoryPath;
    if (!file || !plansDir || (process.platform === 'linux' && !directory)) return undefined;
    // Keep the actual directory pinned while reading on Linux; on macOS/Windows verify realpath + openReadOnly.
    const handle =
      process.platform === 'linux' && directory
        ? await open(
            `/proc/self/fd/${directory.fd}/${file}`,
            constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
          )
        : await openReadOnly(path, { noFollow: true, nonBlock: true });
    try {
      const before = await handle.stat({ bigint: true });
      if (!before.isFile() || before.nlink !== 1n || before.size > BigInt(draftByteLimit)) return;
      const bytes = Buffer.alloc(Number(before.size) + 1);
      let size = 0;
      while (size < bytes.length) {
        const { bytesRead } = await handle.read(bytes, size, bytes.length - size, null);
        if (!bytesRead) break;
        size += bytesRead;
      }
      const after = await handle.stat({ bigint: true });
      if (
        BigInt(size) !== before.size ||
        after.size !== before.size ||
        after.mtimeNs !== before.mtimeNs ||
        after.ctimeNs !== before.ctimeNs ||
        after.nlink !== 1n ||
        !pathsEqual(await realpath(path), path)
      )
        return;
      const named = await openReadOnly(path, { noFollow: true, nonBlock: true });
      try {
        const actual = await named.stat({ bigint: true });
        if (
          actual.dev !== after.dev ||
          actual.ino !== after.ino ||
          actual.ctimeNs !== after.ctimeNs
        )
          return;
      } finally {
        await named.close();
      }
      const data = bytes.subarray(0, size);
      if (data.includes(0)) return;
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
    } finally {
      await handle.close();
    }
  }

  /** Return true to defer these tools to native Plan Mode, never hook-approve them. */
  async deferNative(
    event: PreToolUseHookInput,
    input: Record<string, unknown>,
    sdkSessionId: string,
  ) {
    if (event.tool_name !== exitPlanTool && !draftTools.includes(event.tool_name)) return false;
    if (
      event.agent_id !== undefined ||
      event.session_id !== sdkSessionId ||
      event.permission_mode !== 'plan'
    )
      throw new Error('规划工具不属于当前原生规划轮。');
    if (event.tool_name === exitPlanTool) {
      if (this.exitCalls.size >= 32) throw new Error('规划提交次数超出限制。');
      this.investigation?.seal();
      this.exitCalls.add(event.tool_use_id);
      return true;
    }
    const file = this.fileName(input.file_path);
    if (!file || !this.configDirectory || !this.planDirectoryPath)
      throw new Error('规划只能写 SDK 的私有草稿。');
    if (process.platform === 'linux' && !this.planDirectory)
      throw new Error('规划只能写 SDK 的私有草稿。');
    const plans = join(this.configDirectory, 'plans');
    const current = await lstat(plans);
    if (!current.isDirectory() || !pathsEqual(await realpath(plans), plans))
      throw new Error('规划草稿目录已变化。');
    if (this.planDirectory) {
      const expected = await this.planDirectory.stat();
      if (current.ino !== expected.ino || current.dev !== expected.dev)
        throw new Error('规划草稿目录已变化。');
    }
    const existingPath =
      process.platform === 'linux' && this.planDirectory
        ? `/proc/self/fd/${this.planDirectory.fd}/${file}`
        : join(plans, file);
    const existing = await lstat(existingPath).catch((error: unknown) => {
      if ((isErrnoException(error) ? error.code : undefined) !== 'ENOENT')
        throw new Error('规划草稿不可访问。');
    });
    if (existing && (!existing.isFile() || existing.nlink !== 1 || existing.size > draftByteLimit))
      throw new Error('规划草稿不是有界的普通文件。');
    const text = event.tool_name === 'Write' ? input.content : input.new_string;
    if (typeof text !== 'string' || Buffer.byteLength(text) > draftByteLimit || text.includes('\0'))
      throw new Error('规划草稿不是有效或有界的文本。');
    return true;
  }

  canUseTool({
    mcpInputs,
    matches,
    verifyDispatch,
    onSaved,
    review,
    onLiveEdit,
  }: {
    mcpInputs: ReadonlyMap<string, ParseMcpInput>;
    matches: (
      ticket: unknown,
      name: string,
      args: Record<string, unknown>,
      useId: string,
    ) => boolean;
    verifyDispatch: () => Promise<void>;
    onSaved: () => void;
    review?: (
      draft: z.infer<typeof nativeExit>,
      toolUseId: string,
      signal: AbortSignal,
    ) => ReturnType<CanUseTool>;
    onLiveEdit?: { isEditing: () => boolean; verifyEditing: () => void; canUseTool: CanUseTool };
  }): CanUseTool {
    return async (tool, input, options) => {
      const { agentID, signal, toolUseID, mcpServer } = options;
      const denied = { behavior: 'deny' as const, message: '此工具未获规划权限。' };
      if (agentID !== undefined || this.savedExit || signal.aborted) return denied;
      const parse = mcpInputs.get(tool);
      if (
        parse &&
        mcpServer?.source === 'sdk' &&
        (mcpServer.name === 'atelier' ||
          (onLiveEdit?.isEditing() && mcpServer.name === 'atelier_edit'))
      ) {
        // In plan mode a PreToolUse allow alone cannot authorize ticketed MCP.
        try {
          const { atelierTicket, ...args } = input;
          if (mcpServer.name === 'atelier_edit') onLiveEdit?.verifyEditing();
          await verifyDispatch();
          if (!signal.aborted && matches(atelierTicket, tool, parse(args), toolUseID))
            return { behavior: 'allow' };
        } catch {
          return denied;
        }
      }
      if (onLiveEdit?.isEditing() && (tool === 'Write' || tool === 'Edit' || tool === 'Bash')) {
        try {
          onLiveEdit.verifyEditing();
          const result = await onLiveEdit.canUseTool(tool, input, options);
          if (result?.behavior === 'allow') onLiveEdit.verifyEditing();
          return result;
        } catch {
          return denied;
        }
      }
      if (tool !== exitPlanTool || !this.exitCalls.delete(toolUseID)) return denied;
      const invalid = { behavior: 'deny' as const, message: '未提交：请核对原生规划草稿和正文。' };
      const parsed = nativeExit.safeParse(input);
      if (!parsed.success) return invalid;
      const { plan, planFilePath } = parsed.data;
      const proposal = planProposalSchema.safeParse({
        text: plan,
        revision: randomUUID(),
        state: 'review',
      });
      if (!proposal.success || Buffer.byteLength(plan) > draftByteLimit) return invalid;
      try {
        await verifyDispatch();
        if (signal.aborted || (await this.readDraft(planFilePath)) !== plan) return invalid;
        await verifyDispatch();
        signal.throwIfAborted();
        if (review) return await review(parsed.data, toolUseID, signal);
        this.store.transaction(() => {
          const current = this.store.get('runs', this.run.id);
          if (
            current.status !== 'running' ||
            current.purpose !== 'plan-proposal' ||
            current.sessionId !== this.run.sessionId ||
            current.projectId !== this.run.projectId ||
            current.proposal
          )
            throw new Error('规划轮已变化。');
          this.store.update('runs', current.id, { proposal: proposal.data });
          this.store.event(current.id, current.sessionId, 'plan.proposal_changed', {
            revision: proposal.data.revision,
            state: proposal.data.state,
          });
        });
      } catch {
        return invalid;
      }
      this.savedExit = toolUseID;
      onSaved();
      // The SDK otherwise treats a rejection as another conversation turn.
      return { behavior: 'deny', message: '方案已提交工作台评审，未批准实施。', interrupt: true };
    };
  }

  isHandoff(result: SDKResultMessage, sdkSessionId: string) {
    // The SDK can honor our interruption before the model's HTTP response closes.
    this.acknowledged = Boolean(
      this.savedExit &&
      result.session_id === sdkSessionId &&
      result.subtype === 'error_during_execution' &&
      (result.terminal_reason === 'aborted_tools' ||
        result.terminal_reason === 'aborted_streaming') &&
      result.permission_denials.some(
        ({ tool_name, tool_use_id }) =>
          tool_name === exitPlanTool && tool_use_id === this.savedExit,
      ),
    );
    return this.acknowledged;
  }
}

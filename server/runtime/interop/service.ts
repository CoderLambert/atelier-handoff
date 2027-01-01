/**
 * @file 组装自动发现及显式配置的原生引擎及只读能力探测。
 * @implementation 为各驱动绑定独立配置、超时与取消信号，按权限投影模型、技能、额度与分支。
 * @updated 2027-01-01T21:45:00+08:00
 */
import { trustedProject } from './trusted-project.js';
import { textRegistry, type TextEngine } from './registry.js';
import type { LocalAction } from '#shared/sessions/interop/local.js';
import { identifier } from '#shared/sessions/interop/binding.js';
import { mkdir } from 'node:fs/promises';
import { AppError } from '#shared/errors.js';
import { localControls, systemCli } from './local.js';
import { join, isAbsolute } from 'node:path';
import { fingerprint } from '#server/infra/attachments/files.js';
import { peerReader } from '#server/infra/agent/interop-channel/peer.js';
import {
  codexCommand,
  createAcpFactory,
  acpProfileId,
  inspectAcp,
  createDispatchHost,
  createCodexFactory,
  probeCodexModels,
  lspTools,
  terminalTools,
  type CodexProfile,
  type EngineFactories,
} from '#server/modules/runs/index.js';
import type { InteropEngine } from '#shared/sessions/interop/http.js';

function configured(
  enabled: boolean,
  discover: boolean,
): (CodexProfile & { trust?: ReturnType<typeof trustedProject> }) | undefined {
  const { HOME, ATELIER_CODEX_BIN, ATELIER_CODEX_HOME } = process.env;
  if (!enabled || !HOME || !isAbsolute(HOME)) return;
  const personal = discover && ATELIER_CODEX_BIN === undefined && ATELIER_CODEX_HOME === undefined;
  const locate = personal ? systemCli(HOME, 'codex') : undefined;
  const executable = locate?.() ?? ATELIER_CODEX_BIN;
  const home = personal ? process.env.CODEX_HOME || join(HOME, '.codex') : ATELIER_CODEX_HOME;
  if (!home || !executable || ![home, executable].every(isAbsolute)) return;
  const root = process.env.ATELIER_CODEX_TRUSTED_PROJECT;
  let trust: ReturnType<typeof trustedProject> | undefined;
  if (root !== undefined) {
    if (personal || !ATELIER_CODEX_HOME || !ATELIER_CODEX_BIN) return;
    try {
      trust = trustedProject(root, home, HOME, process.env.CODEX_HOME);
    } catch {
      return;
    }
  }
  return {
    trust,
    trustedRoot: trust?.root,
    validateTrust: trust?.valid,
    get executable() {
      return locate?.() ?? executable;
    },
    personal,
    pluginReads: process.env.ATELIER_CODEX_PLUGINS === '1',
    get profileId() {
      return fingerprint(
        JSON.stringify([this.executable, home, HOME, ...(trust ? [trust.key] : [])]),
      );
    },
    env: { HOME, CODEX_HOME: home, PATH: '/usr/bin:/bin' },
  };
}
export function unavailable(engine: InteropEngine['engine'], reason: string): InteropEngine {
  return {
    engine,
    available: false,
    reason,
    models: [],
    tools: [],
    approvalModes: [],
    nativePolicy: 'unavailable',
    capabilities: { resume: false, steer: false, approvals: false, mcp: [] },
  };
}

export function createInteropRuntime(enabled: boolean, data?: string) {
  const discover = !!data && enabled && process.platform === 'linux' && process.arch === 'x64';
  const profile = configured(enabled, discover);
  const automatic =
    discover &&
    process.env.ATELIER_ACP_BIN === undefined &&
    process.env.ATELIER_ACP_HOME === undefined;
  const locate = automatic ? systemCli(process.env.HOME ?? '/', 'copilot') : undefined;
  const executable = locate?.() ?? process.env.ATELIER_ACP_BIN;
  const home = automatic && data ? join(data, 'copilot-home') : process.env.ATELIER_ACP_HOME;
  const acp =
    enabled && executable && home && isAbsolute(executable) && isAbsolute(home)
      ? {
          get executable() {
            return locate?.() ?? executable;
          },
          home,
          get profileId() {
            return fingerprint(JSON.stringify([acpProfileId, this.executable, home]));
          },
        }
      : undefined;
  const registry = textRegistry(discover ? data : undefined, check);
  const controls = localControls(
    data,
    {
      ...registry.profiles,
      ...(profile && {
        codex: {
          home: profile.env.CODEX_HOME,
          get executable() {
            return profile.executable;
          },
          automatic: !!profile.personal,
        },
      }),
      ...(acp && {
        acp: {
          home: acp.home,
          get executable() {
            return acp.executable;
          },
          automatic,
        },
      }),
    },
    (key, signal) =>
      key === 'codex'
        ? inspect(profile?.trustedRoot ?? data ?? '/', signal, false, true)
        : key === 'acp'
          ? inspectCopilot(signal, true)
          : inspectText(key, signal, true),
  );
  async function check(key: LocalAction['engine']) {
    await controls.ready;
    if (!controls.enabled(key) || !controls.present(key))
      throw new AppError('ENGINE_UNAVAILABLE', '该引擎已停用。', 409);
  }
  const factories: EngineFactories = {
    ...registry.factories,
    ...(profile && {
      codex: async (context) => {
        await check('codex');
        if (
          profile.trust &&
          (context.binding.scope.kind !== 'workspace' ||
            context.binding.scope.worktreeId ||
            !profile.trust.valid(context.workingDirectory))
        )
          throw new Error('unsupported_profile');
        return createCodexFactory(profile)(context);
      },
    }),
    ...(acp && {
      acp: async (context) => {
        await check('acp');
        return createAcpFactory({ ...acp, createDispatchHost })(context);
      },
    }),
  };
  const shutdown = new AbortController();
  const pending = new Set<Promise<unknown>>();
  async function inspect(
    cwd: string,
    signal: AbortSignal,
    terminal: boolean,
    root: boolean,
  ): Promise<InteropEngine> {
    await controls.ready;
    if (!profile || !controls.enabled('codex')) return unavailable('codex', 'disabled');
    if (profile.trust && (!root || !profile.trust.valid(cwd)))
      return unavailable('codex', 'unsupported_profile');
    if (!controls.present('codex')) return unavailable('codex', 'missing_cli');
    if (pending.size >= 4) return unavailable('codex', 'busy');
    try {
      peerReader().close();
      const task = probeCodexModels({
        ...profile,
        cwd,
        signal: AbortSignal.any([signal, shutdown.signal, AbortSignal.timeout(15000)]),
      });
      pending.add(task);
      const codexModels = await task.finally(() => pending.delete(task));
      if (profile.trust && !profile.trust.valid(cwd)) throw new Error('unsupported_profile');
      return {
        engine: 'codex',
        available: true,
        codexTrusted: !!profile.trust,
        codexModels,
        models: codexModels.map((item) => item.model),
        approvalModes: ['readonly', 'approval'],
        nativePolicy: 'codex',
        capabilities: { resume: true, steer: true, approvals: true, mcp: ['stdio'] },
        pluginReads: root && profile.pluginReads === true,
        tools: [...(root ? lspTools : []), ...(terminal ? terminalTools : [])],
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : '';
      return unavailable(
        'codex',
        [
          'missing_cli',
          'login_required',
          'unsupported_version',
          'mcp_conflict',
          'unsupported_profile',
          'interop_peer_unavailable',
          'no_models',
        ].includes(detail)
          ? detail
          : 'engine_unavailable',
      );
    }
  }
  async function inspectText(
    engine: TextEngine,
    signal: AbortSignal,
    root: boolean,
  ): Promise<InteropEngine> {
    await controls.ready;
    if (!controls.enabled(engine)) return unavailable(engine, 'disabled');
    if (!root) return unavailable(engine, 'unsupported_scope');
    if (!controls.present(engine)) return unavailable(engine, 'missing_cli');
    if (pending.size >= 4) return unavailable(engine, 'busy');
    const task = registry.probe(
      engine,
      AbortSignal.any([signal, shutdown.signal, AbortSignal.timeout(15000)]),
    );
    pending.add(task);
    try {
      const result = await task;
      if (!controls.enabled(engine)) return unavailable(engine, 'disabled');
      if (!result.available) return unavailable(engine, result.reason ?? 'engine_unavailable');
      const models = [
        ...new Set(result.models.filter((model) => identifier.safeParse(model).success)),
      ];
      if (!models.length) return unavailable(engine, 'no_models');
      return {
        engine,
        models,
        available: true,
        approvalModes: ['readonly'],
        nativePolicy: 'read_only',
        tools: [],
        capabilities: { resume: true, steer: false, approvals: false, mcp: [] },
      };
    } catch {
      return unavailable(engine, 'engine_unavailable');
    } finally {
      pending.delete(task);
    }
  }
  async function inspectCopilot(signal: AbortSignal, root: boolean): Promise<InteropEngine> {
    await controls.ready;
    if (!acp || !controls.enabled('acp')) return unavailable('acp', 'disabled');
    if (!root) return unavailable('acp', 'unsupported_scope');
    if (pending.size >= 4) return unavailable('acp', 'busy');
    if (automatic) {
      if (!controls.present('acp')) return unavailable('acp', 'missing_cli');
      try {
        await mkdir(acp.home, { recursive: true, mode: 0o700 });
      } catch {
        return unavailable('acp', 'unsafe_profile');
      }
    }
    const task = inspectAcp(
      acp,
      AbortSignal.any([signal, shutdown.signal, AbortSignal.timeout(15000)]),
    );
    pending.add(task);
    const { engine, available, reason, models, approvalModes, nativePolicy, tools, capabilities } =
      await task.finally(() => pending.delete(task));
    return {
      engine,
      available,
      reason,
      models,
      approvalModes,
      nativePolicy,
      tools,
      capabilities,
    };
  }
  return {
    trustedRoot: profile?.trustedRoot,
    factories,
    local: controls.local,
    get inspectionRevision() {
      return controls.revision;
    },
    async command(
      cwd: string,
      threadId: string | null,
      action: 'fork' | 'side-fork' | 'usage' | 'skills' | 'extensions',
      signal: AbortSignal,
    ) {
      await check('codex');
      if (!profile || pending.size >= 6 || shutdown.signal.aborted)
        throw new AppError('ENGINE_BUSY', '引擎正在忙，请稍后重试。', 409);
      if (profile.trust && !profile.trust.valid(cwd))
        throw new AppError('ENGINE_UNAVAILABLE', '原生扩展仅限已信任项目。', 409);
      const task = codexCommand(
        profile,
        cwd,
        threadId,
        action,
        AbortSignal.any([signal, shutdown.signal, AbortSignal.timeout(20000)]),
      );
      pending.add(task);
      try {
        const result = await task;
        await check('codex');
        if (profile.trust && !profile.trust.valid(cwd)) throw new Error('unsupported_profile');
        signal.throwIfAborted();
        return result;
      } catch (error) {
        if (error instanceof AppError && error.code === 'CODEX_SIDE_NO_HISTORY') throw error;
        throw new AppError(
          'CODEX_COMMAND_FAILED',
          '无法执行 Codex 操作，请核对登录状态和会话。',
          409,
        );
      } finally {
        pending.delete(task);
      }
    },
    inspectText,
    profileFor(engine: LocalAction['engine']) {
      if (engine === 'codex') return profile?.profileId;
      if (engine === 'acp') return acp?.profileId;
      return registry.profiles[engine]?.profileId;
    },
    get profileId() {
      return profile?.profileId;
    },
    get acpProfileId() {
      return acp?.profileId;
    },
    inspectAcp: inspectCopilot,
    inspect,
    async close() {
      shutdown.abort();
      await controls.close();
      await Promise.allSettled(pending);
    },
  };
}
export type InteropRuntime = ReturnType<typeof createInteropRuntime>;

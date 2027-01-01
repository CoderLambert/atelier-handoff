/**
 * @file 验证受信任 Codex CLI 的可选实验协议握手、登录状态、有效配置和模型。
 * @implementation 查询与执行复用握手，启动线程前校验当前工作目录的 MCP 来源，只保留可见模型 ID，支持本机隔离和 Codex 命令。仅投影模型实际支持的推理强度。仅信任指定项目的外部 MCP，保留宿主名称。
 * @updated 2027-01-01T20:25:00+08:00
 */
import { codexEffortSchema, type CodexEffort } from '#shared/sessions/interop/codex.js';
import { z } from 'zod';
import { startCodexTransport } from '#server/infra/agent/codex/transport.js';
import { cursor, nativeId, type Transport } from './types.js';
import { rejectRequest } from './approvals.js';

export async function handshake(transport: Transport, experimental = false) {
  const init = await transport.request(
    'initialize',
    {
      clientInfo: { name: 'atelier', version: '0.2.0' },
      ...(experimental && { capabilities: { experimentalApi: true } }),
    },
    z.object({ userAgent: z.string() }),
  );
  if (!/^atelier\/0\.180\.0(?:\s|$)/u.test(init.userAgent)) throw new Error('unsupported_version');
  transport.send({ method: 'initialized' });
  const account = await transport.request(
    'account/read',
    { refreshToken: false },
    z.object({ account: z.object({}).nullable(), requiresOpenaiAuth: z.boolean() }),
  );
  if (account.requiresOpenaiAuth && !account.account) throw new Error('login_required');
}

const configSchema = z.object({
  config: z.object({
    openai_base_url: z.unknown().optional(),
    mcp_servers: z.record(z.string(), z.unknown()).nullish(),
  }),
  origins: z.record(z.string(), z.unknown()),
});
const modelsSchema = z.object({
  data: z
    .array(
      z.object({
        model: nativeId,
        hidden: z.boolean(),
        defaultReasoningEffort: z.string().nullish(),
        supportedReasoningEfforts: z
          .array(z.object({ reasoningEffort: z.string() }))
          .max(64)
          .nullish(),
      }),
    )
    .max(100),
  nextCursor: cursor,
});
export async function inspectProfile(
  transport: Transport,
  cwd: string,
  personal = false,
  trustedRoot?: string,
) {
  const { config, origins } = await transport.request(
    'config/read',
    { cwd, includeLayers: false },
    configSchema,
  );
  if (
    Object.hasOwn(config.mcp_servers ?? {}, 'atelier') ||
    Object.keys(origins).some((k) => /^mcp_servers\.atelier(?:\.|$)/u.test(k))
  )
    throw new Error('mcp_conflict');
  if (personal && config.openai_base_url != null && config.openai_base_url !== '')
    throw new Error('unsupported_profile');
  const disabled = z.object({ enabled: z.literal(false) });
  if (
    trustedRoot !== cwd &&
    Object.values(config.mcp_servers ?? {}).some((server) => !disabled.safeParse(server).success)
  )
    throw new Error('unsupported_profile');
  const models = new Map<
    string,
    { model: string; efforts: CodexEffort[]; defaultEffort?: CodexEffort }
  >();
  let next: string | null = null;
  const cursors = new Set<string>();
  do {
    const result: z.infer<typeof modelsSchema> = await transport.request(
      'model/list',
      { cursor: next, limit: 100 },
      modelsSchema,
    );
    for (const item of result.data) {
      if (item.hidden || models.has(item.model)) continue;
      const efforts = new Set<CodexEffort>();
      for (const level of item.supportedReasoningEfforts ?? []) {
        const effort = codexEffortSchema.safeParse(level.reasoningEffort);
        if (effort.success) efforts.add(effort.data);
      }
      const fallback = codexEffortSchema.safeParse(item.defaultReasoningEffort);
      models.set(item.model, {
        model: item.model,
        efforts: [...efforts],
        ...(fallback.success && efforts.has(fallback.data) && { defaultEffort: fallback.data }),
      });
    }
    next = result.nextCursor;
    if (next && (cursors.has(next) || cursors.size >= 10)) throw new Error('pagination_limit');
    if (next) cursors.add(next);
  } while (next);
  if (!models.size) throw new Error('no_models');
  return [...models.values()];
}

export async function probeCodexModels(options: {
  personal?: boolean;
  trustedRoot?: string;
  validateTrust?: (cwd: string) => boolean;
  executable: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
  signal: AbortSignal;
}) {
  options.signal.throwIfAborted();
  const transport = startCodexTransport({
    ...options,
    timeoutMs: 6000,
    controlled: true,
    disconnected: () => {},
    receive(message) {
      rejectRequest(transport, message);
    },
  });
  try {
    await handshake(transport);
    return await inspectProfile(transport, options.cwd, options.personal, options.trustedRoot);
  } finally {
    await transport.close();
  }
}

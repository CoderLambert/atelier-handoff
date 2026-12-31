/**
 * @file 定义单个受支持 Copilot 版本的启动、协商与模型准入条件。
 * @implementation 专用 HOME 内按宿主会话创建隔离工作目录。仅接受明确关闭自动批准并报告可用模型的 ACP v1 对端。
 * @updated 2027-01-01T03:05:05+08:00
 */
import { createHash } from 'node:crypto';
import { access, constants, lstat, mkdir, realpath, readdir } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { PROTOCOL_VERSION, RequestError, type ClientContext } from '@agentclientprotocol/sdk';
import { z } from 'zod';
import { identifier } from '#shared/sessions/interop/binding.js';
import { hasErrorCode } from '#shared/utils/async.js';
import type { EngineContext } from '../router/types.js';

export const version = '1.0.129';
export const acpProfileId = 'copilot-' + version;
export const diagnostic = 'lsp_diagnostics';
export class AcpError extends Error {}
export function reason(error: unknown) {
  if (error instanceof AcpError) return error.message;
  if (error instanceof RequestError && error.code === -32000) return 'login_required';
  return 'acp_unavailable';
}
const path = z.string().refine(isAbsolute);
export const profile = z.object({
  home: path,
  executable: path,
  timeoutMs: z.int().min(100).max(60000).default(12000),
  proxyEntry: path.optional(),
  localProvider: z.strictObject({ port: z.int().min(1).max(65535), model: identifier }).optional(),
});
export type AcpOptions = z.input<typeof profile>;

export async function launch(options: AcpOptions, context?: EngineContext) {
  const { executable, home, localProvider } = options;
  try {
    await access(executable, constants.X_OK);
  } catch {
    throw new AcpError('missing_cli');
  }
  if ((await realpath(home)) !== home || home === '/' || home === process.env.HOME)
    throw new AcpError('unsafe_profile');
  const owner = await lstat(home);
  if (!owner.isDirectory() || owner.uid !== process.getuid?.() || (owner.mode & 0o022) !== 0)
    throw new AcpError('unsafe_profile');
  const profileRoot = join(home, '.copilot');
  const root = await lstat(profileRoot).catch((error: unknown) => {
    if (hasErrorCode(error, 'ENOENT')) return;
    throw error;
  });
  if (root && !root.isDirectory()) throw new AcpError('unsafe_profile');
  // A saved MCP definition or plugin must not compete with the per-run server.
  for (const relative of ['mcp-config.json', 'plugins', 'hooks', 'installed-plugins']) {
    const exists = await lstat(join(profileRoot, relative)).catch((error: unknown) => {
      if (hasErrorCode(error, 'ENOENT')) return;
      throw error;
    });
    if (
      exists &&
      (relative !== 'installed-plugins' ||
        !exists.isDirectory() ||
        (await readdir(join(profileRoot, relative))).length)
    )
      throw new AcpError('unsafe_profile');
  }
  const slot = context
    ? createHash('sha256')
        .update(
          JSON.stringify([
            context.binding.sessionId,
            context.run.projectId,
            context.workingDirectory,
          ]),
        )
        .digest('hex')
    : 'probe';
  const cwd = join(home, 'atelier-acp-' + slot);
  await mkdir(cwd, { recursive: true, mode: 0o700 });
  if ((await realpath(cwd)) !== cwd) throw new AcpError('unsafe_profile');
  return {
    executable,
    cwd,
    args: [
      '--acp',
      '--stdio',
      '--no-auto-update',
      '--no-custom-instructions',
      '--no-ask-user',
      '--disable-builtin-mcps',
      '--disable-client-telemetry',
      '--sync-session=off',
      '--deny-tool=shell',
      '--deny-tool=read',
      '--deny-tool=write',
      '--deny-tool=url',
      '--deny-tool=memory',
      '--available-tools=atelier-' + diagnostic,
    ],
    env: {
      HOME: home,
      PATH: '/usr/bin:/bin',
      COPILOT_HOME: join(home, '.copilot'),
      ...(localProvider
        ? {
            COPILOT_PROVIDER_BASE_URL: 'http://127.0.0.1:' + localProvider.port + '/v1',
            COPILOT_PROVIDER_TYPE: 'openai',
            COPILOT_MODEL: localProvider.model,
          }
        : {}),
    },
  };
}

const handshake = z.object({
  protocolVersion: z.literal(PROTOCOL_VERSION),
  agentInfo: z.object({ name: z.literal('Copilot'), version: z.literal(version) }),
  agentCapabilities: z
    .object({
      loadSession: z.boolean().optional(),
      sessionCapabilities: z
        .object({ list: z.object({}).optional(), close: z.object({}).optional() })
        .optional(),
    })
    .optional(),
  _meta: z.object({
    'github.com/copilot': z.object({ approveReadOnlyShellCommands: z.literal(false) }),
  }),
});
export async function initialize(agent: ClientContext) {
  const result = handshake.safeParse(
    await agent.request('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities: {},
      clientInfo: { name: 'atelier', version: '0.2.0' },
    }),
  );
  if (!result.success) throw new AcpError('unsupported_version');
  const caps = result.data.agentCapabilities;
  return {
    resume: Boolean(caps?.loadSession && caps.sessionCapabilities?.list),
    canClose: Boolean(caps?.sessionCapabilities?.close),
  };
}

const page = z.object({
  sessions: z.array(z.object({ sessionId: identifier, cwd: z.string() })).max(500),
  nextCursor: z.string().min(1).max(4096).nullish(),
});
export async function verifySession(agent: ClientContext, cwd: string, sessionId: string) {
  let cursor: string | undefined;
  const seen = new Set<string>();
  do {
    const result = page.parse(await agent.request('session/list', { cwd, cursor }));
    const found = result.sessions.find((s) => s.sessionId === sessionId);
    if (found?.cwd === cwd) return;
    cursor = result.nextCursor ?? undefined;
    if (found || !cursor || seen.has(cursor) || seen.size >= 20) break;
    seen.add(cursor);
  } while (cursor);
  throw new AcpError('session_mismatch');
}

const entry = z.object({
  id: z.string(),
  currentValue: z.unknown(),
  options: z.unknown().optional(),
});
const modelOption = z.object({
  value: identifier,
  _meta: z.object({ copilotEnablement: z.string().optional() }).nullish(),
});
const models = z.array(modelOption).max(512);
export function readConfig(value: unknown) {
  const options = z.object({ configOptions: z.array(entry).max(128) }).parse(value).configOptions;
  if (
    new Set(options.map((o) => o.id)).size !== options.length ||
    options.find((o) => o.id === 'allow_all')?.currentValue !== 'off' ||
    options.find((o) => o.id === 'mode')?.currentValue !==
      'https://agentclientprotocol.com/protocol/session-modes#agent'
  )
    throw new AcpError('unsafe_policy');
  const selected = options.find((o) => o.id === 'model');
  const available = models
    .parse(selected?.options)
    .filter(
      (item) =>
        item.value !== 'auto' &&
        (!item._meta?.copilotEnablement || item._meta.copilotEnablement === 'enabled'),
    )
    .map((o) => o.value);
  if (!available.length) throw new AcpError('no_models');
  return { models: available, current: selected?.currentValue };
}
export async function selectModel(
  agent: ClientContext,
  sessionId: string,
  response: unknown,
  model: string,
) {
  const config = readConfig(response);
  if (!config.models.includes(model)) throw new AcpError('model_unavailable');
  if (config.current === model) return;
  const updated = await agent.request('session/set_config_option', {
    sessionId,
    configId: 'model',
    value: model,
  });
  const selected = readConfig(updated);
  if (selected.current !== model || !selected.models.includes(model))
    throw new AcpError('model_unavailable');
}

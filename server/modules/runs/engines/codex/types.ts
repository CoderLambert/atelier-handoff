/**
 * @file 定义 Codex 运行边界与原生回执投影。
 * @implementation 复用 IA02 绑定和输入，单轮受控通道由宿主闭包建立，身份与进程句柄不进入协议，支持本机隔离和 Codex 命令。校验原生访问和推理参数。保留可信项目路径供启动前校验。
 * @updated 2027-01-01T20:25:00+08:00
 */
import { codexPreferencesSchema } from '#shared/sessions/interop/codex.js';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import {
  engineBindingSchema,
  engineInputSchema,
  engineTurnSchema,
  engineApprovalReplySchema,
} from '#shared/sessions/interop/index.js';
import type { createCodexAuthority } from './authority.js';
import type { startCodexTransport } from '#server/infra/agent/codex/transport.js';

export type Transport = ReturnType<typeof startCodexTransport>;
export type Input = z.infer<typeof engineInputSchema>;
export type Approval = z.infer<typeof engineApprovalReplySchema>;
export const nativeId = engineTurnSchema.shape.turnId;
export const thread = z.object({
  id: nativeId,
  cwd: z.string(),
  status: z.object({ type: z.enum(['idle', 'notLoaded']) }),
});
export const cursor = z.string().min(1).max(4096).nullable();
export const turn = z.object({
  id: nativeId,
  error: z.unknown().optional(),
  status: z.enum(['inProgress', 'completed', 'failed', 'interrupted']),
});
const absolutePath = z.string().refine(isAbsolute);
const mcp = z.strictObject({
  command: absolutePath,
  args: z.array(z.string().max(4096)).max(64),
  env: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/), z.string().max(4096)),
});
export const startup = z.object({
  ...codexPreferencesSchema.shape,
  binding: engineBindingSchema.extend({ engine: z.literal('codex') }),
  cwd: absolutePath,
  personal: z.boolean().optional(),
  trustedRoot: absolutePath.optional(),
  executable: absolutePath.optional(),
  /** Public launch coordinates only. Never supply bearer tokens, tickets, or credentials. */
  mcp: mcp.optional(),
  /** The caller chooses an authorized CLI profile. Never inherit the host process environment. */
  env: z.strictObject({ HOME: absolutePath, CODEX_HOME: absolutePath, PATH: z.string().min(1) }),
  timeoutMs: z.int().positive().max(120000).default(15000),
});
export type CodexOptions = z.input<typeof startup> & {
  validateTrust?: (cwd: string) => boolean;
  signal?: AbortSignal;
  host?: {
    authority: ReturnType<typeof createCodexAuthority>;
    model: string;
    connect(transport: Transport): Promise<z.infer<typeof mcp>>;
  };
};

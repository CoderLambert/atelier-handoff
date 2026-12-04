/**
 * @file 描述 Linux 桌面更新的本机控制消息。
 * @implementation 只传固定操作、宿主身份和就绪状态，不传命令、凭据或可执行路径。
 * @updated 2026-11-29T18:00:00+08:00
 */
import { z } from 'zod';

export const localUpdateRequest = z.enum(['status', 'restart']);
export const localUpdateReply = z.strictObject({
  state: z.enum(['ready', 'starting', 'browser-busy', 'runtime-busy', 'accepted']),
  pid: z.int().min(1),
  executable: z.string().startsWith('/'),
  data: z.string().startsWith('/'),
});
export type LocalUpdateReply = z.infer<typeof localUpdateReply>;
export const localUpdateSocketName = '.atelier-update.sock';

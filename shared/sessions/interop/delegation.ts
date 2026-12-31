/**
 * @file 定义同项目跨引擎消息信封。
 * @implementation 发送方只传摘要、文件相对路径与成果引用，目标实际归属、授权和去重留给运行时。
 * @updated 2027-01-01T02:56:00+08:00
 */
import { z } from 'zod';
import { engineBindingSchema, identifier } from './binding.js';

const endpoint = engineBindingSchema.pick({ sessionId: true, engine: true });
export const delegationEnvelopeSchema = z
  .strictObject({
    projectId: identifier,
    taskId: identifier,
    messageId: identifier,
    replyTo: identifier.optional(),
    from: endpoint,
    to: endpoint,
    summary: z.string().trim().min(1),
    requestedTools: z.array(identifier),
    artifactIds: z.array(identifier),
    filePaths: z.array(z.string().trim().min(1).max(512)).max(12).optional(),
    deadline: z.iso.datetime({ offset: true }),
  })
  .refine(({ from, to }) => from.sessionId !== to.sessionId, {
    path: ['to', 'sessionId'],
    message: 'Cannot delegate to the same session.',
  });

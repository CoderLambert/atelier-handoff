/**
 * @file 提供桌面侧聊的 HTTP 生命周期接口。
 * @implementation 将经过校验的父子标识和操作输入转交侧聊领域服务。
 * @updated 2026-11-30T00:03:00+08:00
 */
import { z } from 'zod';
import { developmentCreate } from '../../../shared/git-workbench.js';
import { createSideChatSchema, updateSideChatSchema } from '../../../shared/side-chat.js';
import type { SideChats } from '../../modules/sessions/side-chats.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export function createSideChatRoutes(chats: SideChats): RouteHandler {
  return async ({ req, res, parts, method }) => {
    if (parts[0] !== 'api' || parts[1] !== 'sessions' || parts[3] !== 'side-chats') return false;
    const parentId = z.uuid().parse(parts[2]);
    if (parts.length === 4 && method === 'GET') return json(res, { threads: chats.list(parentId) });
    if (parts.length === 4 && method === 'POST') {
      const input = createSideChatSchema.parse(await body(req));
      return json(res, { thread: chats.create(parentId, input) }, 201);
    }
    if (parts.length < 5) return false;
    const childId = z.uuid().parse(parts[4]);
    if (parts.length === 5 && method === 'PATCH') {
      const { mode } = updateSideChatSchema.parse(await body(req));
      return json(res, { thread: chats.update(parentId, childId, mode) });
    }
    if (parts.length === 5 && method === 'DELETE') {
      await chats.remove(parentId, childId);
      return json(res, { ok: true });
    }
    if (parts.length === 6 && parts[5] === 'promote' && method === 'POST')
      return json(res, { session: chats.promote(parentId, childId) });
    if (parts.length === 6 && parts[5] === 'worktree' && method === 'POST') {
      const input = developmentCreate.parse(await body(req));
      return json(res, await chats.createWorktree(parentId, childId, input), 201);
    }
    return false;
  };
}

import { z } from 'zod';
import { sessionDeletionConfirmSchema } from '../../../shared/session-deletion.js';
import type { SessionDeletion } from '../../modules/sessions/deletion.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export function createSessionDeletionRoutes(
  deletion: SessionDeletion,
  sideChats: boolean,
): RouteHandler {
  return async ({ req, res, method, parts }) => {
    if (parts[0] !== 'api') return false;
    if (parts[1] === 'session-deletions' && parts.length === 3 && method === 'GET')
      return json(res, deletion.status(z.uuid().parse(parts[2])));
    if (parts[1] !== 'sessions') return false;
    const side = sideChats && parts[3] === 'side-chats' && parts.length >= 5;
    const length = side ? 5 : 3;
    const preview =
      method === 'GET' && parts.length === length + 1 && parts[length] === 'deletion-preview';
    const confirm = method === 'DELETE' && parts.length === length;
    if (!preview && !confirm) return false;
    const id = z.uuid().parse(side ? parts[4] : parts[2]);
    const parentId = side ? z.uuid().parse(parts[2]) : null;
    if (preview) {
      res.setHeader('Cache-Control', 'no-store');
      return json(res, deletion.preview(id, parentId));
    }
    const input = sessionDeletionConfirmSchema.parse(await body(req));
    const result = deletion.confirm(id, parentId, input.version);
    return json(res, result, result.state === 'completed' ? 200 : 202);
  };
}

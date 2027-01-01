/**
 * @file Serves the read-only Orca catalog and GitHub source inspections.
 * @implementation Limits concurrent inspections, binds each operation to client lifetime and accepts only a source URL for analysis.
 * @updated 2027-01-01T02:46:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import { createMarket, inspectOrcaUrl } from '#server/modules/plugins/index.js';
import { body } from '../body.js';
import { withClientDisconnect } from '../disconnect.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

const analyzeInput = z.strictObject({ url: z.string().trim().min(1).max(2048) });
export function createOrcaMarketRoutes(dataDir?: string): RouteHandler {
  const catalog = createMarket(undefined, dataDir);
  let inspecting = 0;
  return async ({ req, res, url, parts, method }) => {
    if (parts.length !== 4 || parts[0] !== 'api' || parts[1] !== 'plugins' || parts[2] !== 'orca')
      return false;
    if (parts[3] === 'catalog' && method === 'GET')
      return withClientDisconnect(res, async (signal) =>
        json(res, await catalog(url.searchParams.get('refresh') === '1', signal)),
      );
    if (parts[3] === 'analyze' && method === 'POST')
      return withClientDisconnect(res, async (signal) => {
        const input = analyzeInput.parse(await body(req));
        if (inspecting >= 4)
          throw new AppError('ORCA_BUSY', 'Orca analysis is busy; retry shortly', 429, true);
        inspecting++;
        try {
          return json(res, await inspectOrcaUrl(input.url, signal));
        } finally {
          inspecting--;
        }
      });
    return false;
  };
}

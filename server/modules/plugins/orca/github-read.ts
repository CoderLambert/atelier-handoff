/**
 * @file Bounded reads of public Orca catalog and GitHub source objects.
 * @implementation Restricts destinations to the API and raw GitHub hosts, uses DNS-pinned transport and rejects redirects and partial responses.
 * @updated 2027-01-01T02:44:00+08:00
 */
import { createSafeTransport } from '#server/infra/net/safe-http.js';
import { AppError } from '#shared/errors.js';

export type GithubRead = (url: string, limit: number, signal: AbortSignal) => Promise<Buffer>;
const transport = createSafeTransport({ blockCloudMetadata: true });
export const githubRead: GithubRead = async (url, limit, signal) => {
  const target = new URL(url);
  if (
    target.protocol !== 'https:' ||
    !['api.github.com', 'raw.githubusercontent.com'].includes(target.host) ||
    target.username ||
    target.password
  )
    throw new AppError('ORCA_BAD_SOURCE', 'Unsupported GitHub source', 400);
  const response = await transport(url, {
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    headers: { 'User-Agent': 'atelier-orca-catalog', 'Accept-Encoding': 'identity' },
  });
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    const rate =
      response.status === 429 ||
      (response.status === 403 &&
        (response.headers.get('x-ratelimit-remaining') === '0' ||
          response.headers.has('retry-after')));
    throw new AppError(
      rate ? 'GITHUB_RATE_LIMIT' : 'ORCA_GITHUB_HTTP',
      rate ? 'GitHub request limit reached' : 'GitHub returned HTTP ' + response.status,
      rate ? 429 : [404, 422].includes(response.status) ? response.status : 502,
      rate,
    );
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        throw new AppError('ORCA_BUDGET', 'Source exceeds the byte limit', 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, bytes);
};

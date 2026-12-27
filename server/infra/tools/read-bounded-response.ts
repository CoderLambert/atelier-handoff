/**
 * @file 读取有字节上限的 Fetch 响应体。
 * @implementation 位于 server/infra/tools 层，供 web-fetch 与 providers 传输层共同复用，避免 infra 反向依赖 modules。
 * @updated 2026-12-27T01:59:00-06:00
 */
export async function readBoundedResponseBytes(
  response: Response,
  maxBytes: number,
  onActivity?: () => void,
): Promise<{ ok: true; text: string } | { ok: false; reason: 'invalid' | 'too-large' }> {
  const reader = response.body?.getReader();
  if (!reader) return { ok: false, reason: 'invalid' };
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      onActivity?.();
      size += value.length;
      if (size > maxBytes) {
        await reader.cancel();
        return { ok: false, reason: 'too-large' };
      }
      chunks.push(value);
    }
    return { ok: true, text: Buffer.concat(chunks, size).toString('utf8') };
  } finally {
    reader.releaseLock();
  }
}

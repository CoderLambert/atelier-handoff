/**
 * @file 提供 API Studio 大型集合（如 1,300+ 接口的 GitHub OpenAPI）的分片持久化与分片 Worker 同步纯函数。
 * @implementation 按 UTF-8 字节安全切分 JSON 字符串（适配宿主 256KB 单键配额与 1.5MB HTTP 请求体上限），并生成合法无碰撞的存储分片键名。
 * @updated 2026-12-19T09:44:00-08:00
 */

export const STORAGE_INLINE_THRESHOLD_BYTES = 120 * 1024;
export const STORAGE_CHUNK_MAX_BYTES = 180 * 1024;
export const WORKER_SYNC_INLINE_THRESHOLD_BYTES = 600 * 1024;
export const WORKER_SYNC_CHUNK_MAX_BYTES = 400 * 1024;

export interface CollectionChunkManifestEntry {
  id: string;
  chunkCount: number;
}

const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

export function utf8ByteLength(str: string): number {
  if (textEncoder) {
    return textEncoder.encode(str).byteLength;
  }
  return str.length * 2;
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function buildCollectionChunkKey(collectionId: string, chunkIndex: number): string {
  const sanitized = collectionId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64) || 'col';
  const prefix = /^[a-zA-Z0-9]/.test(sanitized) ? sanitized : `c${sanitized}`;
  const hash = fnv1aHex(collectionId);
  return `col.${prefix}.${hash}.c${chunkIndex}`;
}

/**
 * Splits a string into UTF-8 & JSON-safe chunks where each chunk's JSON.stringify(chunk)
 * UTF-8 byte size stays strictly <= maxBytes (without splitting UTF-16 surrogate pairs).
 */
export function splitStringForJsonStorage(
  input: string,
  maxBytes = STORAGE_CHUNK_MAX_BYTES,
): string[] {
  const limit = Math.max(256, maxBytes);
  if (input.length === 0) return [''];
  if (utf8ByteLength(JSON.stringify(input)) <= limit) {
    return [input];
  }

  const chunks: string[] = [];
  let offset = 0;
  // Conservative step estimate: worst-case JSON escaping is 6 bytes/char (\uXXXX), typical ASCII is ~1.1 bytes/char
  while (offset < input.length) {
    let low = 1;
    let high = Math.min(input.length - offset, limit);
    let best = 1;
    while (low <= high) {
      let mid = (low + high) >>> 1;
      // Do not split a UTF-16 surrogate pair
      const lastCode = input.charCodeAt(offset + mid - 1);
      if (lastCode >= 0xd800 && lastCode <= 0xdbff && offset + mid < input.length) {
        mid = mid > 1 ? mid - 1 : mid + 1;
      }
      const slice = input.slice(offset, offset + mid);
      const size = utf8ByteLength(JSON.stringify(slice));
      if (size <= limit) {
        best = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    // Final surrogate-pair guard
    const endChar = input.charCodeAt(offset + best - 1);
    if (endChar >= 0xd800 && endChar <= 0xdbff && offset + best < input.length) {
      best = best > 1 ? best - 1 : best + 1;
    }
    chunks.push(input.slice(offset, offset + best));
    offset += best;
  }
  return chunks;
}

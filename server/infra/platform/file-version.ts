/**
 * @file Identifies the filesystem snapshot behind a binary editor document.
 * @implementation Combines inode identity, size and change timestamps for optimistic replacement checks.
 * @updated 2027-01-01T16:56:40+08:00
 */
import type { Stats } from 'node:fs';

export function fileVersion(info: Stats): string {
  return [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':');
}

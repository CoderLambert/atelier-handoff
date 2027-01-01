/**
 * @file 核验项目文件角色自动派发的资格和运行中授权。
 * @implementation 只接受显式只读工具，预留和工具调用前复查授权及有界文件内容。
 * @updated 2027-01-02T01:52:00+08:00
 */
import { closeSync, fstatSync, readSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fingerprint } from '#server/infra/attachments/path-policy.js';
import { openReadOnlySync } from '#server/infra/platform/fs-safe.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { AppError } from '#shared/errors.js';
import type { parseNativeAgent } from './native.js';

export function eligibleFile(file: NonNullable<ReturnType<typeof parseNativeAgent>>) {
  return Boolean(
    file.hasInstructions &&
    !file.hasUnmappedFields &&
    file.tools?.length &&
    file.tools.every((t) => ['Read', 'Glob', 'Grep'].includes(t)) &&
    (!file.model || file.model === 'inherit') &&
    (file.maxTurns ?? 1) <= 100 &&
    redactSecrets(file.raw, 'diagnostic') === file.raw,
  );
}

export function fileGuard(
  root: string,
  location: string,
  version: string,
  granted: () => boolean | undefined,
) {
  const path = join(root, location);
  return () => {
    try {
      if (
        granted() &&
        location.startsWith('.claude/agents/') &&
        !location.split('/').includes('..') &&
        realpathSync.native(path) === path
      ) {
        const fd = openReadOnlySync(path);
        try {
          const info = fstatSync(fd);
          if (info.isFile() && info.size <= 65536 && info.nlink === 1) {
            const buf = Buffer.alloc(info.size + 1);
            if (
              readSync(fd, buf, 0, buf.length, 0) === info.size &&
              fingerprint(buf.toString('utf8', 0, info.size)) === version
            )
              return;
          }
        } finally {
          closeSync(fd);
        }
      }
    } catch {
      /* Treat disappearance and inaccessible paths as revocation. */
    }
    throw new AppError('SUBAGENT_BINDING_CHANGED', '角色已变更或自动委派授权已撤销。', 409);
  };
}

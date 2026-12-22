/**
 * @file Vue 语言服务特例 Hook（锁定 @vue/language-server@2.2.x 单进程模式）。
 * @implementation 通过 enrichInitOptions 注入 vue.hybridMode=false 与解析后的 typescript.tsdk 目录，免去跨进程 tsserver/request 转发。
 * @updated 2026-12-22T04:50:00-08:00
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { managedPackageDir } from '#server/modules/editor-extensions/index.js';
import type { LspAdapterHook } from './types.js';

function resolveTypeScriptSdkDir(
  root: string,
  projectRoot: string,
  dataDir?: string,
): string | undefined {
  const candidates: string[] = [
    join(root, 'node_modules', 'typescript', 'lib'),
    join(projectRoot, 'node_modules', 'typescript', 'lib'),
  ];
  if (dataDir) {
    candidates.push(
      join(managedPackageDir(dataDir, 'lsp.vue'), 'node_modules', 'typescript', 'lib'),
      join(managedPackageDir(dataDir, 'lsp.typescript'), 'node_modules', 'typescript', 'lib'),
    );
  }
  for (const dir of candidates) {
    if (existsSync(join(dir, 'tsserverlibrary.js')) || existsSync(join(dir, 'typescript.js'))) {
      return dir;
    }
  }
  return undefined;
}

export const vueLspHook: LspAdapterHook = {
  async enrichInitOptions(params) {
    const tsdk = resolveTypeScriptSdkDir(params.root, params.projectRoot, params.runtime.dataDir);
    return {
      vue: {
        hybridMode: false,
      },
      ...(tsdk ? { typescript: { tsdk } } : {}),
    };
  },
};

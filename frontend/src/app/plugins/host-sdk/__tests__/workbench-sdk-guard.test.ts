/**
 * @file 验证 sdk.workbench.files.prefetchContent 的跨项目 active-only 权限守卫与路径穿越拦截契约。
 * @implementation 结合 evaluatePluginCapability、sanitizeWorkbenchFilePath 与源码静态契约断言，确保 prefetchContent 拒绝跨项目预读与路径穿越。
 * @updated 2026-12-28T14:23:00-08:00
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { evaluatePluginCapability, type ExternalPluginPermission } from '@shared/plugins';
import { sanitizeWorkbenchFilePath } from '../workbench-sanitizers';

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));

test('workbench.files.readContent capability guard blocks cross-project active-only requests', () => {
  const grantedPermissions = new Set<ExternalPluginPermission>(['workspace-fs:read']);

  const sameProject = evaluatePluginCapability('workbench.files.readContent', {
    pluginId: 'code-explorer-ide',
    grantedPermissions,
    activeProjectId: 'proj-active',
    requestedProjectId: 'proj-active',
  });
  assert.equal(sameProject.allowed, true);

  const implicitActive = evaluatePluginCapability('workbench.files.readContent', {
    pluginId: 'code-explorer-ide',
    grantedPermissions,
    activeProjectId: 'proj-active',
    requestedProjectId: undefined,
  });
  assert.equal(implicitActive.allowed, true);

  const crossProject = evaluatePluginCapability('workbench.files.readContent', {
    pluginId: 'code-explorer-ide',
    grantedPermissions,
    activeProjectId: 'proj-active',
    requestedProjectId: 'proj-other',
  });
  assert.equal(crossProject.allowed, false, 'cross-project prefetch must be denied');
});

test('workbench-sdk-guard forwards request.projectId into prefetchContent capability check', () => {
  const guardSource = readFileSync(resolve(CURRENT_DIR, '../workbench-sdk-guard.ts'), 'utf-8');
  assert.match(
    guardSource,
    /prefetchContent:\s*\(request\)\s*=>\s*\{[\s\S]*?guardCapability\(\s*'workbench\.files\.readContent',\s*request\.projectId\s*\)/,
    'prefetchContent must pass request.projectId to guardCapability to enforce active-only project scope',
  );
});

test('sanitizeWorkbenchFilePath rejects traversal paths for prefetch while accepting safe relative paths', () => {
  assert.equal(sanitizeWorkbenchFilePath('../secret.env'), null);
  assert.equal(sanitizeWorkbenchFilePath('/etc/passwd'), null);
  assert.equal(sanitizeWorkbenchFilePath('src/index.ts'), 'src/index.ts');
});

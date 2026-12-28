/**
 * @file Oxlint (oxlint --lsp) 正交启动钩子：将扩展设置映射为 Oxc LSP 所需的工作区数组初始化载荷。
 * @implementation 仅实现 enrichInitOptions 钩子，将 run、configPath（强制校验位于工作区根内且非绝对路径）、typeAware 与 unusedDisableDirectives 规范化后封装为 `[{ workspaceUri, options }]`，确保 oxlint --lsp 正常激活工作区诊断与 Quick Fix。
 * @updated 2026-12-28T14:05:00-08:00
 */
import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isPathInside } from '#server/infra/platform/path.js';
import type { LspAdapterHook } from './types.js';

const ALLOWED_RUN_MODES = new Set(['onType', 'onSave']);
const ALLOWED_UNUSED_DIRECTIVE_MODES = new Set(['allow', 'warn', 'deny']);

export interface OxlintWorkspaceOptions {
  readonly run: 'onType' | 'onSave';
  readonly configPath?: string;
  readonly typeAware?: boolean;
  readonly unusedDisableDirectives?: 'allow' | 'warn' | 'deny';
}

function sanitizeConfigPath(raw: unknown, workspaceRoot?: string): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || isAbsolute(trimmed)) return undefined;
  if (workspaceRoot) {
    const resolved = resolve(workspaceRoot, trimmed);
    if (!isPathInside(workspaceRoot, resolved)) return undefined;
  }
  return trimmed;
}

export function buildOxlintWorkspaceOptions(
  settings: Readonly<Record<string, unknown>> | undefined,
  workspaceRoot?: string,
): OxlintWorkspaceOptions {
  const rawRun = typeof settings?.run === 'string' ? settings.run : 'onType';
  const run: 'onType' | 'onSave' =
    ALLOWED_RUN_MODES.has(rawRun) && (rawRun === 'onType' || rawRun === 'onSave')
      ? rawRun
      : 'onType';

  const configPath = sanitizeConfigPath(settings?.configPath, workspaceRoot);
  const typeAware = settings?.typeAware === true;

  const rawUnused =
    typeof settings?.unusedDisableDirectives === 'string'
      ? settings.unusedDisableDirectives
      : 'allow';
  const unusedDisableDirectives: 'allow' | 'warn' | 'deny' =
    ALLOWED_UNUSED_DIRECTIVE_MODES.has(rawUnused) &&
    (rawUnused === 'allow' || rawUnused === 'warn' || rawUnused === 'deny')
      ? rawUnused
      : 'allow';

  return {
    run,
    ...(configPath ? { configPath } : {}),
    ...(typeAware ? { typeAware: true } : {}),
    ...(unusedDisableDirectives !== 'allow' ? { unusedDisableDirectives } : {}),
  };
}

export const oxlintLspHook: LspAdapterHook = {
  async enrichInitOptions({ root, projectId, runtime }) {
    const userSettings = runtime.getSettings?.(projectId);
    const options = buildOxlintWorkspaceOptions(userSettings, root);
    return [
      {
        workspaceUri: pathToFileURL(root).href,
        options,
      },
    ];
  },
};

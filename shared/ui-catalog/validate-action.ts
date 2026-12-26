/**
 * @file 提供 Atelier 生成式 UI 的动作白名单、参数安全与 watch 级联校验。
 * @implementation 校验 on/watch 绑定中的动作白名单、open_url/open_file/open_panel/create_ticket_draft/state 变更参数以及 watch 路径上限。
 * @updated 2026-12-26T02:15:00-06:00
 */
import { isValidPanelAction } from '../actions/index.js';
import {
  ALLOWED_UI_ACTIONS,
  createTicketDraftActionParamsSchema,
  openPanelActionParamsSchema,
} from './catalog.js';
import {
  isPlainRecord,
  isSafeHttpUrl,
  isSafeProjectRelativePath,
  isSafeStatePointer,
  type UiSpecValidationIssue,
} from './validate-security.js';

const MAX_WATCH_PATHS_PER_ELEMENT = 10;
const MAX_WATCH_BINDINGS_PER_PATH = 10;

function collectActionBindings(
  onField: unknown,
): Array<{ event: string; action?: string; params?: unknown }> {
  if (!isPlainRecord(onField)) return [];
  const bindings: Array<{ event: string; action?: string; params?: unknown }> = [];
  for (const [event, rawBinding] of Object.entries(onField)) {
    const list = Array.isArray(rawBinding) ? rawBinding : [rawBinding];
    for (const item of list) {
      if (isPlainRecord(item)) {
        bindings.push({
          event,
          action: typeof item.action === 'string' ? item.action : undefined,
          params: item.params,
        });
      }
    }
  }
  return bindings;
}

export function validateActionBindings(
  elementId: string,
  container: unknown,
  prefix: 'on' | 'watch',
  usedActions: Set<string>,
  issues: UiSpecValidationIssue[],
): void {
  for (const binding of collectActionBindings(container)) {
    const basePath = `elements.${elementId}.${prefix}.${binding.event}`;
    if (!binding.action || !ALLOWED_UI_ACTIONS.has(binding.action)) {
      issues.push({
        path: basePath,
        message: `不支持的动作 "${String(binding.action)}"，仅允许白名单动作。`,
      });
      continue;
    }
    usedActions.add(binding.action);
    if (
      binding.action === 'open_url' &&
      isPlainRecord(binding.params) &&
      typeof binding.params.url === 'string' &&
      !isSafeHttpUrl(binding.params.url)
    ) {
      issues.push({
        path: `${basePath}.params.url`,
        message: 'open_url 仅允许 http 或 https 链接。',
      });
    }
    if (
      binding.action === 'open_file' &&
      isPlainRecord(binding.params) &&
      typeof binding.params.path === 'string' &&
      !isSafeProjectRelativePath(binding.params.path)
    ) {
      issues.push({
        path: `${basePath}.params.path`,
        message: 'open_file 仅允许项目内安全的相对路径（禁止绝对路径或 .. 越级）。',
      });
    }
    if (binding.action === 'open_panel') {
      const parsed = openPanelActionParamsSchema.safeParse(binding.params);
      if (!parsed.success) {
        issues.push({
          path: `${basePath}.params`,
          message:
            'open_panel 仅允许白名单工作台面板目标（atelier.git/files/browser/terminal/schedule/sideChat）。',
        });
      } else if (
        parsed.data.actionId &&
        !isValidPanelAction(parsed.data.target, parsed.data.actionId)
      ) {
        issues.push({
          path: `${basePath}.params.actionId`,
          message: `面板 "${parsed.data.target}" 不支持动作 "${parsed.data.actionId}"。`,
        });
      }
    }
    if (binding.action === 'create_ticket_draft') {
      const parsed = createTicketDraftActionParamsSchema.safeParse(binding.params);
      if (!parsed.success) {
        issues.push({
          path: `${basePath}.params`,
          message: 'create_ticket_draft 需要合法的 title（1-160字）与 description（1-2000字）。',
        });
      }
    }
    if (
      (binding.action === 'setState' ||
        binding.action === 'pushState' ||
        binding.action === 'removeState') &&
      (!isPlainRecord(binding.params) ||
        typeof binding.params.statePath !== 'string' ||
        !isSafeStatePointer(binding.params.statePath))
    ) {
      issues.push({
        path: `${basePath}.params.statePath`,
        message: `${binding.action} 需要合法的 JSON Pointer statePath（以 / 开头且不含危险属性）。`,
      });
    }
  }
}

export function validateElementWatch(
  elementId: string,
  rawElement: Record<string, unknown>,
  nestedProps: Record<string, unknown> | undefined,
  usedActions: Set<string>,
  issues: UiSpecValidationIssue[],
): void {
  const nestedWatch = nestedProps?.watch;
  if (rawElement.watch !== undefined && nestedWatch !== undefined) {
    issues.push({
      path: `elements.${elementId}.watch`,
      message: 'watch 级联规则必须声明在元素级，不能同时在元素级和 props 内重复声明。',
    });
  }
  const effectiveWatch = rawElement.watch ?? nestedWatch;
  if (effectiveWatch === undefined) return;

  if (!isPlainRecord(effectiveWatch)) {
    issues.push({
      path: `elements.${elementId}.watch`,
      message: 'watch 必须是状态路径（JSON Pointer）到动作绑定的映射表。',
    });
    return;
  }

  const watchEntries = Object.entries(effectiveWatch);
  if (watchEntries.length > MAX_WATCH_PATHS_PER_ELEMENT) {
    issues.push({
      path: `elements.${elementId}.watch`,
      message: `单个元素 watch 监听路径不能超过 ${MAX_WATCH_PATHS_PER_ELEMENT} 条。`,
    });
  }
  for (const [watchPath, rawBinding] of watchEntries) {
    if (!isSafeStatePointer(watchPath)) {
      issues.push({
        path: `elements.${elementId}.watch.${watchPath}`,
        message: `watch 监听路径 "${watchPath}" 必须是以 / 开头的合法 JSON Pointer。`,
      });
      continue;
    }
    if (Array.isArray(rawBinding) && rawBinding.length > MAX_WATCH_BINDINGS_PER_PATH) {
      issues.push({
        path: `elements.${elementId}.watch.${watchPath}`,
        message: `单条 watch 路径最多绑定 ${MAX_WATCH_BINDINGS_PER_PATH} 个动作。`,
      });
    }
  }
  validateActionBindings(elementId, effectiveWatch, 'watch', usedActions, issues);
}

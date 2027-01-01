/**
 * @file 校验引擎和当前会话的归属与可提交性。
 * @implementation 按引擎和执行档位校验模型、Codex 强度、权限和工具，旧编辑档不升级原生权限。
 * @updated 2027-01-01T19:34:49+08:00
 */
import type { InteropEngine, InteropTarget } from '#shared/sessions/interop/http.js';
import type { Draft } from '#shared/sessions/types.js';

export function supportsInsertion(engine: InteropEngine['engine'] = 'claude') {
  return engine === 'claude' || engine === 'codex';
}

export function inspectActive(
  view: { target?: InteropTarget; engines: InteropEngine[] } | undefined,
  projectId: string,
  sessionId: string,
  engine: InteropEngine['engine'],
  worktreeId?: string,
) {
  const target = view?.target;
  if (
    !target ||
    target.scope.projectId !== projectId ||
    target.sessionId !== sessionId ||
    target.engine !== engine ||
    (target.scope.worktreeId ?? null) !== (worktreeId ?? null)
  )
    return;
  return view?.engines.find((entry) => entry.engine === engine);
}

export function externalDraftAllowed(entry: InteropEngine | undefined, draft: Draft) {
  return Boolean(
    entry?.available &&
    entry.engine !== 'claude' &&
    (entry.nativePolicy === 'read_only' ||
      (entry.engine === 'codex' && entry.nativePolicy === 'codex')) &&
    (!draft.codexAccess ||
      (entry.engine === 'codex' &&
        entry.nativePolicy === 'codex' &&
        (draft.codexAccess === 'read-only') === (draft.mode === 'readonly'))) &&
    (!draft.codexEffort ||
      (entry.engine === 'codex' &&
        entry.codexModels?.some(
          (item) =>
            item.model === draft.model &&
            draft.codexEffort &&
            item.efforts.includes(draft.codexEffort),
        ))) &&
    draft.model &&
    entry.models.includes(draft.model) &&
    (draft.mode === 'readonly'
      ? entry.approvalModes.includes('readonly')
      : entry.engine === 'codex' && entry.approvalModes.includes('approval')) &&
    !draft.approvalMode &&
    draft.executionPreference !== 'native-v1' &&
    !draft.advisorId &&
    !draft.effort &&
    !draft.attachmentIds.length &&
    !draft.contextPaths.length &&
    !draft.extensionSelections?.length &&
    !draft.composerReferences?.some(
      ({ kind }) => kind === 'skill' || kind === 'command' || kind === 'file',
    ),
  );
}

export function visibleTools(entry: InteropEngine, mode: Draft['mode']) {
  if (
    entry.engine === 'opencode' ||
    entry.engine === 'pi' ||
    !entry.available ||
    !entry.capabilities.mcp.length
  )
    return [];
  return entry.tools.filter((name) => {
    if (entry.engine === 'acp') return name === 'lsp_diagnostics';
    if (name === 'terminal_input' || name.startsWith('agent_'))
      return mode === 'edit' && entry.approvalModes.includes('approval');
    return true;
  });
}

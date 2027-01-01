/**
 * @file 提供输入区快捷动作及命令、Skill、MCP 和文件补全。
 * @implementation 按稳定键定位文件与角色候选，复核实时令牌，点名随本轮草稿保留身份，不修改扩展选择。
 * @updated 2027-01-01T00:49:23+08:00
 */
import {
  useCallback,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Draft } from '@shared/types';
import { usePickerShortcuts } from './use-picker-shortcuts';
import type { ComposerEditorHandle } from '@/types/composer-editor';
import { useCompletionPosition } from './use-completion-position';
import { isAgentsCommand } from './mentions';
import { useMentionOptions } from './use-mention-options';
import { MentionDiagnostics } from './role-options';
import {
  useReadCachedSkillInheritance,
  useSkillInheritance,
} from '@/use-query/skill-inheritance/use-skill-inheritance';
import { useExtensionPickerCatalog } from '../api';
import '../extensions.css';
import { PickerCompletionMenu } from './completion-menu';
import {
  allowedTools,
  choices,
  chooseDirectory,
  chooseExtension,
  chooseFile,
  completionSkills,
  selectCompletionKey,
  triggerAt,
} from './model';
import { PickerSelectionChips } from './selection-chips';
import {
  emptyCursor,
  launchedSlash,
  scopeExtensions,
  type Cursor,
  type ExtensionPickerHandle,
  type ExtensionPickerProps,
} from './types';

export type { ExtensionPickerHandle, ExtensionPickerProps };

export function ExtensionPicker({
  projectId,
  sessionId,
  skillScope,
  sessionSkillIds,
  agent,
  contextAllowed = true,
  draft,
  selectionMode,
  onChange,
  editor,
  launcher,
  planArgument,
  onPlan,
  onCompact,
  onDismissPlan,
  planDisabled,
  onUpload,
  uploadUnavailableHint,
  onContext,
  onSkills,
  slashOnly = false,
  skillsAllowed = true,
  extraShortcuts = [],
  composing = false,
  keyHandlerRef,
}: ExtensionPickerProps) {
  const input = editor?.element;
  const {
    query,
    pickerLoading,
    items: pickerItems,
    readCachedItems,
    invalidate: invalidatePickers,
  } = useExtensionPickerCatalog(projectId);
  const readCachedSkills = useReadCachedSkillInheritance(skillScope);
  const fallbackId = useId();
  const id = launcher?.listId ?? fallbackId;
  const launched = Boolean(launcher?.open && !launcher.disabled);
  const closeLauncher = launcher?.close;
  const launcherRef = launcher?.ref;
  const [cursor, setCursor] = useState(emptyCursor);
  const [selectedKey, setSelectedKey] = useState<string>();
  const [directoryKey, setDirectoryKey] = useState<string>();
  const [dismissed, setDismissed] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);
  const items = useMemo(() => scopeExtensions(pickerItems, agent), [pickerItems, agent]);
  const inlineTrigger = triggerAt(cursor.text, cursor.start, cursor.end);
  const leadingInlineSlash =
    inlineTrigger?.symbol === '/' && !cursor.text.slice(0, inlineTrigger.start).trim();
  const cursorKey = (text: string, start: number, end: number) =>
    JSON.stringify([
      projectId,
      skillScope.sessionId,
      skillScope.mode,
      selectionMode,
      text,
      start,
      end,
    ]);
  const completionKey = cursorKey(cursor.text, cursor.start, cursor.end);
  const active = Boolean(
    projectId &&
    !composing &&
    (launched || (cursor.focused && !cursor.disabled && dismissed !== completionKey)),
  );
  const allowRoles = Boolean(contextAllowed && !agent && !slashOnly && !planArgument);
  const directory = allowRoles && !launched && directoryKey === completionKey;
  const trigger = launched
    ? launchedSlash
    : directory
      ? inlineTrigger?.symbol === '/'
        ? inlineTrigger
        : launchedSlash
      : planArgument && !leadingInlineSlash
        ? null
        : inlineTrigger;
  const isSlash = !directory && trigger?.symbol === '/';
  const catalogAllowed = !(launched && planArgument);
  const preview = useSkillInheritance(
    skillScope,
    active && isSlash && skillsAllowed && catalogAllowed,
  );
  const leadingSlash = isSlash && (launched || leadingInlineSlash);
  const skillItems =
    leadingSlash && skillsAllowed && preview.isSuccess ? completionSkills(preview.data.items) : [];
  const shortcuts = usePickerShortcuts({
    trigger: leadingSlash ? trigger : null,
    launched,
    allowRoles,
    onUpload,
    uploadUnavailableHint,
    onContext,
    onSkills,
    onPlan,
    onCompact,
    planDisabled,
    extraShortcuts,
  });
  const rows =
    directory || !trigger || trigger.symbol === '@' || !catalogAllowed
      ? []
      : choices(
          isSlash
            ? [...items.filter(({ kind }) => !slashOnly && kind === 'command'), ...skillItems]
            : items,
          trigger,
          cursor.text,
          selectionMode,
        )
          .filter(({ item }) => !isSlash || !shortcuts.some(({ id: sid }) => sid === item.name))
          .sort((a, b) => Number(a.item.kind === 'skill') - Number(b.item.kind === 'skill'));

  const mentions = useMentionOptions({
    projectId,
    sessionId,
    draft,
    editor,
    selectionMode,
    contextAllowed,
    skillScope,
    agent,
    slashOnly,
    query: trigger?.symbol === '@' ? trigger.query : undefined,
    directory,
    active,
  });
  const { fileSearch, options } = mentions;
  const isFile = directory || trigger?.symbol === '@';
  const keys = isFile
    ? options.map((option) => option.key)
    : [
        ...shortcuts.map((shortcut) => `action:${shortcut.id}`),
        ...rows.map((row) => `${row.item.id}:${row.item.version}:${row.label}`),
      ];
  const activeCount = keys.length;
  const selectedIndex = selectedKey
    ? keys.indexOf(selectedKey)
    : activeCount && !mentions.waiting
      ? 0
      : -1;
  const previewError = catalogAllowed && skillsAllowed && isSlash && preview.isError;
  const previewLoading =
    catalogAllowed && skillsAllowed && isSlash && (preview.isPending || preview.isFetching);
  const open = Boolean(
    active &&
    trigger &&
    (isFile
      ? contextAllowed &&
        (mentions.showRoles ||
          activeCount ||
          !trigger.query ||
          fileSearch.isPending ||
          fileSearch.isError)
      : activeCount ||
        launched ||
        !trigger.query ||
        pickerLoading ||
        query.isError ||
        previewError ||
        previewLoading),
  );

  const position = useCompletionPosition(input, open, isSlash);
  function browseRoles() {
    if (!allowRoles || !editor || !projectId || !input?.isContentEditable) return;
    const { text, start, end } = editor.getSnapshot();
    setCursor({ text, start, end, focused: true, disabled: false });
    closeLauncher?.();
    setSelectedKey(undefined);
    setDismissed('');
    setDirectoryKey(cursorKey(text, start, end));
    editor.focus();
  }

  const sync = useCallback(() => {
    const snapshot = editor?.getSnapshot();
    const token = snapshot && triggerAt(snapshot.text, snapshot.start, snapshot.end);
    const reference =
      token &&
      editor?.getReferences().some(({ start, end }) => start <= token.start && end >= token.end);
    const next: Cursor =
      input &&
      snapshot &&
      (directory || (token && !reference && (!slashOnly || token.symbol === '/')))
        ? {
            ...snapshot,
            focused: input.ownerDocument.activeElement === input,
            disabled: !input.isContentEditable,
          }
        : emptyCursor;
    setCursor((old) =>
      old.text === next.text &&
      old.start === next.start &&
      old.end === next.end &&
      old.focused === next.focused &&
      old.disabled === next.disabled
        ? old
        : next,
    );
  }, [editor, input, slashOnly, directory]);

  function choose(choiceIndex: number) {
    if (!open || !editor || !input?.isContentEditable || !projectId || choiceIndex < 0) return;
    const { text, start, end } = editor.getSnapshot();
    const liveToken = triggerAt(text, start, end);
    if (directory && cursorKey(text, start, end) !== directoryKey) return;
    const token =
      directory && isAgentsCommand(text)
        ? { ...launchedSlash, end: text.length }
        : launched || directory
          ? liveToken?.symbol === '/' && !text.slice(0, liveToken.start).trim()
            ? liveToken
            : launchedSlash
          : liveToken;
    if (
      !token ||
      (!launched && !directory && (token.start !== trigger?.start || token.word !== trigger.word))
    ) {
      sync();
      return;
    }
    const liveDraft = { ...draft, text };
    const applyChoice = (
      { draft: next, caret }: { draft: Draft; caret: number },
      reference?: Parameters<ComposerEditorHandle['replaceSpan']>[3],
      directory = false,
    ) => {
      const replacement = next.text.slice(token.start, caret);
      if (!editor.replaceSpan(token.start, token.end, replacement, reference)) return;
      if (directory) setSelectedKey(undefined);
      else setDismissed(cursorKey(next.text, caret, caret));
      if (next.extensionSelections !== draft.extensionSelections)
        onChange({ extensionSelections: next.extensionSelections });
    };
    if (isFile) {
      const option = options[choiceIndex];
      if (option && 'role' in option) {
        const after = text.slice(token.end);
        const separator = /^[\s，。；：、！？,;:!?]/u.test(after) ? '' : ' ';
        const { label, item } = option.role;
        const { slug, source, id, version } = item;
        const replacement = label + separator;
        if (
          editor.replaceSpan(token.start, token.end, replacement, {
            kind: 'agent',
            text: label,
            binding: { slug, source, id, version },
          })
        ) {
          const caret = token.start + replacement.length;
          setDismissed(cursorKey(text.slice(0, token.start) + replacement + after, caret, caret));
          setDirectoryKey(undefined);
          editor.focus();
        }
        return;
      }
      const fileRow = option?.file;
      if (!fileRow) {
        sync();
        return;
      }
      if (fileRow.isDirectory)
        applyChoice(chooseDirectory(liveDraft, token, fileRow), undefined, true);
      else {
        const next = chooseFile(liveDraft, token, fileRow);
        applyChoice(next, {
          kind: 'file',
          text: next.draft.text.slice(token.start, next.caret - 1),
        });
      }
      return;
    }
    const shortcut = shortcuts[choiceIndex];
    if (shortcut) {
      if (shortcut.disabled) return;
      if (allowRoles && shortcut.id === 'agents') return browseRoles();
      if (
        !launched &&
        shortcut.id !== 'plan' &&
        shortcut.id !== 'compact' &&
        !editor.replaceSpan(token.start, token.end, '')
      )
        return;
      setDismissed(completionKey);
      if (launched) closeLauncher?.();
      shortcut.choose?.();
      return;
    }
    const row = rows[choiceIndex - shortcuts.length];
    if (!row) return;
    const latest = (() => {
      if ('effective' in row.item) {
        const cached = readCachedSkills();
        if (!cached) return;
        return completionSkills(cached).find(({ id: skillId }) => skillId === row.item.id);
      }
      return scopeExtensions(readCachedItems(projectId), agent).find(
        (item) => item.id === row.item.id,
      );
    })();
    if (
      !latest ||
      latest.version !== row.item.version ||
      (!('effective' in latest) &&
        (!latest.enabled || (latest.kind !== 'mcp' && !latest.supported)))
    ) {
      sync();
      return;
    }
    if (latest.kind === 'mcp') {
      const allowed = new Set(allowedTools(latest, selectionMode).map((tool) => tool.name));
      if (!row.tools?.length || row.tools.some((tool) => !allowed.has(tool))) {
        sync();
        return;
      }
    }
    if ('effective' in latest || latest.kind === 'command') {
      const literal = `/${latest.name}`;
      if (
        editor.replaceSpan(token.start, token.end, `${literal} `, {
          kind: latest.kind,
          text: literal,
          id: latest.id,
          version: latest.version,
        }) &&
        launched
      )
        closeLauncher?.();
      return;
    }
    applyChoice(chooseExtension(liveDraft, token, { ...row, item: latest }, selectionMode));
  }

  useImperativeHandle(keyHandlerRef, () => ({
    browseRoles,
    handleKeyDown(event) {
      if (event.currentTarget !== input || !input?.isContentEditable) return false;
      if (
        allowRoles &&
        !open &&
        event.key === 'Enter' &&
        !event.shiftKey &&
        isAgentsCommand(editor?.getSnapshot().text ?? '')
      ) {
        event.preventDefault();
        event.stopPropagation();
        browseRoles();
        return true;
      }
      const action = selectCompletionKey(event, open, activeCount);
      if (!action && !((launched || directory) && event.key === 'Enter' && !event.shiftKey))
        return false;
      event.preventDefault();
      event.stopPropagation();
      if (!action) return true;
      if (action === 'dismiss') {
        setDismissed(completionKey);
        setDirectoryKey(undefined);
        if (launched) closeLauncher?.();
        else onDismissPlan?.();
      } else if (action === 'choose') choose(selectedIndex);
      else {
        const offset = action === 'next' ? 1 : -1;
        const from = selectedIndex < 0 && offset < 0 ? 0 : selectedIndex;
        setSelectedKey(keys[(from + offset + activeCount) % activeCount]);
      }
      return true;
    },
  }));

  useLayoutEffect(() => {
    setDismissed('');
  }, [composing, projectId, input]);

  useLayoutEffect(() => {
    if (!input) return;
    const attributes = [
      'aria-autocomplete',
      'aria-haspopup',
      'aria-controls',
      'aria-expanded',
      'aria-activedescendant',
    ];
    const previous = new Map(attributes.map((name) => [name, input.getAttribute(name)]));
    const unsubscribe = editor?.subscribe(sync);
    input.addEventListener('focus', sync);
    input.addEventListener('blur', sync);
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-haspopup', 'listbox');
    sync();
    return () => {
      unsubscribe?.();
      input.removeEventListener('focus', sync);
      input.removeEventListener('blur', sync);
      for (const [name, value] of previous) {
        if (value == null) input.removeAttribute(name);
        else input.setAttribute(name, value);
      }
    };
  }, [editor, input, sync]);

  useLayoutEffect(() => {
    setDismissed((key) => (key === completionKey ? key : ''));
    setSelectedKey(undefined);
    setDirectoryKey((key) => (key === completionKey ? key : undefined));
  }, [completionKey, launched]);
  useLayoutEffect(() => {
    if (launcher?.open && (!launched || !projectId)) closeLauncher?.();
  }, [launcher?.open, launched, projectId, closeLauncher]);
  useLayoutEffect(sync, [sync, projectId, composing]);

  useLayoutEffect(() => {
    if (!input) return;
    input.setAttribute('aria-expanded', String(open));
    if (open) input.setAttribute('aria-controls', `${id}-list`);
    else input.removeAttribute('aria-controls');
    if (open && selectedIndex >= 0)
      input.setAttribute('aria-activedescendant', `${id}-option-${selectedIndex}`);
    else input.removeAttribute('aria-activedescendant');
    menuRef.current
      ?.querySelector<HTMLElement>(`[data-option-index="${selectedIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [input, id, open, activeCount, selectedIndex]);

  useLayoutEffect(() => {
    if (!open || !input) return;
    const dismissOutside = (event: PointerEvent) => {
      const target = event.target;
      if (
        !(target instanceof Node) ||
        menuRef.current?.contains(target) ||
        launcherRef?.current?.contains(target)
      )
        return;
      if (!input.contains(target)) setDismissed(completionKey);
      if (launched) closeLauncher?.();
    };
    const dismissOnBlur = () => {
      setDirectoryKey(undefined);
      if (launched) closeLauncher?.();
    };
    document.addEventListener('pointerdown', dismissOutside, true);
    input.addEventListener('blur', dismissOnBlur);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true);
      input.removeEventListener('blur', dismissOnBlur);
    };
  }, [closeLauncher, completionKey, input, launched, launcherRef, open]);

  return (
    <>
      <PickerSelectionChips
        draft={draft}
        items={items}
        sessionSkillIds={sessionSkillIds}
        selectionMode={selectionMode}
        catalogLoaded={query.data !== undefined}
        previewSettled={preview.isSuccess && !preview.isFetching}
        onChange={onChange}
        editor={editor}
      />
      <MentionDiagnostics mentions={mentions} />
      {open && trigger ? (
        <PickerCompletionMenu
          id={id}
          menuRef={menuRef}
          position={position}
          projectId={projectId}
          agent={agent}
          trigger={trigger}
          isSlash={isSlash}
          isFile={isFile}
          catalogAllowed={catalogAllowed}
          shortcuts={shortcuts}
          mentions={mentions}
          rows={rows}
          activeCount={activeCount}
          selectedIndex={selectedIndex}
          fileSearchError={fileSearch.error}
          fileSearchIsError={fileSearch.isError}
          fileSearchIsPending={fileSearch.isPending}
          onRefetchFiles={() => void fileSearch.refetch()}
          previewError={previewError}
          previewLoading={previewLoading}
          onRefetchPreview={() => void preview.refetch()}
          queryError={query.error}
          queryIsError={query.isError}
          pickerLoading={pickerLoading}
          onInvalidatePickers={() => void invalidatePickers()}
          onHoverIndex={(index) => setSelectedKey(keys[index])}
          onChoose={choose}
        />
      ) : null}
    </>
  );
}

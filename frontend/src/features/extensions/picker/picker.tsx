/**
 * @file 提供输入区快捷动作及命令、Skill、MCP 和文件补全。
 * @implementation 协调光标同步、候选过滤、键盘选择、浮层定位与外部关闭，委托子组件渲染已选芯片栏与补全浮层。
 * @updated 2026-12-05T01:46:00+08:00
 */
import {
  useCallback,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import type { Draft } from '@shared/types';
import { ClipboardList, Folder, Minimize2, Paperclip, Settings2 } from 'lucide-react';
import type { ComposerEditorHandle } from '@/types/composer-editor';
import { useUiTranslation } from '@/i18n';
import { useSearchProjectFiles } from '@/use-query/projects/use-search-project-files';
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
  type FileCompletionRow,
  type PickerShortcutItem,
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
  const { t } = useUiTranslation('extensions');
  const { t: chat } = useUiTranslation('chat');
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
  const [index, setIndex] = useState(0);
  const [dismissed, setDismissed] = useState('');
  const [position, setPosition] = useState<CSSProperties>({});
  const menuRef = useRef<HTMLDivElement>(null);
  const items = useMemo(() => scopeExtensions(pickerItems, agent), [pickerItems, agent]);
  const inlineTrigger = triggerAt(cursor.text, cursor.start, cursor.end);
  const leadingInlineSlash =
    inlineTrigger?.symbol === '/' && !cursor.text.slice(0, inlineTrigger.start).trim();
  const trigger = launched
    ? launchedSlash
    : planArgument && !leadingInlineSlash
      ? null
      : inlineTrigger;
  const cursorKey = (text: string, start: number, end: number) =>
    JSON.stringify([projectId, skillScope.sessionId, skillScope.mode, text, start, end]);
  const completionKey = cursorKey(cursor.text, cursor.start, cursor.end);
  const active = Boolean(
    projectId &&
    !composing &&
    (launched || (cursor.focused && !cursor.disabled && dismissed !== completionKey)),
  );
  const isSlash = trigger?.symbol === '/';
  const catalogAllowed = !(launched && planArgument);
  const preview = useSkillInheritance(
    skillScope,
    active && isSlash && skillsAllowed && catalogAllowed,
  );
  const leadingSlash = isSlash && (launched || leadingInlineSlash);
  const skillItems =
    leadingSlash && skillsAllowed && preview.isSuccess ? completionSkills(preview.data.items) : [];
  const shortcuts: PickerShortcutItem[] = leadingSlash
    ? [
        ...(onUpload || (launched && uploadUnavailableHint)
          ? [
              {
                id: 'file',
                name: chat('composer.upload'),
                description: uploadUnavailableHint ?? chat('composer.uploadHint'),
                icon: Paperclip,
                choose: onUpload,
                disabled: !onUpload,
              },
            ]
          : []),
        ...(onContext
          ? [
              {
                id: 'context',
                name: chat('context.title'),
                description: chat('composer.contextHint'),
                icon: Folder,
                choose: onContext,
                disabled: false,
              },
            ]
          : []),
        ...(onSkills
          ? [
              {
                id: 'session-skills',
                name: t('inheritance.sessionTitle'),
                description: t('inheritance.sessionDescription'),
                icon: Settings2,
                choose: onSkills,
                disabled: false,
              },
            ]
          : []),
        ...(onPlan
          ? [
              {
                id: 'plan',
                name: chat('commands.planShort'),
                description: chat('commands.planShortHelp'),
                icon: ClipboardList,
                choose: onPlan,
                disabled: planDisabled,
              },
            ]
          : []),
        ...(onCompact
          ? [
              {
                id: 'compact',
                name: chat('commands.compactShort'),
                description: chat('commands.compactShortHelp'),
                icon: Minimize2,
                choose: onCompact,
                disabled: planDisabled,
              },
            ]
          : []),
        ...extraShortcuts,
      ].filter(({ id: shortcutId, name, description }) =>
        `${shortcutId} ${name} ${description}`.toLocaleLowerCase().includes(trigger.query),
      )
    : [];
  const rows =
    !trigger || trigger.symbol === '@' || !catalogAllowed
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

  const fileSearch = useSearchProjectFiles(
    projectId,
    trigger?.symbol === '@' ? trigger.query : '',
    Boolean(projectId && trigger?.symbol === '@' && contextAllowed),
    sessionId,
  );
  const fileRows: FileCompletionRow[] = useMemo(() => {
    if (trigger?.symbol !== '@' || !fileSearch.data?.items) return [];
    return fileSearch.data.items.map((file) => {
      const lastSlash = file.path.lastIndexOf('/');
      const dir = lastSlash >= 0 ? file.path.slice(0, lastSlash + 1) : '';
      const name = lastSlash >= 0 ? file.path.slice(lastSlash + 1) : file.path;
      return {
        path: file.path,
        name,
        dir,
        size: file.size,
        label: file.isDirectory ? `@${file.path}/` : `@${file.path}`,
        isDirectory: file.isDirectory,
      };
    });
  }, [trigger?.symbol, fileSearch.data]);

  const isFile = trigger?.symbol === '@';
  const activeCount = isFile ? fileRows.length : shortcuts.length + rows.length;
  const selectedIndex = Math.min(index, Math.max(0, activeCount - 1));
  const previewError = catalogAllowed && skillsAllowed && isSlash && preview.isError;
  const previewLoading =
    catalogAllowed && skillsAllowed && isSlash && (preview.isPending || preview.isFetching);
  const open = Boolean(
    active &&
    trigger &&
    (isFile
      ? contextAllowed &&
        (fileRows.length || !trigger.query || fileSearch.isPending || fileSearch.isError)
      : activeCount ||
        launched ||
        !trigger.query ||
        pickerLoading ||
        query.isError ||
        previewError ||
        previewLoading),
  );

  const sync = useCallback(() => {
    const snapshot = editor?.getSnapshot();
    const token = snapshot && triggerAt(snapshot.text, snapshot.start, snapshot.end);
    const reference =
      token &&
      editor?.getReferences().some(({ start, end }) => start <= token.start && end >= token.end);
    const next: Cursor =
      input && snapshot && token && !reference && (!slashOnly || token.symbol === '/')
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
  }, [editor, input, slashOnly]);

  function choose(choiceIndex: number) {
    if (!open || !editor || !input?.isContentEditable || !projectId) return;
    const { text, start, end } = editor.getSnapshot();
    const liveToken = triggerAt(text, start, end);
    const token = launched
      ? liveToken?.symbol === '/' && !text.slice(0, liveToken.start).trim()
        ? liveToken
        : launchedSlash
      : liveToken;
    if (!token || (!launched && (token.start !== trigger?.start || token.word !== trigger.word))) {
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
      if (directory) setIndex(0);
      else setDismissed(cursorKey(next.text, caret, caret));
      if (next.extensionSelections !== draft.extensionSelections)
        onChange({ extensionSelections: next.extensionSelections });
    };
    if (token.symbol === '@') {
      const fileRow = fileRows[choiceIndex];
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
    handleKeyDown(event) {
      if (event.currentTarget !== input || !input?.isContentEditable) return false;
      const action = selectCompletionKey(event, open, activeCount);
      if (!action && !(launched && event.key === 'Enter' && !event.shiftKey)) return false;
      event.preventDefault();
      event.stopPropagation();
      if (!action) return true;
      if (action === 'dismiss') {
        setDismissed(completionKey);
        if (launched) closeLauncher?.();
        else onDismissPlan?.();
      } else if (action === 'choose') choose(selectedIndex);
      else {
        const offset = action === 'next' ? 1 : -1;
        setIndex((selectedIndex + offset + activeCount) % activeCount);
      }
      return true;
    },
  }));

  useLayoutEffect(() => {
    setDismissed('');
    setIndex(0);
  }, [projectId]);

  useLayoutEffect(() => {
    setDismissed('');
  }, [composing]);

  useLayoutEffect(() => {
    if (!input) return;
    setDismissed('');
    setIndex(0);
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
  }, [completionKey]);
  useLayoutEffect(() => {
    setIndex(0);
  }, [trigger?.word, trigger?.query, launched]);
  useLayoutEffect(() => {
    if (launcher?.open && (!launched || !projectId)) closeLauncher?.();
  }, [launcher?.open, launched, projectId, closeLauncher]);
  useLayoutEffect(sync, [sync, projectId, composing]);

  useLayoutEffect(() => {
    if (!input) return;
    input.setAttribute('aria-expanded', String(open));
    if (open) input.setAttribute('aria-controls', `${id}-list`);
    else input.removeAttribute('aria-controls');
    if (open && activeCount)
      input.setAttribute('aria-activedescendant', `${id}-option-${selectedIndex}`);
    else input.removeAttribute('aria-activedescendant');
    menuRef.current
      ?.querySelector<HTMLElement>(`[data-option-index="${selectedIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [input, id, open, activeCount, selectedIndex]);

  useLayoutEffect(() => {
    if (!open || !input) return;
    const anchor = isSlash ? (input.closest('.composer-box') ?? input) : input;
    function positionMenu() {
      const rect = anchor.getBoundingClientRect();
      const viewport = window.visualViewport;
      const leftEdge = viewport?.offsetLeft ?? 0;
      const topEdge = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const menuWidth = Math.max(
        0,
        Math.min(isSlash ? rect.width : Math.min(Math.max(rect.width, 320), 520), width - 32),
      );
      const above = rect.top - topEdge - 16;
      const below = topEdge + height - rect.bottom - 16;
      const openAbove = above >= Math.min(280, below);
      const maxHeight = Math.max(100, Math.min(isSlash ? 400 : 380, openAbove ? above : below));
      setPosition({
        width: menuWidth,
        left: Math.max(leftEdge + 16, Math.min(rect.left, leftEdge + width - menuWidth - 16)),
        maxHeight,
        top: openAbove ? 'auto' : rect.bottom + 8,
        bottom: openAbove ? window.innerHeight - rect.top + 8 : 'auto',
      });
    }
    positionMenu();
    window.addEventListener('resize', positionMenu, { passive: true });
    window.addEventListener('scroll', positionMenu, { capture: true, passive: true });
    window.visualViewport?.addEventListener('resize', positionMenu, { passive: true });
    window.visualViewport?.addEventListener('scroll', positionMenu, { passive: true });
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(positionMenu) : undefined;
    observer?.observe(anchor);
    return () => {
      window.removeEventListener('resize', positionMenu);
      window.removeEventListener('scroll', positionMenu, true);
      window.visualViewport?.removeEventListener('resize', positionMenu);
      window.visualViewport?.removeEventListener('scroll', positionMenu);
      observer?.disconnect();
    };
  }, [open, input, isSlash]);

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
          fileRows={fileRows}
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
          onHoverIndex={setIndex}
          onChoose={choose}
        />
      ) : null}
    </>
  );
}

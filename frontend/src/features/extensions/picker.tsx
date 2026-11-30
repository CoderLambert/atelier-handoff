/**
 * @file 提供输入区快捷动作及命令、Skill、MCP 和文件补全。
 * @implementation 在工具栏入口与编辑器触发之间复用候选面板；按会话范围生成候选、复核版本并写入行内引用。
 * @updated 2026-11-30T11:01:20+08:00
 */
import { useUiTranslation } from '@/i18n';
import {
  Fragment,
  useCallback,
  useImperativeHandle,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type Ref,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import type { AgentSessionInfo, Draft, Extension } from '@shared/types';
import { Check, ChevronRight, ClipboardList, File, Folder, Paperclip, Settings2, X } from 'lucide-react';
import type { ComposerEditorHandle } from '@/features/chat/editor';
import { formatBytes } from '@/utils/format';
import { Button } from '@/components/ui/button';
import { ExtensionKindIcon } from './components';
import { messageOf, useExtensionPickerCatalog } from './api';
import { useSearchProjectFiles } from '@/use-query/projects/use-search-project-files';
import type { SessionSkillScope } from '@/use-query/skill-inheritance/keys';
import {
  useReadCachedSkillInheritance,
  useSkillInheritance,
} from '@/use-query/skill-inheritance/use-skill-inheritance';
import { skillSources } from './inheritance-controls';
import {
  allowedTools,
  choices,
  type CompletionTrigger,
  chooseDirectory,
  chooseExtension,
  chooseFile,
  completionSkills,
  selectCompletionKey,
  selectionReason,
  triggerAt,
} from './picker-model';
import './extensions.css';

export interface ExtensionPickerHandle {
  handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): boolean;
}

type PickerDraftPatch = Partial<Pick<Draft, 'text' | 'extensionSelections'>>;

export interface ExtensionPickerProps {
  projectId?: string;
  sessionId?: string;
  skillScope: SessionSkillScope;
  sessionSkillIds: ReadonlySet<string>;
  agent?: AgentSessionInfo;
  contextAllowed?: boolean;
  draft: Draft;
  selectionMode: Draft['mode'];
  onChange: (patch: PickerDraftPatch) => void;
  editor: ComposerEditorHandle | null;
  launcher?: {
    ref: RefObject<HTMLButtonElement | null>;
    listId: string;
    open: boolean;
    disabled: boolean;
    close: () => void;
  };
  planArgument?: boolean;
  onPlan?: () => void;
  onDismissPlan?: () => void;
  planDisabled?: boolean;
  onUpload?: () => void;
  uploadUnavailableHint?: string;
  onContext?: () => void;
  onSkills?: () => void;
  slashOnly?: boolean;
  skillsAllowed?: boolean;
  composing?: boolean;
  keyHandlerRef: Ref<ExtensionPickerHandle>;
}
interface FileCompletionRow {
  path: string;
  name: string;
  dir: string;
  size: number;
  label: string;
  isDirectory: boolean;
}
function highlightMatch(text: string, query: string) {
  if (!query) return text;
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="ext-file-match">{text.slice(idx, idx + query.length)}</mark>
      {text.slice(idx + query.length)}
    </>
  );
}
interface Cursor {
  text: string;
  start: number;
  end: number;
  focused: boolean;
  disabled: boolean;
}
const emptyCursor: Cursor = { text: '', start: 0, end: 0, focused: false, disabled: false };
const launchedSlash: CompletionTrigger = { start: 0, end: 0, symbol: '/', query: '', word: '' };
function scopeExtensions(items: Extension[], agent?: AgentSessionInfo): Extension[] {
  if (!agent) return items;
  return items.flatMap((item): Extension[] => {
    if (
      item.kind === 'skill' &&
      agent.skills.some((ref) => ref.id === item.id && ref.version === item.version)
    )
      return [item];
    if (item.kind !== 'mcp') return [];
    const ref = agent.mcp.find((ref) => ref.id === item.id && ref.version === item.version);
    return ref
      ? [
          {
            ...item,
            allowedTools: item.allowedTools.filter((tool) => ref.tools.includes(tool.name)),
          },
        ]
      : [];
  });
}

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
  onDismissPlan,
  planDisabled,
  onUpload,
  uploadUnavailableHint,
  onContext,
  onSkills,
  slashOnly = false,
  skillsAllowed = true,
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
  const leadingInlineSlash = inlineTrigger?.symbol === '/' && !cursor.text.slice(0, inlineTrigger.start).trim();
  const trigger = launched ? launchedSlash : planArgument && !leadingInlineSlash ? null : inlineTrigger;
  const cursorKey = (text: string, start: number, end: number) =>
    JSON.stringify([projectId, skillScope.sessionId, skillScope.mode, text, start, end]);
  const completionKey = cursorKey(cursor.text, cursor.start, cursor.end);
  const active = Boolean(
    projectId && !composing && (launched || (cursor.focused && !cursor.disabled && dismissed !== completionKey)),
  );
  const isSlash = trigger?.symbol === '/';
  const catalogAllowed = !(launched && planArgument);
  const preview = useSkillInheritance(skillScope, active && isSlash && skillsAllowed && catalogAllowed);
  const leadingSlash = isSlash && (launched || leadingInlineSlash);
  const skillItems = leadingSlash && skillsAllowed && preview.isSuccess ? completionSkills(preview.data.items) : [];
  const shortcuts = leadingSlash ? [
    ...(onUpload || (launched && uploadUnavailableHint) ? [{ id: 'file', name: chat('composer.upload'), description: uploadUnavailableHint ?? chat('composer.uploadHint'), icon: Paperclip, choose: onUpload, disabled: !onUpload }] : []),
    ...(onContext ? [{ id: 'context', name: chat('context.title'), description: chat('composer.contextHint'), icon: Folder, choose: onContext, disabled: false }] : []),
    ...(onSkills ? [{ id: 'session-skills', name: t('inheritance.sessionTitle'), description: t('inheritance.sessionDescription'), icon: Settings2, choose: onSkills, disabled: false }] : []),
    ...(onPlan ? [{ id: 'plan', name: chat('commands.planShort'), description: chat('commands.planShortHelp'), icon: ClipboardList, choose: onPlan, disabled: planDisabled }] : []),
  ].filter(({ id, name }) => `${id} ${name}`.toLocaleLowerCase().includes(trigger.query)) : [];
  const rows = !trigger || trigger.symbol === '@' || !catalogAllowed ? [] : choices(
    isSlash ? [...items.filter(({ kind }) => !slashOnly && kind === 'command'), ...skillItems] : items,
    trigger,
    cursor.text,
    selectionMode,
  ).filter(({ item }) => !isSlash || !shortcuts.some(({ id }) => id === item.name))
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
  const previewLoading = catalogAllowed && skillsAllowed && isSlash && (preview.isPending || preview.isFetching);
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
    const reference = token && editor?.getReferences().some(({ start, end }) => start <= token.start && end >= token.end);
    const next: Cursor = input && snapshot && token && !reference && (!slashOnly || token.symbol === '/') ? {
      ...snapshot,
      focused: input.ownerDocument.activeElement === input,
      disabled: !input.isContentEditable,
    } : emptyCursor;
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
      ? liveToken?.symbol === '/' && !text.slice(0, liveToken.start).trim() ? liveToken : launchedSlash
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
      if (next.extensionSelections !== draft.extensionSelections) onChange({ extensionSelections: next.extensionSelections });
    };
    if (token.symbol === '@') {
      const fileRow = fileRows[choiceIndex];
      if (!fileRow) {
        sync();
        return;
      }
      if (fileRow.isDirectory) applyChoice(chooseDirectory(liveDraft, token, fileRow), undefined, true);
      else {
        const next = chooseFile(liveDraft, token, fileRow);
        applyChoice(next, { kind: 'file', text: next.draft.text.slice(token.start, next.caret - 1) });
      }
      return;
    }
    const shortcut = shortcuts[choiceIndex];
    if (shortcut) {
      if (shortcut.disabled) return;
      if (!launched && shortcut.id !== 'plan' && !editor.replaceSpan(token.start, token.end, '')) return;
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
        return completionSkills(cached).find(({ id }) => id === row.item.id);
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
      if (editor.replaceSpan(token.start, token.end, `${literal} `, { kind: latest.kind, text: literal, id: latest.id, version: latest.version }) && launched) closeLauncher?.();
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
    setDismissed((key) => key === completionKey ? key : '');
  }, [completionKey]);
  useLayoutEffect(() => { setIndex(0); }, [trigger?.word, trigger?.query, launched]);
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
    const anchor = isSlash ? input.closest('.composer-box') ?? input : input;
    function positionMenu() {
      const rect = anchor.getBoundingClientRect();
      const viewport = window.visualViewport;
      const leftEdge = viewport?.offsetLeft ?? 0;
      const topEdge = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const menuWidth = Math.max(0, Math.min(isSlash ? rect.width : Math.min(Math.max(rect.width, 320), 520), width - 32));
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
      if (!(target instanceof Node) || menuRef.current?.contains(target) || launcherRef?.current?.contains(target)) return;
      if (!input.contains(target)) setDismissed(completionKey);
      if (launched) closeLauncher?.();
    };
    const dismissOnBlur = () => { if (launched) closeLauncher?.(); };
    document.addEventListener('pointerdown', dismissOutside, true);
    input.addEventListener('blur', dismissOnBlur);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true);
      input.removeEventListener('blur', dismissOnBlur);
    };
  }, [closeLauncher, completionKey, input, launched, launcherRef, open]);
  const byId = new Map(items.map((item) => [item.id, item]));
  const pickerSelections = draft.extensionSelections?.filter(({ id }) => !sessionSkillIds.has(id));
  return (
    <>
      {pickerSelections?.length ? (
        <div className="ext-chips" aria-label={t('picker.selectedLabel')}>
          {pickerSelections.map((selection) => {
            const item = byId.get(selection.id);
            const reason =
              selection.tools || item?.kind === 'mcp'
                ? selectionReason(item, selection, selectionMode, query.data !== undefined)
                : preview.isSuccess && !preview.isFetching
                  ? t('picker.unavailable')
                  : '';
            return (
              <span
                key={selection.id}
                className={`ext-chip ${reason ? 'ext-chip-unavailable' : ''}`}
                title={
                  reason ||
                  (item?.kind === 'skill'
                    ? t('picker.skillHint')
                    : selection.tools?.join(', ') || item?.description)
                }
              >
                <span aria-hidden="true">
                  <ExtensionKindIcon kind={item?.kind} />
                </span>
                <span>
                  {item?.name || selection.id}
                  {selection.tools?.length
                    ? t('picker.toolsCount', { count: selection.tools.length })
                    : ''}
                  {reason ? <small>{reason}</small> : null}
                </span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('picker.removeLabel', { name: item?.name || selection.id })}
                  onClick={() => {
                    onChange({
                      extensionSelections: draft.extensionSelections?.filter(
                        (value) => value.id !== selection.id,
                      ),
                    });
                    editor?.focus();
                  }}
                >
                  <X data-icon="inline-start" aria-hidden="true" />
                </Button>
              </span>
            );
          })}
        </div>
      ) : null}
      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menuRef}
              className={isSlash ? 'ext-completion ext-completion-slash' : 'ext-completion'}
              style={position}
              onPointerDown={(event) => {
                if (event.button === 0) event.preventDefault();
              }}
            >
              {!isSlash && <div className="ext-completion-head">
                <strong>
                  {trigger?.symbol === '@'
                    ? t('picker.filesHeading')
                    : trigger?.symbol === '/'
                      ? t('picker.heading')
                      : t('common.mcpTools')}
                </strong>
                <span>
                  {trigger?.symbol === '#' && !agent
                    ? t('picker.mcpScope')
                    : t('common.currentProject')}
                </span>
              </div>}
              <div
                id={`${id}-list`}
                className="ext-completion-list"
                role="listbox"
                aria-label={
                  trigger?.symbol === '@'
                    ? t('picker.chooseFile')
                    : trigger?.symbol === '/'
                      ? t('picker.chooseCommand')
                      : t('picker.chooseMcp')
                }
              >
                {shortcuts.length > 0 && (
                  <div role="group" aria-label={chat('commands.addGroup')}>
                    <div className="ext-slash-heading" aria-hidden="true">{chat('commands.addGroup')}</div>
                    {shortcuts.map((shortcut, rowIndex) => (
                      <button key={shortcut.id} type="button" role="option" tabIndex={-1}
                        id={`${id}-option-${rowIndex}`} data-option-index={rowIndex}
                        aria-selected={selectedIndex === rowIndex} aria-disabled={shortcut.disabled || undefined}
                        onPointerMove={() => setIndex(rowIndex)} onClick={() => choose(rowIndex)}>
                        <span className="ext-option-mark" aria-hidden="true"><shortcut.icon /></span>
                        <span className="ext-slash-title"><strong>{shortcut.name}</strong><code>/{shortcut.id}</code></span>
                        <small className="ext-slash-description">{shortcut.description}</small>
                      </button>
                    ))}
                  </div>
                )}
                {isFile ? (
                  fileRows.length ? (
                    fileRows.map((file, rowIndex) => {
                      const queryLastSlash = trigger.query.lastIndexOf('/');
                      const nameQuery =
                        queryLastSlash >= 0
                          ? trigger.query.slice(queryLastSlash + 1)
                          : trigger.query;
                      return (
                        <button
                          key={`${file.isDirectory ? 'dir' : 'file'}:${file.path}`}
                          type="button"
                          role="option"
                          tabIndex={-1}
                          id={`${id}-option-${rowIndex}`}
                          data-option-index={rowIndex}
                          aria-selected={selectedIndex === rowIndex}
                          onPointerMove={() => setIndex(rowIndex)}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            choose(rowIndex);
                          }}
                        >
                          <span className="ext-option-mark" aria-hidden="true">
                            {file.isDirectory ? (
                              <Folder className="size-4 shrink-0 text-muted-foreground" />
                            ) : (
                              <File className="size-4 shrink-0 text-muted-foreground" />
                            )}
                          </span>
                          <span className="ext-option-copy">
                            <strong className="ext-file-name">
                              {highlightMatch(file.name + (file.isDirectory ? '/' : ''), nameQuery)}
                            </strong>
                            {file.dir ? (
                              <small className="ext-file-dir">
                                {highlightMatch(file.dir, nameQuery || trigger.query)}
                              </small>
                            ) : null}
                          </span>
                          <span className="ext-option-kind">
                            {file.isDirectory ? (
                              <ChevronRight
                                className="size-3.5 text-muted-foreground"
                                aria-hidden="true"
                              />
                            ) : file.size > 0 ? (
                              <span className="ext-file-size">{formatBytes(file.size)}</span>
                            ) : null}
                          </span>
                        </button>
                      );
                    })
                  ) : (
                    <div className="ext-completion-empty" role="status">
                      {fileSearch.isError ? (
                        <>
                          {messageOf(fileSearch.error)}{' '}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void fileSearch.refetch()}
                          >
                            {t('common.reload')}
                          </Button>
                        </>
                      ) : fileSearch.isPending ? (
                        t('extensions.loading')
                      ) : (
                        t('picker.noFiles')
                      )}
                    </div>
                  )
                ) : rows.length ? (
                  rows.map((row, rowIndex) => {
                    const optionIndex = rowIndex + shortcuts.length;
                    return <Fragment key={`${row.skillSource ?? row.item.kind}:${row.item.id}:${row.label}`}>
                      {isSlash && rows[rowIndex - 1]?.item.kind !== row.item.kind && (
                        <div className="ext-slash-heading" role="presentation">{row.item.kind === 'command' ? chat('commands.commandGroup') : row.kind}</div>
                      )}
                    <button
                      type="button"
                      role="option"
                      tabIndex={-1}
                      id={`${id}-option-${optionIndex}`}
                      data-option-index={optionIndex}
                      aria-selected={selectedIndex === optionIndex}
                      onPointerMove={() => setIndex(optionIndex)}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        choose(optionIndex);
                      }}
                    >
                      <span className="ext-option-mark" aria-hidden="true">
                        <ExtensionKindIcon kind={row.item.kind} />
                      </span>
                      {isSlash ? <>
                        <span className="ext-slash-title"><strong>{row.item.name}</strong><code>{row.label}</code></span>
                        {row.skillSource && 'effective' in row.item && <small className="ext-slash-source">
                          {row.item.library === 'global' ? chat('commands.globalSkill') : row.item.library === 'legacy' ? chat('commands.legacySkill') : t(skillSources[row.skillSource])}
                        </small>}
                        <small className="ext-slash-description" title={row.description}>{row.description}</small>
                      </> : <span className="ext-option-copy">
                        <strong>{row.label}</strong>
                        <small>
                          {row.skillSource ? t(skillSources[row.skillSource]) : null}
                          {row.skillSource && row.description ? ' · ' : null}
                          {row.description || (!row.skillSource && row.kind)}
                        </small>
                      </span>}
                      {isSlash || row.skillSource ? null : (
                        <span className="ext-option-kind">
                          {row.item.kind === 'mcp' && row.item.projectId !== projectId
                            ? t('picker.sharedApproval')
                            : row.kind}
                        </span>
                      )}
                    </button>
                    </Fragment>;
                  })
                ) : null}
                {!isFile && (previewError || (catalogAllowed && isSlash && query.isError)) ? (
                  <div className="ext-completion-empty" role="status">
                    {previewError ? t('inheritance.loadFailed') : messageOf(query.error)}{' '}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        if (previewError) void preview.refetch();
                        if (query.isError) void invalidatePickers();
                      }}
                    >
                      {t('common.reload')}
                    </Button>
                  </div>
                ) : !isFile && !activeCount ? (
                  <div className="ext-completion-empty" role="status">
                    {query.isError ? (
                      <>
                        {messageOf(query.error)}{' '}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void invalidatePickers()}
                        >
                          {t('common.reload')}
                        </Button>
                      </>
                    ) : previewLoading || pickerLoading ? (
                      t('extensions.loading')
                    ) : trigger?.symbol === '#' ? (
                      t('picker.noTools')
                    ) : (
                      t('picker.noCommands')
                    )}
                  </div>
                ) : null}
              </div>
              {!isSlash && <div className="ext-completion-footer">
                <span>{t('picker.selectHint')}</span>
                <span>{t('picker.confirmHint')}</span>
                <span>{t('picker.closeHint')}</span>
              </div>}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

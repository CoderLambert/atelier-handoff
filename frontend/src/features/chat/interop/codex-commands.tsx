/**
 * @file 为已绑定的 Codex 会话提供斜杠命令与原生技能补全。
 * @implementation 独立命令只更新模式或创建分支，带正文提交保存模式并保留历史前缀，分支失败保留输入。
 * @updated 2027-01-01T23:22:35+08:00
 */
import {
  useState,
  useId,
  useLayoutEffect,
  useImperativeHandle,
  useRef,
  useSyncExternalStore,
  type Ref,
  type KeyboardEvent,
} from 'react';
import { CodexCommandStatus, type Usage } from './codex-command-status';
import { ApiError } from '@/api/client';
import { useCodexAction } from '@/use-query/interop/use-codex-action';
import { useCodexCommands } from '@/use-query/interop/use-codex-commands';
import { useUiTranslation } from '@/i18n';
import { Button } from '@components/ui/button';
import type { ComposerEditorHandle } from '../editor';
import type { ComposerProps } from '../composer/capabilities';

export interface CodexHandle {
  key: (event: KeyboardEvent<HTMLDivElement>) => boolean;
  submit: (text: string, ready: boolean) => boolean;
}
const commands = ['side', 'btw', 'fork', 'usage', 'plan', 'default'] as const;
const noop = () => () => {};
const sideErrors: Record<string, 'sidePaneNoHistory' | 'sidePaneBusy' | 'sidePaneAccess'> = {
  CODEX_SIDE_NO_HISTORY: 'sidePaneNoHistory',
  CODEX_SIDE_BUSY: 'sidePaneBusy',
  CODEX_SIDE_CONFIRM: 'sidePaneAccess',
};
export function CodexCommands({
  ref,
  props,
  input,
  disabled,
  composing,
}: {
  ref: Ref<CodexHandle>;
  props: ComposerProps;
  input: ComposerEditorHandle | null;
  disabled: boolean;
  composing: boolean;
}) {
  const { t } = useUiTranslation('interop');
  const { getDraft, onDraftChange, snapshot, onOpenSession, onOpenCodexSide } = props;
  const text = useSyncExternalStore(props.subscribeDraft ?? noop, () => getDraft().text);
  const [hidden, hide] = useState('');
  const [cursor, setCursor] = useState({ text: '', index: 0 });
  const [usage, setUsage] = useState<Usage>();
  const [error, setError] = useState('');
  const id = useId();
  const mounted = useRef(false);
  const lock = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const trailingSkill = /(?:^|\s)(\$[-\w.:]*)$/u.exec(text)?.[1];
  const prefix = trailingSkill ? text.slice(0, -trailingSkill.length) : '';
  const query = trailingSkill ?? text.trimStart();
  const open = !disabled && !composing && hidden !== text && /^[/$]\S*$/u.test(query);
  const catalog = useCodexCommands(snapshot.session.id, open);
  const action = useCodexAction(snapshot.session.id, snapshot.session.projectId ?? '');
  const word = query.trimEnd().slice(1).toLowerCase();
  const rows = [
    ...(query.startsWith('/')
      ? commands
          .filter((name) => {
            if (name === 'side' || name === 'btw') return !!onOpenCodexSide;
            return name !== 'fork' || !!onOpenSession;
          })
          .map((name) => ({
            label: '/' + name,
            description: t(name === 'side' || name === 'btw' ? 'sidePaneCommand' : name),
          }))
      : []),
    ...(open ? (catalog.data?.skills ?? []) : []).map((skill) => ({
      label: '$' + skill.name,
      description: skill.description,
    })),
  ].filter((item) => item.label.slice(1).toLowerCase().includes(word));
  const index = cursor.text === text && cursor.index < rows.length ? cursor.index : 0;
  useLayoutEffect(() => {
    if (open) document.getElementById(id + '-' + index)?.scrollIntoView({ block: 'nearest' });
  }, [index, open, id]);
  useLayoutEffect(() => {
    hide('');
    setError('');
    if (text) setUsage(undefined);
  }, [text]);
  function replace(value: string, focus = true) {
    onDraftChange((previous) => ({ ...previous, text: value, composerReferences: undefined }));
    input?.setText(value, { start: value.length, end: value.length }, []);
    if (focus) input?.focus();
  }
  function execute(
    kind: 'usage' | 'fork',
    {
      side = false,
      question,
      fromMenu = false,
    }: { side?: boolean; question?: string; fromMenu?: boolean } = {},
  ) {
    if (lock.current || disabled) return;
    if (kind === 'fork' && !(side ? onOpenCodexSide : onOpenSession)) {
      setError(t('actionFailed'));
      return;
    }
    lock.current = true;
    if (fromMenu) replace('', !side);
    else hide(text);
    setError('');
    setUsage(undefined);
    action.mutate(kind === 'usage' ? { action: kind } : { action: kind, side, question }, {
      onSuccess(result) {
        if (!mounted.current) return;
        if (result.kind === 'fork' && side) {
          if (!onOpenCodexSide?.(result.id, result.draft, question)) {
            setError(t('sidePaneBusy'));
            return;
          }
        }
        if (!fromMenu && getDraft().text === text) replace('', !side);
        if (result.kind === 'fork' && !side) onOpenSession?.(result.id);
        if (result.kind === 'usage') setUsage(result.data);
      },
      onError(failure) {
        const code = failure instanceof ApiError ? failure.code : undefined;
        setError(
          t(
            (code && Object.hasOwn(sideErrors, code) ? sideErrors[code] : undefined) ??
              (side ? 'sidePaneFailed' : kind === 'fork' ? 'branchFailed' : 'actionFailed'),
          ),
        );
      },
      onSettled() {
        lock.current = false;
      },
    });
  }
  function mode(codexMode: 'plan' | 'default', clear: boolean) {
    onDraftChange((previous) => ({
      ...previous,
      codexMode,
      ...(clear ? { text: '', composerReferences: undefined } : {}),
    }));
    if (clear) {
      input?.setText('', undefined, []);
      input?.focus();
    }
  }
  function choose(label: string, complete = false, fromMenu = true) {
    if (lock.current || disabled || getDraft().text !== text) return;
    if (complete) replace(prefix + label + ' ');
    else if (label === '/plan' || label === '/default')
      mode(label === '/plan' ? 'plan' : 'default', true);
    else if (label === '/side' || label === '/btw') execute('fork', { side: true, fromMenu });
    else if (label === '/usage' || label === '/fork')
      execute(label === '/usage' ? 'usage' : 'fork', { fromMenu });
    else replace(prefix + label + ' ');
  }
  useImperativeHandle(ref, () => ({
    key(event) {
      if (!open || event.metaKey || event.shiftKey || event.ctrlKey || event.altKey) return false;
      const key = event.key;
      if (key === 'Escape') hide(text);
      else if (rows.length && (key === 'ArrowUp' || key === 'ArrowDown'))
        setCursor({
          text,
          index: (index + (key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length,
        });
      else if (rows[index] && (key === 'Enter' || key === 'Tab')) {
        if (!event.repeat) choose(rows[index].label, key === 'Tab');
      } else return false;
      event.preventDefault();
      event.stopPropagation();
      return true;
    },
    submit(value, ready) {
      const line = value.trimStart();
      if (lock.current) return true;
      if (!line.startsWith('/') && !line.startsWith('$')) return false;
      if (!ready || disabled || value !== getDraft().text) return true;
      const command = /^\/(plan|default)\s+\S/u.exec(line);
      if (command) {
        mode(command[1] === 'plan' ? 'plan' : 'default', false);
        return false;
      }
      if (/^\$\S+\s/u.test(line)) return false;
      const match = /^\/(side|btw)\s+([\s\S]+)$/u.exec(line);
      if (match?.[2]?.trim()) {
        execute('fork', { side: true, question: match[2].trim() });
        return true;
      }
      const row = rows.find((item) => item.label === line.trim());
      if (row) choose(row.label, false, false);
      else setError(t('unknownCommand'));
      return true;
    },
  }));
  return (
    <>
      <CodexCommandStatus
        props={props}
        usage={usage}
        dismiss={() => setUsage(undefined)}
        disabled={disabled || action.isPending}
        setDefault={() => mode('default', false)}
        sideInput={/^\s*\/(side|btw)\s/u.test(text)}
      />
      {open && (
        <div className="mx-auto mb-2 flex max-h-64 max-w-(--chat-content-max-width) flex-col gap-1 overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground">
          <div
            role="listbox"
            aria-label={t('codexCommands')}
            aria-activedescendant={rows.length ? id + '-' + index : undefined}
          >
            {rows.map((item, i) => (
              <Button
                key={item.label}
                id={id + '-' + i}
                variant={i === index ? 'secondary' : 'ghost'}
                size="sm"
                className="flex w-full justify-start gap-3"
                role="option"
                aria-selected={i === index}
                tabIndex={-1}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => choose(item.label)}
              >
                <span className="shrink-0">{item.label}</span>
                <span className="truncate text-muted-foreground">{item.description}</span>
              </Button>
            ))}
          </div>
          {catalog.isError ? (
            <p role="alert">{t('skillsError')}</p>
          ) : catalog.isFetching ? (
            <p role="status">{t('skillsLoading')}</p>
          ) : (
            !rows.length && <p role="status">{t('unknownCommand')}</p>
          )}
        </div>
      )}
      {error && (
        <p
          role="alert"
          className="mx-auto mb-2 max-w-(--chat-content-max-width) text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {action.isPending && (
        <p
          role="status"
          className="mx-auto mb-2 max-h-40 max-w-(--chat-content-max-width) overflow-auto text-sm whitespace-pre-wrap"
        >
          {t('actionPending')}
        </p>
      )}
    </>
  );
}

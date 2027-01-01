/**
 * @file 确认项目原生角色的描述修改或撤回。
 * @implementation 按目录版本读取文件快照，使用同一纯函数无损替换描述，提交失败保留输入。
 * @updated 2027-01-02T01:20:33+08:00
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button } from '@components/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@components/ui/field';
import { Textarea } from '@components/ui/textarea';
import { useUiTranslation } from '@/i18n';
import { useNativeAgentSource } from '@/use-query/subagents/use-native-agent-source';
import { useUpdateNativeDescription } from '@/use-query/subagents/use-update-native-description';
import { useWithdrawNativeAgent } from '@/use-query/subagents/use-withdraw-native-agent';
import { readSubagentDescription, replaceSubagentDescription } from '@shared/subagents/description';
import { subagentMarkdownLimit } from '@shared/subagents/manage';
import type { SubagentCatalogItem } from '@shared/subagents/schema';
import { AgentDialog } from './components';

export function NativeManageDialog({
  projectId,
  item,
  action,
  onClose,
  onSaved,
  returnFocus,
}: {
  projectId: string;
  item: SubagentCatalogItem;
  action: 'update' | 'withdraw';
  onClose: () => void;
  onSaved: (message: string) => void;
  returnFocus: (event: Event) => void;
}) {
  const { t } = useUiTranslation('extensions');
  const field = useId();
  const [draft, setDraft] = useState<string>();
  const [invalid, setInvalid] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const source = useNativeAgentSource(projectId, item.id, item.version);
  const update = useUpdateNativeDescription(projectId);
  const withdraw = useWithdrawNativeAgent(projectId);
  const editing = action === 'update';
  const operation = editing ? update : withdraw;
  const { isPending: busy, isError: failed } = operation;
  const markdown = source.data?.markdown;
  const original = useMemo(() => {
    if (!editing || !markdown) return undefined;
    try {
      return readSubagentDescription(markdown);
    } catch {
      return undefined;
    }
  }, [editing, markdown]);
  const value = draft ?? original ?? '';
  const unavailable =
    source.isSuccess &&
    (editing
      ? original === undefined
      : !source.data.withdrawal || source.data.withdrawal === 'none');
  const canConfirm =
    !busy &&
    !failed &&
    !invalid &&
    !unavailable &&
    Boolean(source.data?.version) &&
    (!editing || (Boolean(value.trim()) && value !== original));

  async function confirm() {
    if (!canConfirm || request.current || !source.data?.version) return;
    const controller = new AbortController();
    request.current = controller;
    const input = { id: item.id, version: source.data.version, signal: controller.signal };
    try {
      if (editing) {
        let edited: string;
        try {
          edited = replaceSubagentDescription(source.data.markdown, value);
          if (new TextEncoder().encode(edited).length > subagentMarkdownLimit) {
            setInvalid(true);
            return;
          }
        } catch {
          setInvalid(true);
          return;
        }
        await update.mutateAsync({ ...input, markdown: edited });
      } else {
        await withdraw.mutateAsync(input);
      }
      if (controller.signal.aborted) return;
      onSaved(
        t(editing ? 'agents.nativeDescriptionSaved' : 'agents.nativeWithdrawn', {
          target: item.location,
        }),
      );
      onClose();
    } catch {
      // Keep the original snapshot and draft available after a failed write.
    } finally {
      request.current = null;
    }
  }

  const cancel = () => {
    if (!request.current) onClose();
  };
  return (
    <AgentDialog
      title={t(editing ? 'agents.nativeEditDescription' : 'agents.nativeWithdraw')}
      description={t(editing ? 'agents.nativeEditTarget' : 'agents.nativeWithdrawTarget', {
        target: item.location,
      })}
      busy={busy}
      onClose={cancel}
      onCloseAutoFocus={returnFocus}
    >
      {source.isPending ? <p role="status">{t('agents.nativeReading')}</p> : null}
      {source.isError ? <FieldError>{t('agents.nativeReadFailed')}</FieldError> : null}
      {unavailable ? (
        <FieldError>
          {t(editing ? 'agents.nativeEditUnavailable' : 'agents.nativeWithdrawUnavailable')}
        </FieldError>
      ) : null}
      {editing && original !== undefined ? (
        <div className="grid min-w-0 gap-4">
          <div className="min-w-0 rounded-lg border border-border p-3">
            <p className="text-sm font-medium">{t('agents.nativeCurrentDescription')}</p>
            <p className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap text-sm text-muted-foreground [overflow-wrap:anywhere]">
              {original}
            </p>
          </div>
          <Field>
            <FieldLabel htmlFor={field}>{t('agents.nativeNewDescription')}</FieldLabel>
            <Textarea
              id={field}
              rows={4}
              value={value}
              disabled={busy}
              aria-invalid={invalid}
              onChange={(event) => {
                setDraft(event.target.value);
                setInvalid(false);
              }}
            />
            {invalid ? <FieldError>{t('agents.nativeDescriptionInvalid')}</FieldError> : null}
          </Field>
        </div>
      ) : null}
      {!editing && source.isSuccess && !unavailable ? (
        <FieldDescription>
          {t(
            source.data.withdrawal === 'remove'
              ? 'agents.nativeWithdrawCreation'
              : 'agents.nativeWithdrawEdit',
          )}
        </FieldDescription>
      ) : null}
      {failed ? (
        <FieldError>
          {t(editing ? 'agents.nativeUpdateFailed' : 'agents.nativeWithdrawFailed')}
        </FieldError>
      ) : null}
      <footer className="agent-dialog-actions">
        <Button type="button" variant="secondary" disabled={busy} onClick={cancel}>
          {t('common.cancel')}
        </Button>
        <Button
          type="button"
          variant={editing ? 'default' : 'destructive'}
          disabled={!canConfirm}
          onClick={() => void confirm()}
        >
          {t(editing ? 'agents.nativeConfirmDescription' : 'agents.nativeConfirmWithdraw')}
        </Button>
      </footer>
    </AgentDialog>
  );
}

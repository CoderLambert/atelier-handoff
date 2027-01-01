/**
 * @file 让用户选择粘贴或从当前项目某个主会话导入草稿。
 * @implementation 仅显式选择会话后读取快照，不检索聊天正文，不触发预览、保存或模型调用。
 * @updated 2027-01-01T01:00:00+08:00
 */
import { useState } from 'react';
import { Button } from '@components/ui/button';
import { Field, FieldLabel, FieldError, FieldDescription } from '@components/ui/field';
import { Textarea } from '@components/ui/textarea';
import { useUiTranslation } from '@/i18n';
import { useBootstrap } from '@/use-query/workspace/use-bootstrap';
import { useSessionSnapshot } from '@/use-query/sessions/use-session-snapshot';
import { parseChatDraft, savedDrafts } from './native-draft-model';

export function NativeChatImport({
  projectId,
  text,
  onText,
  onLoad,
}: {
  projectId: string;
  text: string;
  onText: (text: string) => void;
  onLoad: (draft: NonNullable<ReturnType<typeof parseChatDraft>>) => void;
}) {
  const { t } = useUiTranslation('extensions');
  const bootstrap = useBootstrap();
  const [id, setId] = useState('');
  const [invalid, setInvalid] = useState(false);
  const sessions =
    bootstrap.data?.sessions.filter(
      (session) =>
        session.projectId === projectId &&
        !session.agentRevisionId &&
        session.origin !== 'schedule',
    ) ?? [];
  const active = sessions.find((session) => session.id === id);
  const snapshot = useSessionSnapshot(active?.id);
  const drafts = active ? savedDrafts(snapshot.data, projectId, active.id) : [];
  return (
    <div className="grid gap-4">
      <Field>
        <FieldLabel htmlFor="native-paste">{t('agents.nativePaste')}</FieldLabel>
        <Textarea
          id="native-paste"
          rows={6}
          spellCheck={false}
          value={text}
          onChange={(e) => {
            onText(e.target.value);
            setInvalid(false);
          }}
        />
        <FieldDescription>{t('agents.nativeImportHint')}</FieldDescription>
        {invalid ? <FieldError>{t('agents.nativeInvalidReceipt')}</FieldError> : null}
        <Button
          className="justify-self-start self-start"
          variant="secondary"
          disabled={!text.trim()}
          onClick={() => {
            const draft = parseChatDraft(text);
            if (draft) onLoad(draft);
            else setInvalid(true);
          }}
        >
          {t('agents.nativeLoad')}
        </Button>
      </Field>
      <div className="grid min-w-0 gap-2">
        <h3 className="font-medium">{t('agents.nativeSessions')}</h3>
        {bootstrap.isError ? (
          <FieldError>{t('agents.nativeSessionError')}</FieldError>
        ) : bootstrap.isPending ? (
          <p role="status">{t('agentEditor.reading')}</p>
        ) : sessions.length ? (
          <div className="grid max-h-36 min-w-0 gap-1 overflow-auto">
            {sessions.map((session) => (
              <Button
                key={session.id}
                size="sm"
                className="min-w-0 justify-start"
                aria-pressed={active === session}
                variant={active === session ? 'secondary' : 'ghost'}
                onClick={() => setId(session.id)}
              >
                <span className="truncate">{session.title || session.id}</span>
              </Button>
            ))}
          </div>
        ) : (
          <FieldDescription>{t('agents.nativeNoSessions')}</FieldDescription>
        )}
        {active ? (
          snapshot.isError ? (
            <FieldError>{t('agents.nativeSessionError')}</FieldError>
          ) : snapshot.isPending ? (
            <p role="status">{t('agentEditor.reading')}</p>
          ) : drafts.length ? (
            <div className="grid max-h-48 min-w-0 gap-1 overflow-auto">
              {drafts.map(({ id, at, draft }) => (
                <Button
                  variant="outline"
                  className="min-w-0 justify-start"
                  key={id}
                  onClick={() => onLoad(draft)}
                >
                  <span className="truncate">
                    {draft.file} · {at}
                  </span>
                </Button>
              ))}
            </div>
          ) : (
            <FieldDescription>{t('agents.nativeNoReceipts')}</FieldDescription>
          )
        ) : null}
      </div>
    </div>
  );
}

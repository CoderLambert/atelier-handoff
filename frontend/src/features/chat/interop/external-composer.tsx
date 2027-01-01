/**
 * @file 为外部引擎会话装载能力探测与输入守卫。
 * @implementation 只在已绑定外部引擎的会话中加载，失效或未确认的权限与模型及不支持的文本均禁止键盘和按钮发送。
 * @updated 2027-01-01T21:32:00+08:00
 */
import { useSyncExternalStore } from 'react';
import { textIssue } from '@shared/sessions/interop/text-policy';
import { formatMessageText } from '@shared/sessions/message-quotes';
import { useUiTranslation } from '@/i18n';
import { useEngines } from '@/use-query/interop/use-engines';
import { Composer, type ComposerProps } from '../composer/composer';
import { inspectActive, externalDraftAllowed } from './selection';

const idle = () => () => {};
export default function ExternalComposer(props: ComposerProps) {
  const { snapshot, draft } = props;
  const { session } = snapshot;
  const { t } = useUiTranslation('interop');
  const projectId = snapshot.project?.id ?? '';
  const archived = session.status === 'archived';
  const inspection = useEngines(projectId, session.id, !archived, session.engine ?? 'claude');
  const selected = inspectActive(
    inspection.data,
    projectId,
    session.id,
    session.engine ?? 'claude',
    snapshot.workspace?.id,
  );
  const engine = session.engine;
  const textOnly = engine === 'opencode' || engine === 'pi';
  const issue = useSyncExternalStore(
    textOnly && props.subscribeDraft ? props.subscribeDraft : idle,
    () => {
      if (!textOnly) return;
      const current = props.getDraft();
      return textIssue(engine, formatMessageText(current.text, current.messageQuotes));
    },
  );
  const allowed = !issue && !inspection.isError && externalDraftAllowed(selected, draft);
  const notice =
    allowed || archived
      ? props.modeNotice
      : t(
          inspection.isLoading
            ? 'busy'
            : inspection.isError || !selected?.available
              ? 'unavailable'
              : (issue ?? 'invalidDraft'),
        );
  return (
    <Composer
      {...props}
      quickEntry={inspection.isError ? undefined : selected}
      externalAllowed={allowed}
      modeNotice={notice}
    />
  );
}

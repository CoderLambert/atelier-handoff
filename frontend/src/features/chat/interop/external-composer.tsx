/**
 * @file 为外部引擎会话装载能力探测与输入守卫。
 * @implementation 只在已绑定外部引擎的会话中加载，失效或未确认的权限与模型均禁止键盘和按钮发送。
 * @updated 2027-01-01T09:44:43+08:00
 */
import { useUiTranslation } from '@/i18n';
import { useEngines } from '@/use-query/interop/use-engines';
import { Composer, type ComposerProps } from '../composer/composer';
import { inspectActive, externalDraftAllowed } from './selection';

export default function ExternalComposer(props: ComposerProps) {
  const { snapshot, draft } = props;
  const { session } = snapshot;
  const { t } = useUiTranslation('interop');
  const projectId = snapshot.project?.id ?? '';
  const archived = session.status === 'archived';
  const inspection = useEngines(projectId, session.id, !archived);
  const selected = inspectActive(
    inspection.data,
    projectId,
    session.id,
    session.engine ?? 'claude',
    snapshot.workspace?.id,
  );
  const allowed = !inspection.isError && externalDraftAllowed(selected, draft);
  const notice =
    allowed || archived
      ? props.modeNotice
      : t(
          inspection.isFetching
            ? 'busy'
            : inspection.isError || !selected?.available
              ? 'unavailable'
              : 'invalidDraft',
        );
  return <Composer {...props} externalAllowed={allowed} modeNotice={notice} />;
}

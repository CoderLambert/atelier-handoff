/**
 * @file 从会话顶栏打开当前轮次的执行详情。
 * @implementation 宽屏将真实计划、调用和文件差异挂载至工作区右栏，窄栏沿用锚点弹层。工具、审批与运行控制保持原有入口。
 * @updated 2027-01-01T02:14:35+08:00
 */
import {
  lazy,
  Suspense,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { ListChecks, X } from 'lucide-react';
import type { Snapshot } from '@/api/types';
import { useUiTranslation } from '@/i18n';
import { SessionExecutionHost } from '@components/session-controls/session-control-slot';
import { Button } from '@components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@components/ui/tabs';
import { AppTooltip } from '@components/ui/tooltip';
import { RunInspectorDialogs, StatusBadge, ToolDetail } from '@features/inspector';
import { findActiveRun } from '../composer/policy';
import { TaskPlan } from '../plan/task-plan';
import './execution-details.css';

const ExecutionFiles = lazy(() => import('./execution-files'));

interface SessionExecutionDetailsProps {
  snapshot: Snapshot;
  onTrace?: (id: string) => void;
  gitEnabled?: boolean;
}

export function SessionExecutionDetails(props: SessionExecutionDetailsProps) {
  return <ExecutionDetails key={props.snapshot.session.id} {...props} />;
}

function ExecutionDetails({ snapshot, onTrace, gitEnabled = false }: SessionExecutionDetailsProps) {
  const { t, locale } = useUiTranslation('chat');
  const { t: inspector } = useUiTranslation('inspector');
  const host = useContext(SessionExecutionHost);
  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const approvalTrigger = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('tasks');
  const [outputId, setOutputId] = useState<string>();
  const [permissionId, setPermissionId] = useState<string>();
  const run = findActiveRun(snapshot.runs) ?? snapshot.runs.at(-1);
  const work = useMemo(() => {
    if (!open || !run) return undefined;
    const inRun = (item: { sessionId: string; runId: string }) =>
      item.sessionId === snapshot.session.id && item.runId === run.id;
    const permissions = snapshot.permissions.filter(inRun);
    return {
      permissions,
      tools: snapshot.tools.filter(inRun),
      automaticallyApproved: new Set(
        permissions
          .filter(({ decisionSource }) => decisionSource === 'automatic')
          .map(({ toolCallId }) => toolCallId),
      ),
    };
  }, [open, run, snapshot.permissions, snapshot.tools, snapshot.session.id]);
  useLayoutEffect(() => {
    if (host && open) panelRef.current?.focus({ preventScroll: true });
  }, [host, open]);

  if (!run) return null;

  const steps = run.plan;
  const completed = steps.filter(({ status }) => status === 'completed').length;
  const countLabel = steps.length
    ? t('progress.planSummary', { completed, count: steps.length })
    : '';
  const numbers = new Intl.NumberFormat(locale);
  const currentPermissions = work?.permissions ?? [];
  const recentTools = work?.tools.slice(-6) ?? [];
  const outputTool = outputId ? work?.tools.find(({ id }) => id === outputId) : undefined;
  const permission = permissionId
    ? currentPermissions.find(({ id }) => id === permissionId)
    : undefined;
  const inspectorOpen = Boolean(outputTool || permission);

  function changeOpen(next: boolean) {
    if (!next) {
      setOutputId(undefined);
      setPermissionId(undefined);
      setTab('tasks');
      if (host) triggerRef.current?.focus({ preventScroll: true });
    }
    setOpen(next);
  }

  const content = (
    <>
      <div className="session-execution-heading">
        <ListChecks aria-hidden="true" />
        <h2 id={panelId + '-title'}>{t('execution.title')}</h2>
        <StatusBadge status={run.status} />
        <AppTooltip content={inspector('dialog.close')}>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={inspector('dialog.close')}
            onClick={() => changeOpen(false)}
          >
            <X aria-hidden="true" />
          </Button>
        </AppTooltip>
      </div>
      <Tabs value={tab} onValueChange={setTab} className="session-execution-tabs">
        <TabsList aria-label={t('execution.title')} className="session-execution-tab-list">
          <TabsTrigger value="tasks">{t('plan.label')}</TabsTrigger>
          <TabsTrigger value="files">{t('execution.files')}</TabsTrigger>
        </TabsList>
        <TabsContent value="tasks" className="session-execution-body">
          {steps.length ? (
            <>
              <progress max={steps.length} value={completed} aria-label={countLabel} />
              <TaskPlan steps={steps} embedded compact />
            </>
          ) : (
            <p className="session-execution-note">{t('execution.noTasks')}</p>
          )}
          <section className="session-execution-recent">
            <h3>{t('execution.recent')}</h3>
            {recentTools.length ? (
              <ul className="session-execution-list">
                {recentTools.map((tool) => (
                  <li key={tool.id}>
                    <ToolDetail
                      tool={tool}
                      variant="compact"
                      automaticallyApproved={Boolean(work?.automaticallyApproved.has(tool.id))}
                      onOutput={() => setOutputId(tool.id)}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="session-execution-note">{t('execution.noTools')}</p>
            )}
            {onTrace ? (
              <Button
                type="button"
                variant="link"
                size="xs"
                onClick={() => {
                  changeOpen(false);
                  onTrace(run.id);
                }}
              >
                {t('compactRun.viewTrace')}
              </Button>
            ) : null}
          </section>
        </TabsContent>
        <TabsContent value="files" className="session-execution-body">
          <Suspense fallback={<p role="status">{t('execution.loadingFiles')}</p>}>
            <ExecutionFiles
              key={run.id}
              snapshot={snapshot}
              permissions={currentPermissions}
              gitEnabled={gitEnabled}
              onPermission={(item) => {
                approvalTrigger.current =
                  document.activeElement instanceof HTMLElement ? document.activeElement : null;
                setPermissionId(item.id);
              }}
            />
          </Suspense>
        </TabsContent>
      </Tabs>
      <RunInspectorDialogs
        source={snapshot}
        outputTool={outputTool}
        permission={permission}
        outputFallback={<p role="status">{t('conversation.openingOutput')}</p>}
        approvalFallback={<p role="status">{t('conversation.openingApproval')}</p>}
        onCloseOutput={() => setOutputId(undefined)}
        onCloseApproval={() => {
          setPermissionId(undefined);
          window.requestAnimationFrame(() =>
            approvalTrigger.current?.focus({ preventScroll: true }),
          );
        }}
      />
    </>
  );

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <AppTooltip content={countLabel || t('execution.title')}>
        <PopoverTrigger
          asChild
          {...(host ? { 'aria-haspopup': false, 'aria-controls': open ? panelId : undefined } : {})}
        >
          <Button
            ref={triggerRef}
            type="button"
            size={steps.length ? 'xs' : 'icon-xs'}
            variant="ghost"
            className="session-execution-trigger"
            aria-label={
              countLabel ? t('execution.openWithPlan', { plan: countLabel }) : t('execution.title')
            }
          >
            <ListChecks aria-hidden="true" />
            {steps.length ? (
              <span className="session-execution-count" aria-hidden="true">
                {numbers.format(completed)}/{numbers.format(steps.length)}
              </span>
            ) : null}
          </Button>
        </PopoverTrigger>
      </AppTooltip>
      {open &&
        (host ? (
          createPortal(
            <aside
              id={panelId}
              ref={panelRef}
              tabIndex={-1}
              className="session-execution-details"
              data-layout="dock"
              aria-labelledby={panelId + '-title'}
              onKeyDown={(event) => {
                if (
                  event.key !== 'Escape' ||
                  event.defaultPrevented ||
                  inspectorOpen ||
                  !(event.target instanceof Node) ||
                  !event.currentTarget.contains(event.target)
                )
                  return;
                event.preventDefault();
                event.stopPropagation();
                changeOpen(false);
              }}
            >
              {content}
            </aside>,
            host,
          )
        ) : (
          <PopoverContent
            align="end"
            side="bottom"
            className="session-execution-details"
            data-layout="popover"
            aria-labelledby={panelId + '-title'}
            onInteractOutside={(event) => {
              if (inspectorOpen) event.preventDefault();
            }}
            onEscapeKeyDown={(event) => {
              if (inspectorOpen) event.preventDefault();
            }}
            onCloseAutoFocus={(event) => {
              if (panelRef.current) event.preventDefault();
            }}
          >
            {content}
          </PopoverContent>
        ))}
    </Popover>
  );
}

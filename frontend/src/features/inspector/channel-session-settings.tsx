/**
 * @file 在已配对账号中显示当前会话并编辑项目关联。
 * @implementation 展示当前会话和执行模式，按项目、智能体与宿主能力提供选项，用观察到的路由版本保存当前选择。
 * @updated 2026-11-29T04:09:58+08:00
 */
import { useId, useState } from 'react';
import {
  canConfigurePrivateTelegramMode,
  channelExecutionModeSchema,
  channelModeRequiresPrivateChat,
  type ChannelBinding,
  type ChannelExecutionMode,
  type ChannelSessionMapping,
  type ChannelSessionTarget,
  type DesktopChannelsBridge,
} from '@shared/channels/channels';
import type { Project, Session } from '@shared/types';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { useUiTranslation } from '@/i18n';
import { useChannelProjectSessions } from '@/use-query/channels/use-channel-project-sessions';
import { useSetChannelSession } from '@/use-query/channels/use-set-channel-session';
import { useSessionSnapshot } from '@/use-query/sessions/use-session-snapshot';

const newSession = 'new';
const assistantOption = 'assistant';
const projectOption = (id: string) => `project:${id}`;
const modeLabels = {
  readonly: 'mode.readonly',
  edit: 'mode.controlled',
  automatic: 'mode.automatic',
  native: 'mode.native',
} as const;

export function ChannelSessionSettings({
  binding,
  route,
  projects,
  sessions,
  bridge,
  disabled,
  nativeExecution,
}: {
  binding: ChannelBinding;
  route?: ChannelSessionMapping;
  projects: readonly Project[];
  sessions: readonly Session[];
  bridge: DesktopChannelsBridge;
  disabled: boolean;
  nativeExecution: boolean;
}) {
  const { t } = useUiTranslation('inspector');
  const chat = useUiTranslation('chat').t;
  const [open, setOpen] = useState(false);
  const project = projects.find((item) => item.id === route?.projectId);
  const session = sessions.find((item) => item.id === route?.atelierSessionId);
  const assistant = !route || route.targetKind === 'assistant';
  const unavailable = !project?.available || session?.status !== 'active';
  const scope = assistant
    ? t('settings.channelsSessionAssistant')
    : unavailable
      ? t('settings.channelsSessionUnavailable')
      : `${project.name} · ${session.title} · ${chat(modeLabels[route.executionMode])}`;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="min-w-0 break-words text-sm text-muted-foreground">{scope}</span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {t('settings.channelsSessionChange')}
      </Button>
      {open ? (
        <ChannelSessionDialog
          binding={binding}
          routeRevision={route?.routeRevision ?? null}
          executionMode={assistant || unavailable ? 'edit' : route.executionMode}
          projectId={assistant || unavailable ? null : project.id}
          sessionId={assistant || unavailable ? newSession : session.id}
          projects={projects}
          bridge={bridge}
          nativeExecution={nativeExecution}
          close={() => setOpen(false)}
        />
      ) : null}
    </div>
  );
}

function ChannelSessionDialog({
  binding,
  routeRevision,
  executionMode,
  projectId,
  sessionId,
  projects,
  bridge,
  nativeExecution,
  close,
}: {
  binding: ChannelBinding;
  routeRevision: string | null;
  executionMode: ChannelExecutionMode;
  projectId: string | null;
  sessionId: string;
  projects: readonly Project[];
  bridge: DesktopChannelsBridge;
  nativeExecution: boolean;
  close(): void;
}) {
  const { t } = useUiTranslation('inspector');
  const chat = useUiTranslation('chat').t;
  const [selectedProject, setProject] = useState(projectId);
  const [selectedSession, setSession] = useState(sessionId);
  const [requestedMode, setMode] = useState(executionMode);
  const [expectedRevision] = useState(routeRevision);
  const routeChanged = expectedRevision !== routeRevision;
  const projectControl = useId();
  const sessionControl = useId();
  const modeControl = useId();
  const mutation = useSetChannelSession(bridge);
  const assistant = selectedProject === null;
  const projectSessions = useChannelProjectSessions(selectedProject);
  const options = projectSessions.data ?? [];
  const currentSession = options.find(({ id }) => id === selectedSession);
  const agentSession = currentSession?.agentRevisionId ? currentSession : undefined;
  const scope = useSessionSnapshot(agentSession?.id);
  const readonlyAgent = scope.data?.agent?.mode === 'readonly';
  const selectedMode = readonlyAgent ? 'readonly' : requestedMode;
  const privateChat = canConfigurePrivateTelegramMode(binding.chatId);
  const modeDisabled = (mode: ChannelExecutionMode) =>
    (readonlyAgent && mode !== 'readonly') ||
    (channelModeRequiresPrivateChat(mode) && !privateChat) ||
    (mode === 'native' && (!nativeExecution || Boolean(agentSession)));
  const available =
    assistant ||
    (projects.some(({ id, available }) => id === selectedProject && available) &&
      (selectedSession === newSession || Boolean(currentSession)) &&
      (!agentSession || Boolean(scope.data)) &&
      !modeDisabled(selectedMode));
  function save() {
    const target: ChannelSessionTarget['target'] = assistant
      ? { kind: 'assistant' }
      : selectedSession === newSession
        ? { kind: 'project', projectId: selectedProject }
        : { kind: 'session', sessionId: selectedSession, projectId: selectedProject };
    mutation.mutate(
      {
        channel: binding.channel,
        chatId: binding.chatId,
        bindingId: binding.id,
        target,
        expectedRevision,
        executionMode: assistant ? undefined : selectedMode,
      },
      { onSuccess: close },
    );
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) close();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('settings.channelsSessionChange')}</DialogTitle>
          <DialogDescription>
            {t('settings.channelsSessionDescription', { account: binding.label })}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <label htmlFor={projectControl}>{t('settings.channelsSessionProject')}</label>
          <Select
            value={assistant ? assistantOption : projectOption(selectedProject)}
            disabled={mutation.isPending}
            onValueChange={(id) => {
              setProject(projects.find((project) => projectOption(project.id) === id)?.id ?? null);
              setSession(newSession);
              setMode('edit');
              mutation.reset();
            }}
          >
            <SelectTrigger id={projectControl} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectGroup>
                <SelectItem value={assistantOption}>
                  {t('settings.channelsSessionAssistant')}
                </SelectItem>
                {projects
                  .filter(({ available }) => available)
                  .map((project) => (
                    <SelectItem key={project.id} value={projectOption(project.id)}>
                      {project.name}
                    </SelectItem>
                  ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        {assistant ? null : (
          <div className="grid gap-2">
            <label htmlFor={sessionControl}>{t('settings.channelsSessionLabel')}</label>
            <Select
              value={selectedSession}
              disabled={mutation.isPending}
              onValueChange={(id) => {
                setSession(id);
                setMode('edit');
                mutation.reset();
              }}
            >
              <SelectTrigger id={sessionControl} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectGroup>
                  <SelectItem value={newSession}>{t('settings.channelsSessionCreate')}</SelectItem>
                  {options.map((session) => (
                    <SelectItem key={session.id} value={session.id}>
                      {session.title}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        )}
        {assistant ? null : (
          <div className="grid gap-2">
            <label htmlFor={modeControl}>{chat('mode.label')}</label>
            <Select
              value={selectedMode}
              disabled={mutation.isPending || readonlyAgent}
              onValueChange={(value) => {
                const next = channelExecutionModeSchema.safeParse(value);
                if (next.success) setMode(next.data);
                mutation.reset();
              }}
            >
              <SelectTrigger id={modeControl} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectGroup>
                  {channelExecutionModeSchema.options.map((mode) => (
                    <SelectItem key={mode} value={mode} disabled={modeDisabled(mode)}>
                      {chat(modeLabels[mode])}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            {readonlyAgent ? (
              <p className="text-sm text-muted-foreground">{chat('mode.agentReadonly')}</p>
            ) : null}
            {!privateChat ? (
              <p className="text-sm text-muted-foreground">
                {t('settings.channelsExecutionPrivate')}
              </p>
            ) : null}
            {selectedMode === 'native' ? (
              <p className="text-sm text-muted-foreground">
                {t('settings.channelsExecutionNative')}
              </p>
            ) : null}
          </div>
        )}
        {projectSessions.isError ? (
          <p className="text-sm text-destructive" role="alert">
            {t('settings.channelsSessionLoadFailed')}
          </p>
        ) : null}
        {mutation.isError || routeChanged ? (
          <p className="text-sm text-destructive" role="alert">
            {t(
              routeChanged
                ? 'settings.channelsSessionChanged'
                : 'settings.channelsSessionSaveFailed',
            )}
          </p>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={mutation.isPending} onClick={close}>
            {t('settings.channelsSessionCancel')}
          </Button>
          <Button
            type="button"
            disabled={!available || mutation.isPending || routeChanged}
            onClick={save}
          >
            {t('settings.channelsSessionSave')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

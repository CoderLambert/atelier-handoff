/**
 * @file 在已配对账号中显示当前会话并编辑项目关联。
 * @implementation 用现有项目和活动会话作选项，桌面用户保存后才变更聊天路由。
 * @updated 2026-11-29T12:00:00+08:00
 */
import { useId, useState } from 'react';
import {
  channelAssistantProjectId,
  type ChannelBinding,
  type ChannelSessionMapping,
  type ChannelSessionTarget,
  type DesktopChannelsBridge,
} from '@shared/channels';
import type { Project, Session } from '@shared/types';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useUiTranslation } from '@/i18n';
import { useSetChannelSession } from '@/use-query/channels/use-set-channel-session';

const newSession = 'new';

export function ChannelSessionSettings({
  binding,
  route,
  projects,
  sessions,
  bridge,
  disabled,
}: {
  binding: ChannelBinding;
  route?: ChannelSessionMapping;
  projects: readonly Project[];
  sessions: readonly Session[];
  bridge: DesktopChannelsBridge;
  disabled: boolean;
}) {
  const { t } = useUiTranslation('inspector');
  const [open, setOpen] = useState(false);
  const project = projects.find((item) => item.id === route?.projectId);
  const session = sessions.find((item) => item.id === route?.atelierSessionId);
  const assistant = !route || route.projectId === channelAssistantProjectId;
  const unavailable = !project?.available || session?.status !== 'active';
  const scope = assistant
    ? t('settings.channelsSessionAssistant')
    : unavailable
      ? t('settings.channelsSessionUnavailable')
      : `${project.name} · ${session.title}`;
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
          projectId={assistant || unavailable ? channelAssistantProjectId : project.id}
          sessionId={assistant || unavailable ? newSession : session.id}
          projects={projects}
          sessions={sessions}
          bridge={bridge}
          close={() => setOpen(false)}
        />
      ) : null}
    </div>
  );
}

function ChannelSessionDialog({
  binding,
  routeRevision,
  projectId,
  sessionId,
  projects,
  sessions,
  bridge,
  close,
}: {
  binding: ChannelBinding;
  routeRevision: string | null;
  projectId: string;
  sessionId: string;
  projects: readonly Project[];
  sessions: readonly Session[];
  bridge: DesktopChannelsBridge;
  close(): void;
}) {
  const { t } = useUiTranslation('inspector');
  const [selectedProject, setProject] = useState(projectId);
  const [selectedSession, setSession] = useState(sessionId);
  const [expectedRevision] = useState(routeRevision);
  const routeChanged = expectedRevision !== routeRevision;
  const projectControl = useId();
  const sessionControl = useId();
  const mutation = useSetChannelSession(bridge);
  const assistant = selectedProject === channelAssistantProjectId;
  const options = sessions.filter(
    ({ status, projectId }) => status === 'active' && projectId === selectedProject,
  );
  const available =
    assistant || projects.some(({ id, available }) => id === selectedProject && available);
  function save() {
    const target: ChannelSessionTarget['target'] = assistant
      ? { kind: 'assistant' }
      : selectedSession === newSession
        ? { kind: 'project', projectId: selectedProject }
        : { kind: 'session', sessionId: selectedSession };
    mutation.mutate(
      {
        channel: binding.channel,
        chatId: binding.chatId,
        bindingId: binding.id,
        target,
        expectedRevision,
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
            value={selectedProject}
            disabled={mutation.isPending}
            onValueChange={(id) => {
              setProject(id);
              setSession(newSession);
              mutation.reset();
            }}
          >
            <SelectTrigger id={projectControl} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectGroup>
                <SelectItem value={channelAssistantProjectId}>
                  {t('settings.channelsSessionAssistant')}
                </SelectItem>
                {projects
                  .filter(({ available }) => available)
                  .map((project) => (
                    <SelectItem key={project.id} value={project.id}>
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
              onValueChange={setSession}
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

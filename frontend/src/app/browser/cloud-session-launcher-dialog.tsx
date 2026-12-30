/**
 * @file 提供内置浏览器面板中的云端会话（Gemini Web）联调启动对话框。
 * @implementation 支持双语 i18n、WAI-ARIA radiogroup 分段选择、预填/自动发送模式与多分支任务列表，自动释放人工控制并调用后端一键批量启动接口。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useState } from 'react';
import { Copy, ExternalLink, Plus, Sparkles, Trash2 } from 'lucide-react';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@components/ui/dialog';
import { Input } from '@components/ui/input';
import { Textarea } from '@components/ui/textarea';
import type { DesktopBrowserBridge, DesktopBrowserState } from '@shared/desktop/browser';
import type { CloudSessionLaunchResultItem } from '@shared/desktop/cloud-sessions';
import { useUiTranslation } from '@/i18n';
import { useLaunchCloudSessions } from '@/use-query/browser/use-launch-cloud-sessions';
import { CLOUD_SESSION_STATUS_I18N_KEY } from './multi-slot-control-bar';
import { SegmentedRadioGroup } from './segmented-radio-group';
import { AppTooltip } from '@components/ui/tooltip';

interface DraftTask {
  readonly id: string;
  branchName: string;
  promptText: string;
}

const DEFAULT_ENTRY_URL = 'https://gemini.google.com/app';

export function CloudSessionLauncherDialog({
  projectId,
  state,
  bridge,
  defaultEntryUrl,
  onStatusChange,
}: {
  projectId: string;
  state?: DesktopBrowserState;
  bridge: DesktopBrowserBridge;
  defaultEntryUrl?: string;
  onStatusChange?: (message: string | null) => void;
}) {
  const { t } = useUiTranslation('browser');
  const [open, setOpen] = useState(false);
  const [entryUrl, setEntryUrl] = useState(defaultEntryUrl || DEFAULT_ENTRY_URL);
  const [sessionKind, setSessionKind] = useState<'task' | 'chat'>('task');
  const [mode, setMode] = useState<'prefill' | 'auto-send'>('prefill');
  const [tasks, setTasks] = useState<DraftTask[]>(() => [
    {
      id: 'task-1',
      branchName: 'feat/cloud-session-smoke',
      promptText: t('cloudSessions.defaultPrompt'),
    },
  ]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const launch = useLaunchCloudSessions();

  function statusLabel(status: CloudSessionLaunchResultItem['status']): string {
    return t(CLOUD_SESSION_STATUS_I18N_KEY[status]);
  }

  function updateTask(id: string, patch: Partial<Pick<DraftTask, 'branchName' | 'promptText'>>) {
    setTasks((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function addTask() {
    if (tasks.length >= 4) return;
    const nextNum = tasks.length + 1;
    setTasks((prev) => [
      ...prev,
      {
        id: `task-${Date.now()}-${nextNum}`,
        branchName: `feat/parallel-task-${nextNum}`,
        promptText: t('cloudSessions.defaultAddedPrompt', { index: nextNum }),
      },
    ]);
  }

  function removeTask(id: string) {
    setTasks((prev) => (prev.length > 1 ? prev.filter((item) => item.id !== id) : prev));
  }

  async function handleLaunch() {
    setLocalError(null);
    const validTasks = tasks
      .map((item) => ({
        branchName: item.branchName.trim(),
        promptText: item.promptText.trim(),
        entryUrl: entryUrl.trim() || DEFAULT_ENTRY_URL,
      }))
      .filter((item) => item.branchName && item.promptText);

    if (validTasks.length === 0) {
      setLocalError(t('cloudSessions.emptyError'));
      return;
    }

    try {
      setOpen(false);
      onStatusChange?.(t('cloudSessions.launchingStatus'));
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 250);
      });

      if (state?.control) {
        await bridge.command(projectId, 'release');
      }
      const response = await launch.mutateAsync({
        projectId,
        providerId: 'gemini-web',
        sessionKind,
        mode,
        staggerMs: 2_000,
        tasks: validTasks,
      });
      const summary = response.results
        .map((item) => `${item.branchName}: ${statusLabel(item.status)} (${item.message})`)
        .join(' | ');
      onStatusChange?.(summary || null);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setLocalError(message);
      onStatusChange?.(t('cloudSessions.launchFailed', { message }));
    }
  }

  async function handleSelectTab(tabId: string) {
    try {
      await bridge.command(projectId, 'select-tab', tabId);
      setOpen(false);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    }
  }

  async function handleCopyPrompt(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => setCopiedId((curr) => (curr === key ? null : curr)), 1500);
    } catch {
      setLocalError(t('cloudSessions.clipboardFailed'));
    }
  }

  const results = launch.data?.results ?? [];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <AppTooltip content={t('cloudSessions.trigger')}>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className="desktop-browser-icon"
            aria-label={t('cloudSessions.trigger')}
          >
            <Sparkles data-icon="inline-start" aria-hidden="true" />
          </Button>
        </AppTooltip>
      </DialogTrigger>
      <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('cloudSessions.title')}</DialogTitle>
          <DialogDescription>{t('cloudSessions.description')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="cloud-entry-url">
              {t('cloudSessions.entryUrlLabel')}
            </label>
            <Input
              id="cloud-entry-url"
              value={entryUrl}
              onChange={(e) => setEntryUrl(e.target.value)}
              placeholder={t('cloudSessions.entryUrlPlaceholder')}
              spellCheck={false}
              disabled={launch.isPending}
            />
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              {t('cloudSessions.sessionKindLabel')}
            </span>
            <SegmentedRadioGroup
              ariaLabel={t('cloudSessions.sessionKindLabel')}
              value={sessionKind}
              disabled={launch.isPending}
              options={[
                { value: 'task', label: t('cloudSessions.sessionKind.task') },
                { value: 'chat', label: t('cloudSessions.sessionKind.chat') },
              ]}
              onChange={setSessionKind}
            />
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              {t('cloudSessions.modeLabel')}
            </span>
            <SegmentedRadioGroup
              ariaLabel={t('cloudSessions.modeLabel')}
              value={mode}
              disabled={launch.isPending}
              options={[
                { value: 'prefill', label: t('cloudSessions.mode.prefill') },
                { value: 'auto-send', label: t('cloudSessions.mode.autoSend') },
              ]}
              onChange={setMode}
            />
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                {t('cloudSessions.tasksHeading', { count: tasks.length })}
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={launch.isPending || tasks.length >= 4}
                onClick={addTask}
              >
                <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                {t('cloudSessions.addTask')}
              </Button>
            </div>

            {tasks.map((task, idx) => (
              <div
                key={task.id}
                className="rounded-md border border-border p-3 space-y-2 bg-muted/20"
              >
                <div className="flex items-center gap-2">
                  <Input
                    value={task.branchName}
                    onChange={(e) => updateTask(task.id, { branchName: e.target.value })}
                    placeholder={t('cloudSessions.branchPlaceholder', { index: idx + 1 })}
                    spellCheck={false}
                    disabled={launch.isPending}
                  />
                  {tasks.length > 1 ? (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={t('cloudSessions.removeTask')}
                      disabled={launch.isPending}
                      onClick={() => removeTask(task.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
                <Textarea
                  rows={3}
                  value={task.promptText}
                  onChange={(e) => updateTask(task.id, { promptText: e.target.value })}
                  placeholder={t('cloudSessions.promptPlaceholder')}
                  disabled={launch.isPending}
                />
              </div>
            ))}
          </div>

          {localError ? (
            <p className="text-xs text-destructive" role="alert">
              {localError}
            </p>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={launch.isPending}
              onClick={() => setOpen(false)}
            >
              {t('cloudSessions.close')}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={launch.isPending}
              onClick={() => void handleLaunch()}
            >
              {launch.isPending ? t('cloudSessions.launching') : t('cloudSessions.launch')}
            </Button>
          </div>

          {results.length > 0 ? (
            <div className="space-y-2 border-t border-border pt-3">
              <h4 className="text-xs font-medium text-muted-foreground">
                {t('cloudSessions.resultsHeading')}
              </h4>
              {results.map((item, idx) => {
                const key = `${item.branchName}-${idx}`;
                return (
                  <div
                    key={key}
                    className="rounded-md border border-border p-2.5 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-medium">{item.branchName}</span>
                      <span className="rounded px-1.5 py-0.5 bg-muted text-foreground whitespace-nowrap shrink-0">
                        {statusLabel(item.status)}
                      </span>
                    </div>
                    <p className="text-muted-foreground">{item.message}</p>
                    {item.sessionUrl ? (
                      <p className="font-mono text-2xs break-all text-foreground">
                        {t('cloudSessions.sessionUrl', { url: item.sessionUrl })}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {typeof item.tabId === 'string' ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => {
                            if (item.tabId) void handleSelectTab(item.tabId);
                          }}
                        >
                          <ExternalLink className="h-3 w-3 mr-1" aria-hidden="true" />
                          {t('cloudSessions.switchTab')}
                        </Button>
                      ) : null}
                      {item.status === 'fallback_clipboard' ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => void handleCopyPrompt(key, item.promptText)}
                        >
                          <Copy className="h-3 w-3 mr-1" aria-hidden="true" />
                          {copiedId === key
                            ? t('cloudSessions.copiedPrompt')
                            : t('cloudSessions.copyPrompt')}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

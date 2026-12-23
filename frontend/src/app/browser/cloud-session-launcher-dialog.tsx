/**
 * @file 提供内置浏览器面板中的云端会话（Gemini Web）联调启动对话框。
 * @implementation 支持配置入口地址、预填/自动发送模式与多分支任务列表，自动释放人工控制并调用后端一键批量启动接口，展示每个分支的标签页、会话链接与降级状态。
 * @updated 2026-12-22T20:54:00-08:00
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
import { useLaunchCloudSessions } from '@/use-query/browser/use-launch-cloud-sessions';

interface DraftTask {
  readonly id: string;
  branchName: string;
  promptText: string;
}

const DEFAULT_ENTRY_URL = 'https://gemini.google.com/app';

const DEFAULT_TASKS: DraftTask[] = [
  {
    id: 'task-1',
    branchName: 'feat/cloud-session-smoke',
    promptText:
      '【联调测试】这是一条来自 Atelier 并行分支工作台的自动注入测试消息。请仅回复「已收到 Atelier 云端会话联调测试」。',
  },
];

const STATUS_LABELS: Record<CloudSessionLaunchResultItem['status'], string> = {
  prefilled: '已预填就绪',
  sent: '已自动发送',
  needs_human_auth: '需要人工登录/验证',
  fallback_clipboard: '已降级剪贴板',
  failed: '启动失败',
};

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
  const [open, setOpen] = useState(false);
  const [entryUrl, setEntryUrl] = useState(defaultEntryUrl || DEFAULT_ENTRY_URL);
  const [sessionKind, setSessionKind] = useState<'task' | 'chat'>('task');
  const [mode, setMode] = useState<'prefill' | 'auto-send'>('prefill');
  const [tasks, setTasks] = useState<DraftTask[]>(DEFAULT_TASKS);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const launch = useLaunchCloudSessions();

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
        promptText: `【联调测试 #${nextNum}】来自 Atelier 并行分支工作台的第 ${nextNum} 个并发云端会话测试。`,
      },
    ]);
  }

  function removeTask(id: string) {
    setTasks((prev) => (prev.length > 1 ? prev.filter((item) => item.id !== id) : prev));
  }

  async function handleLaunch() {
    setLocalError(null);
    const validTasks = tasks
      .map((t) => ({
        branchName: t.branchName.trim(),
        promptText: t.promptText.trim(),
        entryUrl: entryUrl.trim() || DEFAULT_ENTRY_URL,
      }))
      .filter((t) => t.branchName && t.promptText);

    if (validTasks.length === 0) {
      setLocalError('请至少填写一个分支名和任务 Prompt。');
      return;
    }

    try {
      // Close the modal first so Electron re-attaches the native WebContentsView;
      // CDP mouse clicks (task toggle / send button) require an attached visible view.
      setOpen(false);
      onStatusChange?.('正在启动 Gemini Web 云端会话…');
      await new Promise((resolve) => setTimeout(resolve, 250));

      // Ensure desktop browser is in agent-controllable mode before dispatching IPC tool calls.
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
        .map((item) => `${item.branchName}: ${STATUS_LABELS[item.status]}（${item.message}）`)
        .join(' | ');
      onStatusChange?.(summary || null);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      setLocalError(msg);
      onStatusChange?.(`云端会话启动失败：${msg}`);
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
      setLocalError('写入剪贴板失败，请手动复制。');
    }
  }

  const results = launch.data?.results ?? [];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          className="desktop-browser-icon"
          aria-label="云端会话联调（Gemini Web）"
          title="云端会话联调（Gemini Web）"
        >
          <Sparkles data-icon="inline-start" aria-hidden="true" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>云端会话联调 · Gemini Web</DialogTitle>
          <DialogDescription>
            复用当前项目内置浏览器的持久登录态，一键开启独立标签页、语义定位输入框并注入任务
            Prompt。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="cloud-entry-url">
              入口地址（支持标准 Gemini 或自定义 Gem 链接）
            </label>
            <Input
              id="cloud-entry-url"
              value={entryUrl}
              onChange={(e) => setEntryUrl(e.target.value)}
              placeholder={DEFAULT_ENTRY_URL}
              disabled={launch.isPending}
            />
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">会话类型</span>
            <div className="flex gap-2" role="group" aria-label="会话类型">
              <Button
                type="button"
                size="sm"
                variant={sessionKind === 'task' ? 'secondary' : 'outline'}
                aria-pressed={sessionKind === 'task'}
                disabled={launch.isPending}
                onClick={() => setSessionKind('task')}
              >
                任务会话（任务）
              </Button>
              <Button
                type="button"
                size="sm"
                variant={sessionKind === 'chat' ? 'secondary' : 'outline'}
                aria-pressed={sessionKind === 'chat'}
                disabled={launch.isPending}
                onClick={() => setSessionKind('chat')}
              >
                普通对话（对话）
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">发射模式</span>
            <div className="flex gap-2" role="group" aria-label="发射模式">
              <Button
                type="button"
                size="sm"
                variant={mode === 'prefill' ? 'secondary' : 'outline'}
                aria-pressed={mode === 'prefill'}
                disabled={launch.isPending}
                onClick={() => setMode('prefill')}
              >
                预填待确认（推荐）
              </Button>
              <Button
                type="button"
                size="sm"
                variant={mode === 'auto-send' ? 'secondary' : 'outline'}
                aria-pressed={mode === 'auto-send'}
                disabled={launch.isPending}
                onClick={() => setMode('auto-send')}
              >
                自动发送并回绑 URL
              </Button>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                并发子分支任务（{tasks.length}/4）
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={launch.isPending || tasks.length >= 4}
                onClick={addTask}
              >
                <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                新增并发任务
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
                    placeholder={`分支名 #${idx + 1}`}
                    disabled={launch.isPending}
                  />
                  {tasks.length > 1 ? (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label="删除任务"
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
                  placeholder="输入要注入该云端会话的任务 Prompt..."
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
              关闭
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={launch.isPending}
              onClick={() => void handleLaunch()}
            >
              {launch.isPending ? '正在启动云端会话…' : '一键启动 Gemini Web'}
            </Button>
          </div>

          {results.length > 0 ? (
            <div className="space-y-2 border-t border-border pt-3">
              <h4 className="text-xs font-medium text-muted-foreground">执行结果</h4>
              {results.map((item, idx) => {
                const key = `${item.branchName}-${idx}`;
                return (
                  <div
                    key={key}
                    className="rounded-md border border-border p-2.5 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-medium">{item.branchName}</span>
                      <span className="rounded px-1.5 py-0.5 bg-muted text-foreground">
                        {STATUS_LABELS[item.status]}
                      </span>
                    </div>
                    <p className="text-muted-foreground">{item.message}</p>
                    {item.sessionUrl ? (
                      <p className="font-mono text-[11px] break-all text-foreground">
                        会话链接：{item.sessionUrl}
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
                          切到该标签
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
                          {copiedId === key ? '已复制 Prompt' : '复制 Prompt'}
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

/**
 * @file 渲染并行分支波次全生命周期时间线面板（验收整理台账、历史日志回放、排查纪要与 Markdown 摘要导出）。
 * @implementation 支持按事件分类与单个子分支筛选，点击历史验收节点直接复用 VerificationLogDialog 回放落盘日志，支持行内记录带根因标签的排查备注及一键复制波次验收摘要。
 * @updated 2026-12-26T02:10:00-06:00
 */
import { useState } from 'react';
import type {
  BranchWaveDetail,
  WaveTimelineCategory,
  WaveTimelineEvent,
} from '@shared/branch-orchestration';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { SegmentedRadioGroup } from '@/app/browser/segmented-radio-group';
import { useUiTranslation } from '@/i18n';
import {
  useAddBranchWaveNote,
  useBranchWaveTimeline,
} from '@/use-query/branch-orchestration/use-branch-orchestration';
import {
  Check,
  Copy,
  FileText,
  GitBranch,
  History,
  MessageSquarePlus,
  TerminalSquare,
  X,
} from 'lucide-react';

export interface WaveTimelinePanelProps {
  readonly projectId: string;
  readonly detail: BranchWaveDetail;
  readonly taskFilterId: string | null;
  readonly onClearTaskFilter: () => void;
  readonly onOpenLogStream: (streamId: string, title: string) => void;
  readonly onOpenCoordinatorSessionById: (sessionId: string) => void;
}

type CategoryFilterValue = 'all' | WaveTimelineCategory;
type NoteTagValue = 'note' | 'baseline_issue' | 'sub_branch_issue';

function formatShortSha(sha?: string | null): string {
  if (!sha) return '-';
  return sha.length > 8 ? sha.slice(0, 8) : sha;
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function buildClientAcceptanceMarkdown(
  detail: BranchWaveDetail,
  events: readonly WaveTimelineEvent[],
): string {
  const { wave, tasks, taskVerifications, latestDryRun, parentSyncStatus } = detail;
  const lines: string[] = [
    `# 波次验收摘要：${wave.title}`,
    '',
    `- **波次 ID**：\`${wave.id}\``,
    `- **父分支**：\`${wave.parentBranch}\``,
    `- **状态**：\`${wave.status}\``,
  ];
  if (wave.checkpointCommit) {
    lines.push(`- **Checkpoint 提交**：\`${formatShortSha(wave.checkpointCommit)}\``);
  }
  if (wave.coordinatorSessionId) {
    lines.push(`- **主分支协调会话**：\`${wave.coordinatorSessionId}\``);
  }
  if (parentSyncStatus) {
    lines.push(
      `- **父分支 HEAD**：\`${formatShortSha(parentSyncStatus.parentHead)}\`（落后子分支：${parentSyncStatus.outdatedTaskIds.length}）`,
    );
  }
  lines.push(
    '',
    '## 分支任务清单',
    '',
    '| 任务 | 分支 | 状态 | 最新提交 | 验收状态 | 归因 |',
    '| --- | --- | --- | --- | --- | --- |',
  );
  for (const task of tasks) {
    const snap = taskVerifications?.[task.id];
    const sha = formatShortSha(task.gitState?.latestCommit ?? task.baseCommit);
    const verify = snap
      ? `${snap.status}${snap.failedCommand ? ` (${snap.failedCommand.command})` : ''}`
      : '-';
    const triage = snap?.triage ? snap.triage.kind : '-';
    lines.push(
      `| ${escapeCell(task.title)} | \`${escapeCell(task.branchName)}\` | \`${task.status}\` | \`${sha}\` | ${escapeCell(verify)} | ${escapeCell(triage)} |`,
    );
  }
  if (latestDryRun) {
    lines.push(
      '',
      '## 最近一次 Dry-Run 预合并',
      '',
      `- 状态：\`${latestDryRun.status}\`（父分支 \`${latestDryRun.parentBranch}\` @ \`${formatShortSha(latestDryRun.parentHead)}\`）`,
    );
    for (const entry of latestDryRun.entries) {
      lines.push(
        `  - \`${entry.branchName}\`: ${entry.ok ? 'CLEAN' : `CONFLICT (${entry.conflictedFiles.join(', ') || entry.message || 'conflict'})`}`,
      );
    }
  }
  lines.push('', '## 关键时间线（最新在前）', '');
  for (const ev of events) {
    const sha = ev.commitSha ? ` · \`${formatShortSha(ev.commitSha)}\`` : '';
    const stream = ev.logStreamId ? ` · log:\`${ev.logStreamId}\`` : '';
    lines.push(`- **[${ev.category}]** ${ev.createdAt} — ${ev.title}${sha}${stream}`);
    if (ev.summary) {
      lines.push(`  > ${ev.summary.replace(/\r?\n/g, '\n  > ')}`);
    }
  }
  return lines.join('\n');
}

function categoryBadgeVariant(category: WaveTimelineCategory): 'default' | 'secondary' | 'outline' {
  switch (category) {
    case 'verify':
      return 'default';
    case 'coordination':
      return 'secondary';
    case 'git':
    case 'execution':
      return 'outline';
  }
}

export function WaveTimelinePanel({
  projectId,
  detail,
  taskFilterId,
  onClearTaskFilter,
  onOpenLogStream,
  onOpenCoordinatorSessionById,
}: WaveTimelinePanelProps) {
  const { t } = useUiTranslation('browser');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilterValue>('all');
  const [limit, setLimit] = useState(50);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteTag, setNoteTag] = useState<NoteTagValue>('note');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const timelineQuery = useBranchWaveTimeline(projectId, detail.wave.id, {
    taskId: taskFilterId ?? undefined,
    category: categoryFilter === 'all' ? undefined : categoryFilter,
    limit,
  });
  const addNoteMutation = useAddBranchWaveNote(projectId);

  const events = timelineQuery.data?.events ?? [];
  const filteredTask = taskFilterId
    ? detail.tasks.find((item) => item.id === taskFilterId)
    : undefined;

  async function handleCopyMarkdown() {
    const md = buildClientAcceptanceMarkdown(detail, events);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      /* Clipboard permission unavailable. */
    }
  }

  async function handleAddNote() {
    const trimmed = noteTitle.trim();
    if (!trimmed) return;
    setNoteError(null);
    try {
      await addNoteMutation.mutateAsync({
        waveId: detail.wave.id,
        payload: {
          taskId: taskFilterId ?? undefined,
          category: 'coordination',
          actor: 'user',
          title: trimmed,
          tag: noteTag,
        },
      });
      setNoteTitle('');
    } catch (error) {
      setNoteError(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedRadioGroup
            size="xs"
            ariaLabel={t('branchWaves.viewMode.timeline')}
            value={categoryFilter}
            options={[
              { value: 'all', label: t('branchWaves.timeline.allCategories') },
              { value: 'git', label: t('branchWaves.timeline.category.git') },
              { value: 'verify', label: t('branchWaves.timeline.category.verify') },
              { value: 'execution', label: t('branchWaves.timeline.category.execution') },
              { value: 'coordination', label: t('branchWaves.timeline.category.coordination') },
            ]}
            onChange={(val) => setCategoryFilter(val)}
          />
          {filteredTask ? (
            <Badge variant="secondary" className="gap-1.5 font-mono text-xs">
              <GitBranch className="h-3 w-3" aria-hidden="true" />
              {t('branchWaves.timeline.filteredTask', { branch: filteredTask.branchName })}
              <button
                type="button"
                className="ml-0.5 rounded hover:bg-muted p-0.5"
                aria-label={t('branchWaves.timeline.clearTaskFilter')}
                onClick={onClearTaskFilter}
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </Badge>
          ) : null}
        </div>

        <Button type="button" size="sm" variant="outline" onClick={() => void handleCopyMarkdown()}>
          {copiedSummary ? (
            <Check className="h-3.5 w-3.5 mr-1.5 text-success" aria-hidden="true" />
          ) : (
            <Copy className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
          )}
          {copiedSummary
            ? t('branchWaves.timeline.copiedAcceptanceSummary')
            : t('branchWaves.timeline.copyAcceptanceSummary')}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border-subtle bg-muted/20 p-2.5">
        <SegmentedRadioGroup
          size="xs"
          ariaLabel={t('branchWaves.timeline.addNoteAction')}
          value={noteTag}
          options={[
            { value: 'note', label: t('branchWaves.timeline.tag.note') },
            { value: 'baseline_issue', label: t('branchWaves.timeline.tag.baselineIssue') },
            { value: 'sub_branch_issue', label: t('branchWaves.timeline.tag.subBranchIssue') },
          ]}
          onChange={(val) => setNoteTag(val)}
        />
        <Input
          className="flex-1 min-w-[200px] h-8 text-xs"
          value={noteTitle}
          onChange={(e) => {
            setNoteTitle(e.target.value);
            if (noteError) setNoteError(null);
          }}
          placeholder={t('branchWaves.timeline.addNotePlaceholder')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void handleAddNote();
            }
          }}
        />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!noteTitle.trim() || addNoteMutation.isPending}
          onClick={() => void handleAddNote()}
        >
          <MessageSquarePlus className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
          {t('branchWaves.timeline.addNoteAction')}
        </Button>
        {noteError ? (
          <p className="w-full text-xs text-destructive" role="alert">
            {noteError}
          </p>
        ) : null}
      </div>

      {timelineQuery.isLoading ? (
        <div className="rounded-lg border border-border-subtle p-6 text-center text-xs text-muted-foreground">
          {t('branchWaves.timeline.loading')}
        </div>
      ) : events.length === 0 ? (
        <div className="rounded-lg border border-border-subtle p-6 text-center text-xs text-muted-foreground flex flex-col items-center gap-2">
          <History className="h-5 w-5 opacity-60" aria-hidden="true" />
          <span>{t('branchWaves.timeline.empty')}</span>
        </div>
      ) : (
        <div className="space-y-2">
          {events.map((ev) => {
            const task = ev.taskId ? detail.tasks.find((item) => item.id === ev.taskId) : undefined;
            return (
              <div
                key={ev.id}
                className="rounded-lg border border-border-subtle bg-card px-3 py-2.5 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <Badge variant={categoryBadgeVariant(ev.category)} className="text-[11px]">
                      {t(`branchWaves.timeline.category.${ev.category}`)}
                    </Badge>
                    <span className="text-xs font-medium text-foreground">{ev.title}</span>
                    {task ? (
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {task.branchName}
                      </Badge>
                    ) : null}
                    {ev.commitSha ? (
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {formatShortSha(ev.commitSha)}
                      </Badge>
                    ) : null}
                  </div>
                  <span className="text-[11px] text-muted-foreground font-mono shrink-0">
                    {new Date(ev.createdAt).toLocaleString()}
                  </span>
                </div>

                {ev.summary ? (
                  <p className="text-xs text-muted-foreground whitespace-pre-wrap">{ev.summary}</p>
                ) : null}

                {(() => {
                  const streamId = ev.logStreamId;
                  const coordSessionId = ev.sessionId;
                  if (!streamId && !coordSessionId) return null;
                  return (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {streamId ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => onOpenLogStream(streamId, ev.title)}
                        >
                          <FileText className="h-3 w-3 mr-1" aria-hidden="true" />
                          {t('branchWaves.timeline.viewLog')}
                        </Button>
                      ) : null}
                      {coordSessionId ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => onOpenCoordinatorSessionById(coordSessionId)}
                        >
                          <TerminalSquare className="h-3 w-3 mr-1" aria-hidden="true" />
                          {t('branchWaves.timeline.openCoordinatorSession')}
                        </Button>
                      ) : null}
                    </div>
                  );
                })()}
              </div>
            );
          })}

          {timelineQuery.data?.hasMore ? (
            <div className="pt-1 text-center">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setLimit((prev) => Math.min(200, prev + 50))}
              >
                {t('branchWaves.timeline.loadMore')}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

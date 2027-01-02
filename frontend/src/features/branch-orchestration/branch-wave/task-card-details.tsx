/**
 * @file 渲染单个分支任务卡片的可折叠「任务内容」面板与默认折叠的独占路径列表。
 * @implementation 按需展开多行任务 Prompt 与验收命令列表，并将超过 3 条的独占路径收敛为单节点可切换按钮，保持键盘焦点稳定与无障碍属性完整。
 * @updated 2027-01-02T12:55:00+08:00
 */
import { useId, useState } from 'react';
import { ChevronDown, ChevronRight, FileText, Terminal } from 'lucide-react';
import { Badge } from '@components/ui/badge';
import type { BranchTaskCard } from '@shared/branch-orchestration';
import { useUiTranslation } from '@/i18n';
import {
  DEFAULT_VISIBLE_EXCLUSIVE_PATHS,
  extractTaskPromptPreview,
  sliceVisiblePaths,
} from './task-card-helpers';

export function TaskCardDetails({ task }: { readonly task: BranchTaskCard }) {
  const { t } = useUiTranslation('browser');
  const contentPanelId = useId();
  const [contentExpanded, setContentExpanded] = useState(false);
  const [pathsExpanded, setPathsExpanded] = useState(false);

  const promptPreview = extractTaskPromptPreview(task.promptText);
  const hasTaskContent = promptPreview.length > 0 || task.verificationCommands.length > 0;
  const { visible: visiblePaths, hiddenCount } = sliceVisiblePaths(
    task.exclusivePaths,
    pathsExpanded,
  );
  const hasOverflowPaths = task.exclusivePaths.length > DEFAULT_VISIBLE_EXCLUSIVE_PATHS;

  return (
    <>
      {hasTaskContent ? (
        <div className="rounded-md border border-border-subtle bg-muted/20">
          <button
            type="button"
            aria-expanded={contentExpanded}
            aria-controls={contentPanelId}
            className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-left text-xs text-muted-foreground hover:text-foreground transition-colors rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setContentExpanded((prev) => !prev)}
          >
            {contentExpanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="font-medium text-foreground shrink-0">
              {t('branchWaves.taskContentLabel')}
            </span>
            {!contentExpanded && promptPreview ? (
              <span className="truncate text-muted-foreground min-w-0 flex-1">{promptPreview}</span>
            ) : null}
          </button>
          {contentExpanded ? (
            <div
              id={contentPanelId}
              className="border-t border-border-subtle px-2.5 py-2 space-y-2"
            >
              {task.promptText.trim() ? (
                <div className="max-h-40 overflow-y-auto whitespace-pre-wrap text-xs text-foreground">
                  {task.promptText.trim()}
                </div>
              ) : null}
              {task.verificationCommands.length > 0 ? (
                <div className="space-y-1 pt-1 border-t border-border-subtle">
                  <div className="flex items-center gap-1 text-2xs font-medium text-muted-foreground">
                    <Terminal className="h-3 w-3" aria-hidden="true" />
                    <span>{t('branchWaves.verificationCommandsLabel')}</span>
                  </div>
                  <div className="flex flex-col gap-1">
                    {task.verificationCommands.map((cmd, idx) => (
                      <code
                        key={`${idx}-${cmd}`}
                        className="rounded bg-muted/50 px-2 py-1 font-mono text-2xs text-foreground break-all"
                      >
                        {cmd}
                      </code>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {task.exclusivePaths.length > 0 ? (
        <div
          className={`flex flex-wrap items-center gap-1.5 ${
            pathsExpanded ? 'max-h-32 overflow-y-auto' : ''
          }`}
        >
          {visiblePaths.map((path) => (
            <span
              key={path}
              className="rounded border border-border bg-muted/40 px-1.5 py-0.5 font-mono text-2xs text-muted-foreground"
            >
              {path}
            </span>
          ))}
          {hasOverflowPaths ? (
            <button
              type="button"
              aria-expanded={pathsExpanded}
              className="rounded border border-border bg-muted/50 hover:bg-accent px-1.5 py-0.5 font-mono text-2xs tabular-nums text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => setPathsExpanded((prev) => !prev)}
            >
              {pathsExpanded
                ? t('branchWaves.pathsCollapse')
                : t('branchWaves.pathsMore', { count: hiddenCount })}
            </button>
          ) : null}
        </div>
      ) : null}

      {task.gitState?.outOfScopeFiles && task.gitState.outOfScopeFiles.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-destructive">
          <Badge variant="destructive" className="whitespace-nowrap shrink-0">
            {t('branchWaves.outOfScopeBadge', {
              count: task.gitState.outOfScopeFiles.length,
            })}
          </Badge>
          <span className="font-mono truncate">
            {task.gitState.outOfScopeFiles.slice(0, 3).join(', ')}
          </span>
        </div>
      ) : null}
    </>
  );
}

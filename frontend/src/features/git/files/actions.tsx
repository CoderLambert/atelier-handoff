/**
 * @file 提供 Git 文件阅读、终端 nvim 打开和本机定位入口。
 * @implementation 文本文件支持阅读标签和终端 nvim，图片与文本均可通过桌面文件桥定位工作区文件。
 * @updated 2026-12-31T22:35:00+08:00
 */
import { useState } from 'react';
import { FileText, FolderOpen, TerminalSquare } from 'lucide-react';
import { Button } from '@components/ui/button';
import { openFileInTerminalNvim } from '@/app/terminal/open-in-nvim';
import { resolveDesktopFilesBridge as desktopFilesBridge } from '@/desktop-rpc/files';
import { useUiTranslation } from '@/i18n';
import type { GitOpenFile } from '../open-file';
import { AppTooltip } from '@components/ui/tooltip';

export function GitOpenInNvimButton({
  projectId,
  path,
  line,
  column,
  onOpenFailed,
}: {
  projectId: string;
  path?: string;
  line?: number;
  column?: number;
  onOpenFailed?: (message: string, type: 'error') => void;
}) {
  const { t } = useUiTranslation('git');
  const [opening, setOpening] = useState(false);
  if (!path) return null;
  return (
    <AppTooltip content={t('diff.openInNvim')} side="top">
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"

        aria-label={t('diff.openInNvim')}
        disabled={opening}
        onClick={() => {
          void (async () => {
            setOpening(true);
            const ok = await openFileInTerminalNvim({
              projectId,
              path,
              line,
              column,
            }).catch(() => false);
            setOpening(false);
            if (!ok) onOpenFailed?.(t('diff.openInNvimFailed'), 'error');
          })();
        }}
      >
        <TerminalSquare aria-hidden="true" />
      </Button>
    </AppTooltip>
  );
}

export function GitRevealFileButton({
  projectId,
  worktreeId,
  path,
  onRevealFailed,
}: {
  projectId: string;
  worktreeId: string;
  path?: string;
  onRevealFailed?: (message: string, type: 'error') => void;
}) {
  const { t } = useUiTranslation('git');
  const [revealing, setRevealing] = useState(false);
  const bridge = desktopFilesBridge();
  if (!bridge?.revealGitFile || !path) return null;
  return (
    <AppTooltip content={t('diff.revealFile')} side="top">
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"

        aria-label={t('diff.revealFile')}
        disabled={revealing}
        onClick={() => {
          void (async () => {
            setRevealing(true);
            const shown = await bridge
              .revealGitFile({ projectId, worktreeId, path })
              .catch(() => false);
            setRevealing(false);
            if (!shown) onRevealFailed?.(t('diff.revealFailed'), 'error');
          })();
        }}
      >
        <FolderOpen aria-hidden="true" />
      </Button>
    </AppTooltip>
  );
}

export function GitFileActions({
  projectId,
  worktreeId,
  target,
  revealPath,
  initialLine,
  initialColumn,
  onOpenFile,
  onRevealFailed,
  image,
}: GitOpenFile & {
  projectId: string;
  image?: boolean;
  onOpenFile: (file: GitOpenFile) => void;
  onRevealFailed?: (message: string, type: 'error') => void;
}) {
  const { t } = useUiTranslation('git');
  return (
    <div className="git-file-actions">
      {!image && (
        <AppTooltip content={t('diff.fullFile')} side="top">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"

            aria-label={t('diff.fullFile')}
            onClick={() => onOpenFile({ target, worktreeId, revealPath })}
          >
            <FileText aria-hidden="true" />
          </Button>
        </AppTooltip>
      )}
      {!image && (
        <GitOpenInNvimButton
          projectId={projectId}
          path={revealPath}
          line={initialLine}
          column={initialColumn}
          onOpenFailed={onRevealFailed}
        />
      )}
      <GitRevealFileButton
        projectId={projectId}
        worktreeId={worktreeId}
        path={revealPath}
        onRevealFailed={onRevealFailed}
      />
    </div>
  );
}

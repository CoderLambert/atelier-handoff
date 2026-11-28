/**
 * @file 处理 Git 仓库的选目录、验证绑定和错误恢复。
 * @implementation 复用项目 API；保留失败路径，关闭选择器时放弃未完成的目录选择。
 * @updated 2026-11-29T00:00:00+08:00
 */
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '@/api/client';
import { translateError, useUiTranslation } from '@/i18n';
import { useBindProject } from '@/use-query/projects/use-bind-project';
import { usePickProjectDirectory } from '@/use-query/projects/use-pick-project-directory';
import type { Project } from '@shared/types';

export function useGitRepositoryPicker(onSelect: (project: Project) => void) {
  const { t } = useUiTranslation('git');
  const [path, setPath] = useState('');
  const [error, setError] = useState('');
  const pick = usePickProjectDirectory();
  const bind = useBindProject();
  const pending = useRef<AbortController | null>(null);
  const busy = bind.isPending || pick.isPending;
  useEffect(() => () => pending.current?.abort(), []);

  async function browse() {
    if (busy || pending.current) return;
    setError('');
    const controller = new AbortController();
    pending.current = controller;
    try {
      const result = await pick.mutateAsync(controller.signal);
      if (!controller.signal.aborted && result.path) setPath(result.path);
    } catch (cause) {
      if (!controller.signal.aborted) setError(translateError(cause, t('workspace.pickFailed')));
    } finally {
      pending.current = null;
    }
  }

  async function add() {
    if (busy || pending.current || !path.trim()) return;
    setError('');
    const controller = new AbortController();
    pending.current = controller;
    try {
      const { project } = await bind.mutateAsync({
        path: path.trim(),
        requireGit: true,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) onSelect(project);
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(
          cause instanceof ApiError && cause.code === 'GIT_NOT_REPOSITORY'
            ? t('workspace.notRepository')
            : translateError(cause, t('workspace.addFailed')),
        );
      }
    } finally {
      pending.current = null;
    }
  }

  return {
    path,
    changePath: (next: string) => {
      setPath(next);
      setError('');
    },
    error,
    busy,
    binding: bind.isPending,
    picking: pick.isPending,
    browse,
    add,
  };
}

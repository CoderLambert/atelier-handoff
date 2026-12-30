/**
 * @file 提供创建 Git 轻量或附注标签的弹窗表单。
 * @implementation 复用 Dialog、Input、Textarea 与 Button 原语，填写附注说明时自动创建附注标签，留空时创建轻量标签；提交调用 useGitTagCreate。
 * @updated 2026-12-29T20:52:00-08:00
 */
import { useEffect, useRef, useState } from 'react';
import { Tag } from 'lucide-react';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { Input } from '@components/ui/input';
import { Textarea } from '@components/ui/textarea';
import { translateError, useUiTranslation } from '@/i18n';
import { useGitTagCreate } from '@/use-query/git/use-git-tag-create';

export interface CreateTagDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  worktreeId: string;
  targetRef?: string;
  targetSubject?: string;
  onCreated?: (name: string) => void;
  showToast?: (message: string, type?: 'success' | 'error', stderr?: string) => void;
}

export function CreateTagDialog({
  open,
  onOpenChange,
  projectId,
  worktreeId,
  targetRef,
  targetSubject,
  onCreated,
  showToast,
}: CreateTagDialogProps) {
  const { t } = useUiTranslation('git');
  const createTag = useGitTagCreate(projectId, worktreeId);
  const resetCreateTag = createTag.reset;

  const [name, setName] = useState('');
  const [target, setTarget] = useState(() => targetRef ?? '');
  const [message, setMessage] = useState('');

  const wasOpenRef = useRef(false);
  useEffect(() => {
    const opening = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!opening) return;
    setName('');
    setTarget(targetRef ?? '');
    setMessage('');
    resetCreateTag();
  }, [open, targetRef, resetCreateTag]);

  const trimmedName = name.trim();
  const trimmedTarget = target.trim();
  const trimmedMessage = message.trim();
  const canSubmit = Boolean(trimmedName) && !createTag.isPending;

  const handleSubmit = () => {
    if (!canSubmit) return;
    createTag.mutate(
      {
        name: trimmedName,
        ...(trimmedTarget ? { target: trimmedTarget } : {}),
        ...(trimmedMessage ? { message: trimmedMessage } : {}),
      },
      {
        onSuccess: (created) => {
          showToast?.(t('tags.created', { name: created.name }), 'success');
          onCreated?.(created.name);
          onOpenChange(false);
        },
        onError: (error) => {
          showToast?.(translateError(error, t('tags.createFailed')), 'error');
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Tag className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>{t('tags.dialog.title')}</span>
          </DialogTitle>
          <DialogDescription>
            {targetSubject
              ? t('tags.dialog.descriptionWithCommit', {
                  oid: (targetRef ?? '').slice(0, 8),
                  subject: targetSubject,
                })
              : t('tags.dialog.description')}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 py-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="git-tag-name" className="text-xs font-medium text-muted-foreground">
              {t('tags.dialog.fieldName')}
            </label>
            <Input
              id="git-tag-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing && canSubmit) {
                  event.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder={t('tags.dialog.namePlaceholder')}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="git-tag-target" className="text-xs font-medium text-muted-foreground">
              {t('tags.dialog.fieldTarget')}
            </label>
            <Input
              id="git-tag-target"
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              placeholder={t('tags.dialog.targetPlaceholder')}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="git-tag-message" className="text-xs font-medium text-muted-foreground">
              {t('tags.dialog.fieldMessage')}
            </label>
            <Textarea
              id="git-tag-message"
              rows={3}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder={t('tags.dialog.messagePlaceholder')}
            />
          </div>

          {createTag.error && (
            <p role="alert" className="m-0 text-xs text-destructive">
              {translateError(createTag.error, t('tags.createFailed'))}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            {t('commit.cancel')}
          </Button>
          <Button
            type="button"
            variant="default"
            size="sm"
            disabled={!canSubmit}
            onClick={handleSubmit}
          >
            {createTag.isPending ? t('tags.dialog.submitting') : t('tags.dialog.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

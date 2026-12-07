/**
 * @file 渲染新建项目工单的极简表单弹窗。
 * @implementation 支持手选基线分支（默认项目主分支 main）、自动预填与手改工单分支、可读 Worktree 路径预览及跳过 Plan 开关。
 * @updated 2026-12-07T07:33:00-06:00
 */
import { useEffect, useState } from 'react';
import { defaultTicketBranch, type CreateTicketInput } from '@shared/tickets/types';
import type { Project } from '@shared/types';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { Field, FieldDescription, FieldLabel } from '@components/ui/field';
import { Input } from '@components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { Switch } from '@components/ui/switch';
import { Textarea } from '@components/ui/textarea';
import { useUiTranslation } from '@/i18n';

export interface CreateTicketDialogProps {
  open: boolean;
  projects: readonly Project[];
  defaultProjectId?: string;
  nextSeq: number;
  submitting: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (input: CreateTicketInput) => Promise<void>;
}

export function CreateTicketDialog({
  open,
  projects,
  defaultProjectId,
  nextSeq,
  submitting,
  onOpenChange,
  onSubmit,
}: CreateTicketDialogProps) {
  const { t } = useUiTranslation('tickets');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState(defaultProjectId ?? projects[0]?.id ?? '');
  const [baseBranch, setBaseBranch] = useState('main');
  const [branch, setBranch] = useState(defaultTicketBranch(nextSeq));
  const [branchTouched, setBranchTouched] = useState(false);
  const [skipPlan, setSkipPlan] = useState(false);
  const [useWorktree, setUseWorktree] = useState(true);

  useEffect(() => {
    if (!open) return;
    const initialProj = projects.find((p) => p.id === defaultProjectId) ?? projects[0];
    setTitle('');
    setDescription('');
    setProjectId(initialProj?.id ?? '');
    setBaseBranch(initialProj?.branch || 'main');
    setBranch(defaultTicketBranch(nextSeq));
    setBranchTouched(false);
    setSkipPlan(false);
    setUseWorktree(true);
  }, [open, defaultProjectId, nextSeq, projects]);

  const selectedProject = projects.find((p) => p.id === projectId);
  const previewSlug = `${(selectedProject?.name ?? 'project')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')}-t-${String(nextSeq).padStart(3, '0')}`;

  const submit = async (autoStart: boolean) => {
    if (!title.trim() || !projectId) return;
    await onSubmit({
      title: title.trim(),
      description: description.trim(),
      projectId,
      baseBranch: baseBranch.trim() || 'main',
      branch: branch.trim() || undefined,
      skipPlan,
      useWorktree,
      autoStart,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[540px]">
        <DialogHeader>
          <DialogTitle>{t('create.title')}</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <Field>
            <FieldLabel>{t('create.fieldTitle')}</FieldLabel>
            <Input
              value={title}
              placeholder={t('create.fieldTitlePlaceholder')}
              onChange={(event) => setTitle(event.target.value)}
            />
          </Field>

          <div className="ticket-form-grid">
            <Field>
              <FieldLabel>{t('create.fieldProject')}</FieldLabel>
              <Select
                value={projectId}
                onValueChange={(nextId) => {
                  setProjectId(nextId);
                  const proj = projects.find((p) => p.id === nextId);
                  if (proj) setBaseBranch(proj.branch || 'main');
                  if (!branchTouched) setBranch(defaultTicketBranch(nextSeq));
                }}
              >
                <SelectTrigger className="w-full" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((project) => (
                    <SelectItem key={project.id} value={project.id}>
                      {project.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <FieldLabel>{t('create.fieldBaseBranch')}</FieldLabel>
              <Input value={baseBranch} onChange={(event) => setBaseBranch(event.target.value)} />
            </Field>
          </div>

          <Field>
            <FieldLabel>{t('create.fieldBranch')}</FieldLabel>
            <Input
              value={branch}
              onChange={(event) => {
                setBranchTouched(true);
                setBranch(event.target.value);
              }}
            />
            <FieldDescription>
              {useWorktree
                ? t('create.worktreePreview', { preview: `${previewSlug}-xxxx` })
                : t('create.inPlacePreview')}
            </FieldDescription>
          </Field>

          <Field>
            <FieldLabel>{t('create.fieldDescription')}</FieldLabel>
            <Textarea
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </Field>

          <div className="ticket-toggle-row">
            <div>
              <div className="text-sm font-medium">{t('create.skipPlan')}</div>
              <div className="text-xs text-[var(--ui-muted-foreground)]">
                {t('create.skipPlanHint')}
              </div>
            </div>
            <Switch checked={skipPlan} onCheckedChange={setSkipPlan} />
          </div>

          <div className="ticket-toggle-row">
            <div>
              <div className="text-sm font-medium">{t('create.useWorktree')}</div>
              <div className="text-xs text-[var(--ui-muted-foreground)]">
                {t('create.useWorktreeHint')}
              </div>
            </div>
            <Switch checked={useWorktree} onCheckedChange={setUseWorktree} />
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            disabled={submitting || !title.trim() || !projectId}
            onClick={() => void submit(false)}
          >
            {t('create.saveBacklog')}
          </Button>
          <Button
            type="button"
            disabled={submitting || !title.trim() || !projectId}
            onClick={() => void submit(true)}
          >
            {t('create.createAndStart')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

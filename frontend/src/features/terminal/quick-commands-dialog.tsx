/**
 * @file 提供终端快捷命令与脚本库的创建/编辑管理弹窗。
 * @implementation 复用 @components/ui/* 原语与分段单选组、参数行编辑器及表单 Hook，支持单行命令与多行脚本、参数定义、AI 调用开关与项目零信任确认提示。
 * @updated 2026-12-26T06:41:00-08:00
 */
import { FileCode2, RotateCcw, ShieldAlert, Sparkles } from 'lucide-react';
import type {
  QuickCommandMode,
  ScriptInterpreter,
  TerminalQuickCommandWithBody,
} from '@shared/terminal/quick-commands';
import { Badge } from '@components/ui/badge';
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
import { QuickCommandParamRowsEditor } from './quick-commands/param-rows-editor';
import { SegmentedRadioGroup } from './quick-commands/segmented-radio-group';
import { useQuickCommandForm } from './quick-commands/use-quick-command-form';

const INTERPRETER_OPTIONS: readonly ScriptInterpreter[] = ['bash', 'sh', 'python3', 'node'];

export interface QuickCommandsDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly projectId: string | null;
  readonly editingItem: TerminalQuickCommandWithBody | null;
  readonly onSaved?: () => void;
}

export function QuickCommandsDialog({
  open,
  onOpenChange,
  projectId,
  editingItem,
  onSaved,
}: QuickCommandsDialogProps) {
  const { t } = useUiTranslation('terminal');
  const form = useQuickCommandForm({ open, onOpenChange, projectId, editingItem, onSaved });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] w-full max-w-xl overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2 pr-6">
            <DialogTitle>
              {editingItem ? t('quickCommands.editTitle') : t('quickCommands.createTitle')}
            </DialogTitle>
            <div className="flex items-center gap-1.5">
              {editingItem?.scope === 'project' && editingItem.scriptPath && (
                <Button type="button" size="xs" variant="outline" onClick={form.handleOpenInEditor}>
                  <FileCode2 className="size-3.5" aria-hidden="true" />
                  <span>{t('quickCommands.openInEditor')}</span>
                </Button>
              )}
              <Button type="button" size="xs" variant="secondary" onClick={form.handleAskAi}>
                <Sparkles className="size-3.5" aria-hidden="true" />
                <span>{t('quickCommands.aiGenerate')}</span>
              </Button>
            </div>
          </div>
          <DialogDescription>{t('quickCommands.dialogDescription')}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3.5 py-2">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">
                {t('quickCommands.scopeLabel')}
              </span>
              <SegmentedRadioGroup
                ariaLabel={t('quickCommands.scopeLabel')}
                value={form.scope}
                onChange={form.setScope}
                options={[
                  {
                    value: 'project',
                    label: t('quickCommands.scopeProject'),
                    hint: t('quickCommands.scopeProjectHint'),
                    disabled: !projectId,
                  },
                  {
                    value: 'global',
                    label: t('quickCommands.scopeGlobal'),
                    hint: t('quickCommands.scopeGlobalHint'),
                  },
                ]}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">
                {t('quickCommands.kindLabel')}
              </span>
              <SegmentedRadioGroup
                ariaLabel={t('quickCommands.kindLabel')}
                value={form.kind}
                onChange={form.setKind}
                options={[
                  { value: 'command', label: t('quickCommands.kindCommand') },
                  { value: 'script', label: t('quickCommands.kindScript') },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-foreground">
                {t('quickCommands.nameLabel')}
              </span>
              <Input
                value={form.label}
                onChange={(event) => form.setLabel(event.target.value)}
                placeholder={t('quickCommands.labelPlaceholder')}
                className="h-8 text-xs"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-foreground">
                {t('quickCommands.defaultModeLabel')}
              </span>
              <Select
                value={form.defaultMode}
                onValueChange={(next) => form.setDefaultMode(next as QuickCommandMode)}
              >
                <SelectTrigger size="sm" className="w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="run">{t('quickCommands.runNow')}</SelectItem>
                  <SelectItem value="insert">{t('quickCommands.insertOnly')}</SelectItem>
                  <SelectItem value="new-tab">{t('quickCommands.runInNewTab')}</SelectItem>
                </SelectContent>
              </Select>
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-foreground">
              {t('quickCommands.descriptionLabel')}
            </span>
            <Input
              value={form.description}
              onChange={(event) => form.setDescription(event.target.value)}
              placeholder={t('quickCommands.descriptionPlaceholder')}
              className="h-8 text-xs"
            />
          </label>

          {form.kind === 'command' ? (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-foreground">
                {t('quickCommands.commandLabel')}
              </span>
              <Input
                value={form.command}
                onChange={(event) => form.setCommand(event.target.value)}
                placeholder={t('quickCommands.commandPlaceholder')}
                className="h-8 font-mono text-xs"
              />
            </label>
          ) : (
            <div className="flex flex-col gap-2.5 rounded-md border border-border bg-muted/20 p-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-foreground">
                    {t('quickCommands.interpreterLabel')}
                  </span>
                  <Select
                    value={form.interpreter}
                    onValueChange={(next) => form.setInterpreter(next as ScriptInterpreter)}
                  >
                    <SelectTrigger size="sm" className="w-full font-mono text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {INTERPRETER_OPTIONS.map((opt) => (
                        <SelectItem key={opt} value={opt}>
                          {opt}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-foreground">
                    {t('quickCommands.scriptPathLabel')}
                  </span>
                  <Input
                    value={form.scriptPath}
                    onChange={(event) => form.setScriptPath(event.target.value)}
                    placeholder={t('quickCommands.scriptPathPlaceholder')}
                    className="h-8 font-mono text-xs"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-foreground">
                  {t('quickCommands.scriptBodyLabel')}
                </span>
                <Textarea
                  value={form.scriptBody}
                  onChange={(event) => form.setScriptBody(event.target.value)}
                  placeholder={t('quickCommands.scriptBodyPlaceholder')}
                  rows={6}
                  className="min-h-32 font-mono text-xs"
                />
              </label>
            </div>
          )}

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-foreground">
              {t('quickCommands.cwdLabel')}
            </span>
            <Input
              value={form.cwd}
              onChange={(event) => form.setCwd(event.target.value)}
              placeholder={t('quickCommands.cwdPlaceholder')}
              className="h-8 font-mono text-xs"
            />
          </label>

          <QuickCommandParamRowsEditor
            params={form.params}
            onAdd={form.handleAddParam}
            onUpdate={form.handleUpdateParam}
            onRemove={form.handleRemoveParam}
          />

          <div className="flex flex-col gap-2.5 rounded-md border border-border p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-foreground">
                  {t('quickCommands.aiCallableLabel')}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {t('quickCommands.aiCallableHint')}
                </p>
              </div>
              <Switch checked={form.aiCallable} onCheckedChange={form.setAiCallable} />
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-medium text-foreground">
                    {t('quickCommands.confirmBeforeRunLabel')}
                  </p>
                  {form.scope === 'project' && (
                    <Badge variant="warning" className="gap-1">
                      <ShieldAlert className="size-3" aria-hidden="true" />
                      <span>{t('quickCommands.confirmBadge')}</span>
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {form.scope === 'project'
                    ? t('quickCommands.confirmProjectForced')
                    : t('quickCommands.confirmBeforeRunHint')}
                </p>
              </div>
              <Switch
                checked={form.scope === 'project' ? true : form.confirmBeforeRun}
                disabled={form.scope === 'project'}
                onCheckedChange={form.setConfirmBeforeRun}
              />
            </div>
          </div>

          {form.errorText && (
            <p role="alert" className="text-xs text-destructive">
              {form.errorText}
            </p>
          )}
        </div>

        <DialogFooter className="flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={form.restoring}
            onClick={() => void form.handleRestoreBuiltins()}
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span>{t('quickCommands.restoreBuiltins')}</span>
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => onOpenChange(false)}>
              {t('cancel')}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={form.saving}
              onClick={() => void form.handleSubmit()}
            >
              {form.saving ? t('quickCommands.saving') : t('quickCommands.save')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

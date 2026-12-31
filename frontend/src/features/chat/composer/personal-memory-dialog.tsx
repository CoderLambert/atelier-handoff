/**
 * @file 呈现本机个人偏好的选择、项目预览、保存确认与撤销。
 * @implementation 复用宿主对话框、开关和复选框，候选仅标注来源，保存前列出跨项目增加和遗忘项。
 * @updated 2027-01-01T01:21:00+08:00
 */
import { useRef } from 'react';
import {
  personalChoiceSchema,
  personalDimension,
  type PersonalChoice,
} from '@shared/memory/personal';
import { useUiTranslation } from '@/i18n';
import { Button } from '@components/ui/button';
import { Checkbox } from '@components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { Switch } from '@components/ui/switch';
import { usePersonalMemoryEditor } from './use-personal-memory-editor';

type Editor = ReturnType<typeof usePersonalMemoryEditor>;

function Preferences({ editor }: { editor: Editor }) {
  const { t } = useUiTranslation('chat');
  const { selection, preview, busy } = editor;
  if (!selection) return null;
  const suggestions = preview.isSuccess && preview.data.available ? preview.data.choices : [];
  return (
    <>
      <label className="flex items-center justify-between gap-3 border-b pb-3 font-medium">
        {t('personal.enabled')}
        <Switch checked={selection.enabled} onCheckedChange={editor.setEnabled} disabled={busy} />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">{t('personal.choices')}</h3>
        <Button
          variant="outline"
          size="sm"
          disabled={busy || preview.isFetching}
          onClick={() => void preview.refetch()}
        >
          {t(preview.isFetching ? 'personal.loading' : 'personal.preview')}
        </Button>
      </div>
      {preview.isError ? (
        <p role="alert" className="text-destructive">
          {t('personal.previewFailed')}
        </p>
      ) : (
        preview.data && (
          <p role="status" className="text-muted-foreground">
            {t(
              !preview.data.available
                ? 'personal.unavailable'
                : suggestions.length
                  ? 'personal.previewHint'
                  : 'personal.empty',
            )}
          </p>
        )
      )}
      <div className="grid gap-x-4 sm:grid-cols-2">
        {personalChoiceSchema.options.map((choice) => {
          const fullWidth = personalDimension(choice) === choice;
          const label = t(`personal.choice.${choice}`);
          return (
            <label
              key={choice}
              className={`flex cursor-pointer items-start gap-2 py-1.5 ${fullWidth ? 'col-span-full' : ''}`}
            >
              <Checkbox
                className="mt-0.5"
                aria-label={label}
                checked={selection.choices.includes(choice)}
                onCheckedChange={(checked) => editor.toggle(choice, checked)}
                disabled={busy}
              />
              <span>
                {label}
                {suggestions.includes(choice) && (
                  <span className="ml-2 text-xs font-medium text-primary">
                    {t('personal.source')}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">{t('personal.editHint')}</p>
    </>
  );
}

function Review({ editor }: { editor: Editor }) {
  const { t } = useUiTranslation('chat');
  if (!editor.draft) return null;
  const { base, selection } = editor.draft;
  function list(label: 'personal.add' | 'personal.forget', choices: PersonalChoice[]) {
    return (
      choices.length > 0 && (
        <div>
          <h3 className="font-medium">{t(label)}</h3>
          <ul className="mt-1 list-disc pl-5">
            {choices.map((choice) => (
              <li key={choice}>{t(`personal.choice.${choice}`)}</li>
            ))}
          </ul>
        </div>
      )
    );
  }
  return (
    <>
      {list(
        'personal.add',
        selection.choices.filter((choice) => !base.choices.includes(choice)),
      )}
      {list(
        'personal.forget',
        base.choices.filter((choice) => !selection.choices.includes(choice)),
      )}
      <p>{t(selection.enabled ? 'personal.enabledOn' : 'personal.enabledOff')}</p>
    </>
  );
}

export default function PersonalMemoryDialog({
  projectId,
  onClose,
  onRestoreFocus,
}: {
  projectId: string;
  onClose: () => void;
  onRestoreFocus: () => void;
}) {
  const { t } = useUiTranslation('chat');
  const editor = usePersonalMemoryEditor(projectId, onClose);
  const { step, busy, query, save, conflict } = editor;
  const title = useRef<HTMLHeadingElement>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) editor.close();
      }}
    >
      <DialogContent
        className="flex w-full max-w-xl flex-col overflow-hidden"
        showCloseButton={!save.isPending}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          title.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onRestoreFocus();
        }}
      >
        <DialogHeader className="shrink-0">
          <DialogTitle ref={title} tabIndex={-1} className="outline-none">
            {t('personal.title')}
          </DialogTitle>
          <DialogDescription>{t('personal.description')}</DialogDescription>
        </DialogHeader>
        <div key={`body-${step}`} className="grid min-h-0 gap-3 overflow-y-auto px-1 text-sm">
          {step === 'discard' ? (
            <p role="alert">{t('personal.unsaved')}</p>
          ) : step === 'review' ? (
            <Review editor={editor} />
          ) : (
            <>
              {query.isPending && <p role="status">{t('personal.loading')}</p>}
              <Preferences editor={editor} />
              {query.isError && (
                <p role="alert" className="text-destructive">
                  {t('personal.loadFailed')}
                </p>
              )}
              {save.isError && (
                <p role="alert" className="text-destructive">
                  {t(conflict ? 'personal.conflict' : 'personal.saveFailed')}
                </p>
              )}
              {(save.isSuccess || editor.undo) && (
                <div className="flex items-center justify-between gap-2">
                  {save.isSuccess && (
                    <span role="status">
                      {t(editor.undo ? 'personal.saved' : 'personal.undone')}
                    </span>
                  )}
                  {editor.undo && !conflict && (
                    <Button variant="outline" size="sm" disabled={busy} onClick={editor.undo}>
                      {t('personal.undo')}
                    </Button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        <DialogFooter key={step} className="shrink-0">
          {step === 'discard' ? (
            <>
              <Button variant="outline" onClick={editor.back}>
                {t('personal.back')}
              </Button>
              <Button variant="destructive" onClick={onClose}>
                {t('personal.discard')}
              </Button>
            </>
          ) : step === 'review' ? (
            <>
              <Button variant="outline" disabled={busy} onClick={editor.back}>
                {t('personal.back')}
              </Button>
              <Button disabled={busy} onClick={editor.confirm}>
                {t(save.isPending ? 'personal.saving' : 'personal.confirm')}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" disabled={save.isPending} onClick={editor.close}>
                {t('personal.close')}
              </Button>
              {conflict || query.isError ? (
                <Button disabled={busy} onClick={() => void editor.reload()}>
                  {t(conflict ? 'personal.reload' : 'personal.retry')}
                </Button>
              ) : (
                <Button disabled={!editor.draft || busy} onClick={editor.review}>
                  {t('personal.review')}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

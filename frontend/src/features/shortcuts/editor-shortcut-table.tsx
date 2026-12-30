/**
 * @file 渲染快捷键设置页中的编辑器快捷键配置表格。
 * @implementation 支持按名称或按键过滤编辑器快捷键，提供录制按键、禁用绑定与单条重置操作。
 * @updated 2026-12-29T22:40:00-08:00
 */
import type { ComponentType } from 'react';
import { CircleOff, Keyboard, RotateCcw } from 'lucide-react';
import {
  formatShortcutBinding,
  getEditorShortcutBinding,
  type ShortcutPlatform,
  type ShortcutPreferences,
} from '@shared/shortcuts';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

export interface EditorShortcutLabelEntry {
  label: string;
  icon: ComponentType<{ 'aria-hidden'?: boolean | 'true' | 'false' }>;
}

export function EditorShortcutTable({
  formId,
  disabled,
  searchQuery,
  value,
  preview,
  platform,
  editorLabels,
  recording,
  rowError,
  onEdit,
  onSetRecording,
  onClearRecordingError,
}: {
  formId: string;
  disabled: boolean;
  searchQuery: string;
  value: ShortcutPreferences;
  preview: ShortcutPreferences;
  platform: ShortcutPlatform;
  editorLabels: Record<string, EditorShortcutLabelEntry>;
  recording?: { scope: 'global' | 'editor'; id: string };
  rowError: (scope: 'global' | 'editor', id: string) => string | undefined;
  onEdit: (next: ShortcutPreferences) => void;
  onSetRecording: (next?: { scope: 'global' | 'editor'; id: string }) => void;
  onClearRecordingError: () => void;
}) {
  const { t } = useUiTranslation('shortcuts');
  const q = searchQuery.trim().toLowerCase();
  const editorBindings = value.editorBindings ?? {};
  const rows = Object.entries(editorLabels).filter(([id, { label }]) => {
    if (!q) return true;
    const binding = getEditorShortcutBinding(preview, id, platform);
    const formatted = binding ? formatShortcutBinding(binding, platform) : '';
    return label.toLowerCase().includes(q) || formatted.toLowerCase().includes(q);
  });

  return (
    <fieldset className="shortcut-bindings" disabled={disabled}>
      <legend className="sr-only">{t('editorSectionTitle')}</legend>
      <div className="shortcut-config-scroll">
        <table className="shortcut-config-table">
          <thead>
            <tr>
              <th scope="col">{t('action')}</th>
              <th scope="col">{t('directKey')}</th>
              <th scope="col">
                <span className="sr-only">{t('reset')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={3} className="shortcut-empty-row">
                  {t('noMatchingShortcuts')}
                </td>
              </tr>
            ) : (
              rows.map(([id, { label, icon: Icon }]) => {
                const binding = getEditorShortcutBinding(preview, id, platform);
                const error = rowError('editor', id);
                const errorId = `${formId}-editor-${id}-error`;
                const isRecording = recording?.scope === 'editor' && recording.id === id;
                return (
                  <tr key={id}>
                    <th scope="row">
                      <span className="shortcut-setting-label">
                        <Icon aria-hidden="true" />
                        {label}
                      </span>
                    </th>
                    <td>
                      <div className="shortcut-binding-controls">
                        <Button
                          variant={isRecording ? 'secondary' : 'outline'}
                          size="sm"
                          className="shortcut-record"
                          aria-label={t('bindingLabel', { action: label })}
                          aria-describedby={
                            error ? errorId : isRecording ? `${formId}-record-help` : undefined
                          }
                          aria-invalid={Boolean(error)}
                          aria-pressed={isRecording}
                          onClick={() => {
                            onSetRecording(isRecording ? undefined : { scope: 'editor', id });
                            onClearRecordingError();
                          }}
                          onBlur={() => onSetRecording(undefined)}
                        >
                          <Keyboard data-icon="inline-start" aria-hidden="true" />
                          {isRecording
                            ? t('recording')
                            : binding
                              ? formatShortcutBinding(binding, platform)
                              : t('notAssigned')}
                        </Button>
                        <AppTooltip content={t('disable')}>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            disabled={!binding}
                            aria-label={t('disableLabel', { action: label })}
                            onClick={() =>
                              onEdit({
                                ...value,
                                editorBindings: { ...editorBindings, [id]: null },
                              })
                            }
                          >
                            <CircleOff aria-hidden="true" />
                          </Button>
                        </AppTooltip>
                      </div>
                      {error ? (
                        <p className="shortcut-field-error" id={errorId} role="alert">
                          {error}
                        </p>
                      ) : null}
                    </td>
                    <td>
                      <AppTooltip content={t('reset')}>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          disabled={!(id in editorBindings)}
                          aria-label={t('resetLabel', { action: label })}
                          onClick={() => {
                            const nextEditorBindings = { ...editorBindings };
                            delete nextEditorBindings[id];
                            onEdit({ ...value, editorBindings: nextEditorBindings });
                          }}
                        >
                          <RotateCcw aria-hidden="true" />
                        </Button>
                      </AppTooltip>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {recording ? (
        <p className="shortcut-help" id={`${formId}-record-help`} role="status">
          {t('recordingHint')}
        </p>
      ) : null}
      <p className="shortcut-help">{t('editorSectionDescription')}</p>
    </fieldset>
  );
}

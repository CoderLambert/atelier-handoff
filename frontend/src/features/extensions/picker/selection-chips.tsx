/**
 * @file 渲染输入区已选中的扩展与 MCP 工具芯片列表。
 * @implementation 展示草稿中尚未被会话 Skill 覆盖的扩展芯片，提示不可用原因并支持移除后回焦编辑器。
 * @updated 2026-12-29T22:40:00-08:00
 */
import type { Draft, Extension } from '@shared/types';
import { X } from 'lucide-react';
import { Button } from '@components/ui/button';
import type { ComposerEditorHandle } from '@/types/composer-editor';
import { useUiTranslation } from '@/i18n';
import { ExtensionKindIcon } from '../components';
import { selectionReason } from './model';
import type { PickerDraftPatch } from './types';
import { AppTooltip } from '@components/ui/tooltip';

interface PickerSelectionChipsProps {
  draft: Draft;
  items: Extension[];
  sessionSkillIds: ReadonlySet<string>;
  selectionMode: Draft['mode'];
  catalogLoaded: boolean;
  previewSettled: boolean;
  onChange: (patch: PickerDraftPatch) => void;
  editor: ComposerEditorHandle | null;
}

export function PickerSelectionChips({
  draft,
  items,
  sessionSkillIds,
  selectionMode,
  catalogLoaded,
  previewSettled,
  onChange,
  editor,
}: PickerSelectionChipsProps) {
  const { t } = useUiTranslation('extensions');
  const pickerSelections = draft.extensionSelections?.filter(({ id }) => !sessionSkillIds.has(id));
  if (!pickerSelections?.length) return null;
  const byId = new Map(items.map((item) => [item.id, item]));

  return (
    <div className="ext-chips" aria-label={t('picker.selectedLabel')}>
      {pickerSelections.map((selection) => {
        const item = byId.get(selection.id);
        const reason =
          selection.tools || item?.kind === 'mcp'
            ? selectionReason(item, selection, selectionMode, catalogLoaded)
            : previewSettled
              ? t('picker.unavailable')
              : '';
        return (
          <AppTooltip
            key={selection.id}
            content={
              reason ||
              (item?.kind === 'skill'
                ? t('picker.skillHint')
                : selection.tools?.join(', ') || item?.description)
            }
          >
            <span className={`ext-chip ${reason ? 'ext-chip-unavailable' : ''}`}>
              <span aria-hidden="true">
                <ExtensionKindIcon kind={item?.kind} />
              </span>
              <span>
                {item?.name || selection.id}
                {selection.tools?.length
                  ? t('picker.toolsCount', { count: selection.tools.length })
                  : ''}
                {reason ? <small>{reason}</small> : null}
              </span>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t('picker.removeLabel', { name: item?.name || selection.id })}
                onClick={() => {
                  onChange({
                    extensionSelections: draft.extensionSelections?.filter(
                      (value) => value.id !== selection.id,
                    ),
                  });
                  editor?.focus();
                }}
              >
                <X data-icon="inline-start" aria-hidden="true" />
              </Button>
            </span>
          </AppTooltip>
        );
      })}
    </div>
  );
}

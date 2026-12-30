/**
 * @file 渲染单个代码片段的元数据编辑表单（触发前缀、简短标题、分类、说明、官方文档链接及模板/选区包裹开关）。
 * @implementation 全部采用仓内共享 Input 与 Switch 原语，零原生 checkbox/select。
 * @updated 2026-12-30T16:40:00+08:00
 */
import { normalizeSnippetPrefixes, type PluginSnippetItem } from '@shared/editor-extensions';
import { Input } from '@components/ui/input';
import { Switch } from '@components/ui/switch';
import { useUiTranslation } from '@/i18n';

export interface SnippetMetadataFormProps {
  readonly snippet: PluginSnippetItem;
  readonly readOnly: boolean;
  readonly onChange: (next: PluginSnippetItem) => void;
}

export function SnippetMetadataForm({ snippet, readOnly, onChange }: SnippetMetadataFormProps) {
  const { t } = useUiTranslation('workbench');
  const prefixText = normalizeSnippetPrefixes(snippet.prefix).join(', ');

  return (
    <div className="grid grid-cols-2 gap-2.5">
      <label className="flex flex-col gap-1 text-xs">
        <span className="font-medium text-foreground">{t('snippetStudio.field.prefix')}</span>
        <Input
          value={prefixText}
          disabled={readOnly}
          className="h-8 font-mono text-xs"
          onChange={(e) => {
            const parts = e.target.value
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            onChange({
              ...snippet,
              prefix: parts.length <= 1 ? (parts[0] ?? '') : parts,
            });
          }}
        />
      </label>

      <label className="flex flex-col gap-1 text-xs">
        <span className="font-medium text-foreground">{t('snippetStudio.field.detail')}</span>
        <Input
          value={snippet.detail ?? ''}
          disabled={readOnly}
          className="h-8 text-xs"
          onChange={(e) =>
            onChange({
              ...snippet,
              detail: e.target.value || undefined,
            })
          }
        />
      </label>

      <label className="flex flex-col gap-1 text-xs">
        <span className="font-medium text-foreground">{t('snippetStudio.field.category')}</span>
        <Input
          value={snippet.category ?? ''}
          disabled={readOnly}
          className="h-8 text-xs"
          onChange={(e) =>
            onChange({
              ...snippet,
              category: e.target.value || undefined,
            })
          }
        />
      </label>

      <label className="flex flex-col gap-1 text-xs">
        <span className="font-medium text-foreground">{t('snippetStudio.field.docsUrl')}</span>
        <Input
          value={snippet.docsUrl ?? ''}
          disabled={readOnly}
          className="h-8 font-mono text-xs"
          placeholder={t('snippetStudio.field.docsUrlPlaceholder')}
          onChange={(e) =>
            onChange({
              ...snippet,
              docsUrl: e.target.value.trim() || undefined,
            })
          }
        />
      </label>

      <label className="col-span-2 flex flex-col gap-1 text-xs">
        <span className="font-medium text-foreground">{t('snippetStudio.field.description')}</span>
        <Input
          value={snippet.description ?? ''}
          disabled={readOnly}
          className="h-8 text-xs"
          onChange={(e) =>
            onChange({
              ...snippet,
              description: e.target.value || undefined,
            })
          }
        />
      </label>

      <div className="col-span-2 flex flex-wrap items-center gap-5 pt-0.5">
        <label className="flex items-center gap-2 text-xs text-foreground">
          <Switch
            checked={Boolean(snippet.isFileTemplate)}
            disabled={readOnly}
            onCheckedChange={(checked) =>
              onChange({
                ...snippet,
                isFileTemplate: checked ? true : undefined,
              })
            }
          />
          <span>{t('snippetStudio.field.isFileTemplate')}</span>
        </label>

        <label className="flex items-center gap-2 text-xs text-foreground">
          <Switch
            checked={Boolean(snippet.supportsSurround)}
            disabled={readOnly}
            onCheckedChange={(checked) =>
              onChange({
                ...snippet,
                supportsSurround: checked ? true : undefined,
              })
            }
          />
          <span>{t('snippetStudio.field.supportsSurround')}</span>
        </label>
      </div>
    </div>
  );
}

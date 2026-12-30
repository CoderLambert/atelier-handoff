/**
 * @file 渲染单个代码片段的主属性行（触发前缀与简短标题）及可折叠的高级元数据抽屉（分类、官方文档、说明与模板/选区包裹开关）。
 * @implementation 将高频核心字段与低频元数据分层，保持编辑区以 Monaco 代码正文为视觉重心；全部复用 Input、Switch 与 Badge 原语。
 * @updated 2026-12-30T19:16:00+08:00
 */
import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { normalizeSnippetPrefixes, type PluginSnippetItem } from '@shared/editor-extensions';
import { Badge } from '@components/ui/badge';
import { Input } from '@components/ui/input';
import { Switch } from '@components/ui/switch';
import { useUiTranslation } from '@/i18n';

export interface SnippetMetadataFormProps {
  readonly snippet: PluginSnippetItem;
  readonly readOnly: boolean;
  readonly onChange: (next: PluginSnippetItem) => void;
}

export function SnippetPrimaryFields({ snippet, readOnly, onChange }: SnippetMetadataFormProps) {
  const { t } = useUiTranslation('workbench');
  const prefixText = normalizeSnippetPrefixes(snippet.prefix).join(', ');

  return (
    <div className="snippet-studio-primary-fields gap-3">
      <label className="flex min-w-0 flex-col gap-1 text-xs">
        <span className="font-medium text-muted-foreground">{t('snippetStudio.field.prefix')}</span>
        <Input
          value={prefixText}
          disabled={readOnly}
          spellCheck={false}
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

      <label className="flex min-w-0 flex-col gap-1 text-xs">
        <span className="font-medium text-muted-foreground">{t('snippetStudio.field.detail')}</span>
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
    </div>
  );
}

export function SnippetMetadataForm({ snippet, readOnly, onChange }: SnippetMetadataFormProps) {
  const { t } = useUiTranslation('workbench');
  const [expanded, setExpanded] = useState(false);

  const summaryTags: Array<{ id: string; label: string }> = [];
  if (snippet.category) summaryTags.push({ id: 'category', label: snippet.category });
  if (snippet.isFileTemplate) {
    summaryTags.push({ id: 'fileTemplate', label: t('snippetStudio.field.isFileTemplate') });
  }
  if (snippet.supportsSurround) {
    summaryTags.push({ id: 'surround', label: t('snippetStudio.field.supportsSurround') });
  }

  return (
    <div className="rounded-lg border border-border bg-muted/20">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex items-center gap-1.5">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          )}
          <span>{t('snippetStudio.advancedOptions')}</span>
        </span>
        {summaryTags.length > 0 ? (
          <span className="flex min-w-0 items-center gap-1 overflow-hidden">
            {summaryTags.map((tag) => (
              <Badge
                key={tag.id}
                variant="outline"
                className="max-w-36 truncate whitespace-nowrap px-1.5 py-0 text-xs font-normal"
              >
                {tag.label}
              </Badge>
            ))}
          </span>
        ) : null}
      </button>

      {expanded ? (
        <div className="grid grid-cols-2 gap-3 border-t border-border p-3">
          <label className="flex min-w-0 flex-col gap-1 text-xs">
            <span className="font-medium text-muted-foreground">
              {t('snippetStudio.field.category')}
            </span>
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

          <label className="flex min-w-0 flex-col gap-1 text-xs">
            <span className="font-medium text-muted-foreground">
              {t('snippetStudio.field.docsUrl')}
            </span>
            <Input
              value={snippet.docsUrl ?? ''}
              disabled={readOnly}
              spellCheck={false}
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

          <label className="col-span-2 flex min-w-0 flex-col gap-1 text-xs">
            <span className="font-medium text-muted-foreground">
              {t('snippetStudio.field.description')}
            </span>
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

          <div className="col-span-2 flex flex-wrap items-center gap-6 pt-0.5">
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
      ) : null}
    </div>
  );
}

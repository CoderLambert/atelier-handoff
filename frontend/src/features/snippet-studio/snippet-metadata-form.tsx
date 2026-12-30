/**
 * @file 渲染单个代码片段的主属性行（触发前缀与简短标题）及可折叠的高级元数据抽屉（分类、官方文档、说明与模板/选区包裹开关）。
 * @implementation 编辑态以 Textarea 替代单行说明输入并保留只读适用场景/注意事项预览；只读态以高对比度阅读卡片呈现说明文档、适用场景、注意事项与安全官方文档链接，并在抽屉内联展示只读锁原因与一键复制解锁入口。
 * @updated 2026-12-30T05:22:00-08:00
 */
import { useState } from 'react';
import { ChevronDown, ChevronRight, Copy, ExternalLink, Lock } from 'lucide-react';
import {
  normalizeSnippetPrefixes,
  type PluginSnippetItem,
  type WritableSnippetLayer,
} from '@shared/editor-extensions';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { Switch } from '@components/ui/switch';
import { Textarea } from '@components/ui/textarea';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';
import { SnippetImportsEditor } from './snippet-imports-editor';

function resolveSafeHttpUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export interface SnippetMetadataFormProps {
  readonly snippet: PluginSnippetItem;
  readonly readOnly: boolean;
  readonly onChange: (next: PluginSnippetItem) => void;
  readonly language?: string;
  readonly projectId?: string | null;
  readonly onCloneToLayer?: (scope: WritableSnippetLayer) => void;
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

export function SnippetMetadataForm({
  snippet,
  readOnly,
  onChange,
  language,
  projectId,
  onCloneToLayer,
}: SnippetMetadataFormProps) {
  const { t } = useUiTranslation('workbench');
  const hasDocumentation = Boolean(
    snippet.description?.trim() ||
    snippet.docsUrl?.trim() ||
    snippet.whenToUse?.trim() ||
    (snippet.notes && snippet.notes.length > 0) ||
    (snippet.imports && snippet.imports.length > 0),
  );
  const [expanded, setExpanded] = useState(hasDocumentation);

  const safeDocsUrl = resolveSafeHttpUrl(snippet.docsUrl);
  const rawDocsUrl = snippet.docsUrl?.trim() ?? '';
  const lockReason = t('snippetStudio.readonlyFieldsReason');
  const notes = snippet.notes?.filter((n) => n.trim().length > 0) ?? [];
  const hasGuidanceContext = Boolean(snippet.whenToUse?.trim() || notes.length > 0);

  const summaryTags: Array<{ id: string; label: string }> = [];
  if (snippet.category) summaryTags.push({ id: 'category', label: snippet.category });
  if (snippet.isFileTemplate) {
    summaryTags.push({ id: 'fileTemplate', label: t('snippetStudio.field.isFileTemplate') });
  }
  if (snippet.supportsSurround) {
    summaryTags.push({ id: 'surround', label: t('snippetStudio.field.supportsSurround') });
  }
  if (snippet.imports && snippet.imports.length > 0) {
    summaryTags.push({
      id: 'imports',
      label: t('snippetStudio.imports.badge', { count: snippet.imports.length }),
    });
  }

  return (
    <div className="rounded-lg border border-border bg-muted/20">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {expanded ? (
            <ChevronDown
              className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          ) : (
            <ChevronRight
              className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          )}
          <span className="whitespace-nowrap">{t('snippetStudio.advancedOptions')}</span>
          {readOnly ? (
            <Badge
              variant="outline"
              className="gap-1 whitespace-nowrap px-1.5 py-0 text-xs font-normal text-muted-foreground"
            >
              <Lock className="h-3 w-3" aria-hidden="true" />
              {t('snippetStudio.readonlyBadge')}
            </Badge>
          ) : null}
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
        <div className="flex flex-col gap-3 border-t border-border p-3.5">
          {readOnly ? (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/80 bg-background/80 px-2.5 py-2 text-xs text-muted-foreground"
              role="note"
            >
              <span className="flex min-w-0 flex-1 items-start gap-1.5 leading-relaxed">
                <Lock
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span>{lockReason}</span>
              </span>
              {onCloneToLayer ? (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="h-6 shrink-0 whitespace-nowrap text-xs"
                  onClick={() => onCloneToLayer(projectId ? 'project' : 'user')}
                >
                  <Copy className="mr-1 h-3 w-3" aria-hidden="true" />
                  {t('snippetStudio.readonlyCloneShort')}
                </Button>
              ) : null}
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <div className="flex min-w-0 flex-col gap-1 text-xs">
              <span className="font-medium text-muted-foreground">
                {t('snippetStudio.field.category')}
              </span>
              {readOnly ? (
                <div className="snippet-studio-readonly-val">
                  {snippet.category ? (
                    <span className="truncate">{snippet.category}</span>
                  ) : (
                    <span className="text-muted-foreground">
                      {t('snippetStudio.field.emptyValue')}
                    </span>
                  )}
                </div>
              ) : (
                <Input
                  value={snippet.category ?? ''}
                  className="h-8 text-xs"
                  onChange={(e) =>
                    onChange({
                      ...snippet,
                      category: e.target.value || undefined,
                    })
                  }
                />
              )}
            </div>

            <div className="flex min-w-0 flex-col gap-1 text-xs">
              <span className="font-medium text-muted-foreground">
                {t('snippetStudio.field.docsUrl')}
              </span>
              {readOnly ? (
                <div className="snippet-studio-readonly-val">
                  {safeDocsUrl ? (
                    <AppTooltip content={safeDocsUrl}>
                      <a
                        href={safeDocsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="snippet-studio-doc-link"
                      >
                        <span className="truncate">{safeDocsUrl}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                      </a>
                    </AppTooltip>
                  ) : rawDocsUrl ? (
                    <span className="truncate font-mono text-muted-foreground">{rawDocsUrl}</span>
                  ) : (
                    <span className="text-muted-foreground">
                      {t('snippetStudio.field.emptyValue')}
                    </span>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <Input
                    value={snippet.docsUrl ?? ''}
                    spellCheck={false}
                    className="h-8 min-w-0 flex-1 font-mono text-xs"
                    placeholder={t('snippetStudio.field.docsUrlPlaceholder')}
                    onChange={(e) =>
                      onChange({
                        ...snippet,
                        docsUrl: e.target.value.trim() || undefined,
                      })
                    }
                  />
                  {safeDocsUrl ? (
                    <AppTooltip content={t('snippetStudio.field.openDocs')}>
                      <a
                        href={safeDocsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={t('snippetStudio.field.openDocs')}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    </AppTooltip>
                  ) : null}
                </div>
              )}
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-1 text-xs">
            <span className="font-medium text-muted-foreground">
              {t('snippetStudio.field.description')}
            </span>
            {readOnly ? (
              <div className="snippet-studio-doc-card">
                {snippet.description?.trim() ? (
                  <p className="whitespace-pre-wrap break-words">{snippet.description}</p>
                ) : (
                  <p className="text-muted-foreground">{t('snippetStudio.field.emptyValue')}</p>
                )}
                {snippet.whenToUse?.trim() ? (
                  <div className="snippet-studio-doc-section">
                    <div className="font-medium text-muted-foreground">
                      {t('snippetStudio.field.whenToUse')}
                    </div>
                    <p className="mt-0.5 break-words leading-relaxed text-foreground">
                      {snippet.whenToUse}
                    </p>
                  </div>
                ) : null}
                {notes.length > 0 ? (
                  <div className="snippet-studio-doc-section">
                    <div className="font-medium text-muted-foreground">
                      {t('snippetStudio.field.notes')}
                    </div>
                    <ul className="snippet-studio-doc-notes">
                      {notes.map((note, idx) => (
                        <li key={idx} className="break-words leading-relaxed text-foreground">
                          {note}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : (
              <>
                <Textarea
                  rows={3}
                  value={snippet.description ?? ''}
                  placeholder={t('snippetStudio.field.descriptionPlaceholder')}
                  className="min-h-20 text-xs leading-relaxed"
                  onChange={(e) =>
                    onChange({
                      ...snippet,
                      description: e.target.value || undefined,
                    })
                  }
                />
                {hasGuidanceContext ? (
                  <div className="snippet-studio-doc-card mt-1.5">
                    {snippet.whenToUse?.trim() ? (
                      <div>
                        <div className="font-medium text-muted-foreground">
                          {t('snippetStudio.field.whenToUse')}
                        </div>
                        <p className="mt-0.5 break-words leading-relaxed text-foreground">
                          {snippet.whenToUse}
                        </p>
                      </div>
                    ) : null}
                    {notes.length > 0 ? (
                      <div
                        className={snippet.whenToUse?.trim() ? 'snippet-studio-doc-section' : ''}
                      >
                        <div className="font-medium text-muted-foreground">
                          {t('snippetStudio.field.notes')}
                        </div>
                        <ul className="snippet-studio-doc-notes">
                          {notes.map((note, idx) => (
                            <li key={idx} className="break-words leading-relaxed text-foreground">
                              {note}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </>
            )}
          </div>

          <SnippetImportsEditor
            imports={snippet.imports ?? []}
            {...(language ? { language } : {})}
            readOnly={readOnly}
            onChange={(nextImports) =>
              onChange({
                ...snippet,
                ...(nextImports ? { imports: [...nextImports] } : { imports: undefined }),
              })
            }
          />

          <div className="flex flex-wrap items-center gap-6 pt-0.5">
            {readOnly ? (
              <>
                <AppTooltip content={lockReason}>
                  <span className="inline-flex cursor-not-allowed items-center gap-2 text-xs text-muted-foreground">
                    <Switch
                      checked={Boolean(snippet.isFileTemplate)}
                      disabled
                      aria-label={t('snippetStudio.field.isFileTemplate')}
                      onCheckedChange={() => {}}
                    />
                    <span>{t('snippetStudio.field.isFileTemplate')}</span>
                  </span>
                </AppTooltip>
                <AppTooltip content={lockReason}>
                  <span className="inline-flex cursor-not-allowed items-center gap-2 text-xs text-muted-foreground">
                    <Switch
                      checked={Boolean(snippet.supportsSurround)}
                      disabled
                      aria-label={t('snippetStudio.field.supportsSurround')}
                      onCheckedChange={() => {}}
                    />
                    <span>{t('snippetStudio.field.supportsSurround')}</span>
                  </span>
                </AppTooltip>
              </>
            ) : (
              <>
                <label className="flex items-center gap-2 text-xs text-foreground">
                  <Switch
                    checked={Boolean(snippet.isFileTemplate)}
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
                    onCheckedChange={(checked) =>
                      onChange({
                        ...snippet,
                        supportsSurround: checked ? true : undefined,
                      })
                    }
                  />
                  <span>{t('snippetStudio.field.supportsSurround')}</span>
                </label>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

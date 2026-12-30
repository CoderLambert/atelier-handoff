/**
 * @file 渲染代码片段声明式自动导入（Auto Imports）的结构化编辑列表与只读预览卡片。
 * @implementation 严格复用设计系统 Input / Button / Badge / Switch / AppTooltip 控件（零原生 select/checkbox/title），支持模块路径、具名导入、默认导入、命名空间导入、type-only 与 side-effect 切换，并自动约束 sideEffect / namespace 互斥规则。
 * @updated 2026-12-30T05:22:00-08:00
 */
import { PackagePlus, Plus, Trash2 } from 'lucide-react';
import { MAX_SNIPPET_IMPORTS, type SnippetImportSpec } from '@shared/editor-extensions';
import { formatImportSpecPreview } from '@components/code/extensions/snippet-pack';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { Switch } from '@components/ui/switch';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';

export interface SnippetImportsEditorProps {
  readonly imports: readonly SnippetImportSpec[];
  readonly language?: string;
  readonly readOnly: boolean;
  readonly onChange: (next: readonly SnippetImportSpec[] | undefined) => void;
}

function normalizeNextImports(
  list: readonly SnippetImportSpec[],
): readonly SnippetImportSpec[] | undefined {
  return list.length > 0 ? list : undefined;
}

export function SnippetImportsEditor({
  imports,
  language = 'typescript',
  readOnly,
  onChange,
}: SnippetImportsEditorProps) {
  const { t } = useUiTranslation('workbench');
  const canAdd = !readOnly && imports.length < MAX_SNIPPET_IMPORTS;

  const handleAdd = () => {
    if (!canAdd) return;
    const defaultModule = language === 'python' ? 'typing' : language === 'vue' ? 'vue' : 'react';
    const nextItem: SnippetImportSpec = {
      module: defaultModule,
      named: [language === 'python' ? 'Any' : language === 'vue' ? 'ref' : 'useState'],
    };
    onChange([...imports, nextItem]);
  };

  const handleUpdate = (index: number, nextItem: SnippetImportSpec) => {
    const next = imports.map((item, idx) => (idx === index ? nextItem : item));
    onChange(normalizeNextImports(next));
  };

  const handleRemove = (index: number) => {
    const next = imports.filter((_, idx) => idx !== index);
    onChange(normalizeNextImports(next));
  };

  return (
    <div className="flex min-w-0 flex-col gap-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-medium text-muted-foreground">
          <PackagePlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t('snippetStudio.field.imports')}</span>
          <Badge variant="outline" className="px-1.5 py-0 text-xs font-normal tabular-nums">
            {imports.length}/{MAX_SNIPPET_IMPORTS}
          </Badge>
        </span>
        {!readOnly ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={!canAdd}
            className="h-6 gap-1 whitespace-nowrap text-xs"
            onClick={handleAdd}
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            {t('snippetStudio.imports.add')}
          </Button>
        ) : null}
      </div>

      {imports.length === 0 ? (
        <p className="rounded-md border border-dashed border-border/80 px-2.5 py-2 text-xs text-muted-foreground">
          {t('snippetStudio.imports.empty')}
        </p>
      ) : readOnly ? (
        <ul className="flex flex-col gap-1.5">
          {imports.map((spec, idx) => (
            <li
              key={`${spec.module}-${idx}`}
              className="flex items-center justify-between gap-2 rounded-md border border-border/80 bg-background px-2.5 py-1.5 font-mono text-xs text-foreground"
            >
              <span className="min-w-0 flex-1 truncate">
                {formatImportSpecPreview(spec, language)}
              </span>
              {spec.isTypeOnly ? (
                <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-xs font-normal">
                  {t('snippetStudio.imports.typeBadge')}
                </Badge>
              ) : null}
              {spec.sideEffect ? (
                <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-xs font-normal">
                  {t('snippetStudio.imports.sideEffectBadge')}
                </Badge>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex flex-col gap-2">
          {imports.map((spec, idx) => {
            const isSideEffect = Boolean(spec.sideEffect);
            const hasNamespace = Boolean(spec.namespace?.trim());
            const namedText = spec.named?.join(', ') ?? '';

            return (
              <div
                key={idx}
                className="flex flex-col gap-2 rounded-md border border-border bg-background p-2.5"
              >
                <div className="flex items-end gap-2">
                  <label className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-xs text-muted-foreground">
                      {t('snippetStudio.imports.module')}
                    </span>
                    <Input
                      value={spec.module}
                      spellCheck={false}
                      placeholder={t('snippetStudio.imports.modulePlaceholder')}
                      className="h-7 font-mono text-xs"
                      onChange={(e) =>
                        handleUpdate(idx, {
                          ...spec,
                          module: e.target.value,
                        })
                      }
                    />
                  </label>

                  <label className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-xs text-muted-foreground">
                      {t('snippetStudio.imports.named')}
                    </span>
                    <Input
                      value={namedText}
                      disabled={isSideEffect || hasNamespace}
                      spellCheck={false}
                      placeholder={t('snippetStudio.imports.namedPlaceholder')}
                      className="h-7 font-mono text-xs"
                      onChange={(e) => {
                        const parts = e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean);
                        const next: SnippetImportSpec = {
                          ...spec,
                          ...(parts.length > 0 ? { named: parts } : {}),
                        };
                        if (parts.length === 0) {
                          delete (next as { named?: string[] }).named;
                        }
                        handleUpdate(idx, next);
                      }}
                    />
                  </label>

                  <AppTooltip content={t('snippetStudio.imports.remove')}>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={t('snippetStudio.imports.remove')}
                      className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                      onClick={() => handleRemove(idx)}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </AppTooltip>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="flex min-w-0 flex-col gap-1">
                    <span className="text-xs text-muted-foreground">
                      {t('snippetStudio.imports.default')}
                    </span>
                    <Input
                      value={spec.default ?? ''}
                      disabled={isSideEffect}
                      spellCheck={false}
                      placeholder={t('snippetStudio.imports.defaultPlaceholder')}
                      className="h-7 font-mono text-xs"
                      onChange={(e) => {
                        const val = e.target.value.trim();
                        const next: SnippetImportSpec = {
                          ...spec,
                          ...(val ? { default: val } : {}),
                        };
                        if (!val) {
                          delete (next as { default?: string }).default;
                        }
                        handleUpdate(idx, next);
                      }}
                    />
                  </label>

                  <label className="flex min-w-0 flex-col gap-1">
                    <span className="text-xs text-muted-foreground">
                      {t('snippetStudio.imports.namespace')}
                    </span>
                    <Input
                      value={spec.namespace ?? ''}
                      disabled={isSideEffect}
                      spellCheck={false}
                      placeholder={t('snippetStudio.imports.namespacePlaceholder')}
                      className="h-7 font-mono text-xs"
                      onChange={(e) => {
                        const val = e.target.value.trim();
                        const next: SnippetImportSpec = {
                          ...spec,
                          ...(val ? { namespace: val } : {}),
                        };
                        if (val) {
                          delete (next as { named?: string[] }).named;
                        } else {
                          delete (next as { namespace?: string }).namespace;
                        }
                        handleUpdate(idx, next);
                      }}
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex items-center gap-1.5 text-xs text-foreground">
                      <Switch
                        checked={Boolean(spec.isTypeOnly)}
                        disabled={isSideEffect}
                        onCheckedChange={(checked) => {
                          const next: SnippetImportSpec = {
                            ...spec,
                            ...(checked ? { isTypeOnly: true } : {}),
                          };
                          if (!checked) {
                            delete (next as { isTypeOnly?: boolean }).isTypeOnly;
                          }
                          handleUpdate(idx, next);
                        }}
                      />
                      <span>{t('snippetStudio.imports.isTypeOnly')}</span>
                    </label>

                    <label className="flex items-center gap-1.5 text-xs text-foreground">
                      <Switch
                        checked={isSideEffect}
                        onCheckedChange={(checked) => {
                          if (checked) {
                            handleUpdate(idx, {
                              module: spec.module,
                              sideEffect: true,
                            });
                          } else {
                            handleUpdate(idx, {
                              module: spec.module,
                              named: ['symbol'],
                            });
                          }
                        }}
                      />
                      <span>{t('snippetStudio.imports.sideEffect')}</span>
                    </label>
                  </div>

                  <span className="max-w-full truncate font-mono text-xs text-muted-foreground">
                    {formatImportSpecPreview(spec, language)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

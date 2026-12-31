/**
 * @file 渲染代码片段工作台中间主编辑区，包括紧凑包上下文栏、单行可滚动片段标签条、核心字段+Monaco代码正文与可折叠高级元数据。
 * @implementation 可视化模式按当前片段挂载模型预览，仅在用户明确采纳时通过现有正文编辑回调修改本地草稿。
 * @updated 2026-12-31T22:57:00+08:00
 */
import { lazy, Suspense, useRef, type KeyboardEvent } from 'react';
import { Copy, Lock, Plus, Trash2 } from 'lucide-react';
import {
  normalizeSnippetBody,
  normalizeSnippetPrefixes,
  type PluginSnippetItem,
  type SnippetPackFile,
  type WritableSnippetLayer,
} from '@shared/editor-extensions';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { SegmentedRadioGroup } from '@components/ui/segmented-radio-group';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';
import { SnippetBodyEditor } from './snippet-body-editor';
import { SnippetGeneration } from './snippet-generation';
import { SnippetMetadataForm, SnippetPrimaryFields } from './snippet-metadata-form';

const CodeEditorMonaco = lazy(() => import('@components/code/code-editor-monaco'));

export interface SnippetPackEditorProps {
  readonly draftPack: SnippetPackFile;
  readonly isReadOnly: boolean;
  readonly isNewDraft: boolean;
  readonly projectId: string | null;
  readonly previewVersion?: string;
  readonly draftScope: WritableSnippetLayer;
  readonly onDraftScopeChange: (scope: WritableSnippetLayer) => void;
  readonly onCloneToLayer: (scope: WritableSnippetLayer) => void;
  readonly editorMode: 'visual' | 'json';
  readonly rawJsonText: string;
  readonly selectedSnippetIdx: number;
  readonly onEditorModeChange: (mode: 'visual' | 'json') => void;
  readonly onRawJsonChange: (next: string) => void;
  readonly onUpdatePackMeta: (patch: Partial<SnippetPackFile>) => void;
  readonly onSelectSnippet: (index: number) => void;
  readonly onUpdateSnippet: (snippet: PluginSnippetItem) => void;
  readonly onAddSnippet: () => void;
  readonly onRemoveSnippet: (index: number) => void;
}

export function SnippetPackEditor({
  draftPack,
  isReadOnly,
  isNewDraft,
  projectId,
  previewVersion,
  draftScope,
  onDraftScopeChange,
  onCloneToLayer,
  editorMode,
  rawJsonText,
  selectedSnippetIdx,
  onEditorModeChange,
  onRawJsonChange,
  onUpdatePackMeta,
  onSelectSnippet,
  onUpdateSnippet,
  onAddSnippet,
  onRemoveSnippet,
}: SnippetPackEditorProps) {
  const { t } = useUiTranslation('workbench');
  const snippetTabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeSnippet = draftPack.snippets[selectedSnippetIdx] ?? null;
  const activeLanguage = draftPack.languages[0] ?? 'typescript';

  const handleSnippetTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const count = draftPack.snippets.length;
    if (count <= 1) return;
    let nextIdx = idx;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % count;
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + count) % count;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = count - 1;
    else return;
    event.preventDefault();
    onSelectSnippet(nextIdx);
    snippetTabRefs.current[nextIdx]?.focus();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-2.5 border-b border-border bg-card/40 px-4 py-3">
        {isReadOnly ? (
          <div className="flex flex-col gap-2">
            <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{t('snippetStudio.readonlyNotice')}</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="whitespace-nowrap"
                  onClick={() => onCloneToLayer('user')}
                >
                  <Copy className="mr-1 h-3 w-3" aria-hidden="true" />
                  {t('snippetStudio.cloneToUser')}
                </Button>
                {projectId ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="whitespace-nowrap"
                    onClick={() => onCloneToLayer('project')}
                  >
                    <Copy className="mr-1 h-3 w-3" aria-hidden="true" />
                    {t('snippetStudio.cloneToProject')}
                  </Button>
                ) : null}
              </div>
              <SegmentedRadioGroup
                ariaLabel={t('snippetStudio.editorModeAria')}
                size="xs"
                value={editorMode}
                options={[
                  { value: 'visual', label: t('snippetStudio.tab.editor') },
                  { value: 'json', label: t('snippetStudio.tab.json') },
                ]}
                onChange={onEditorModeChange}
              />
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {isNewDraft ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t('snippetStudio.scopeLabel')}
                  </span>
                  <SegmentedRadioGroup
                    ariaLabel={t('snippetStudio.scopeLabel')}
                    size="xs"
                    value={draftScope}
                    options={[
                      { value: 'user', label: t('snippetStudio.layer.user') },
                      ...(projectId
                        ? [{ value: 'project' as const, label: t('snippetStudio.layer.project') }]
                        : []),
                    ]}
                    onChange={onDraftScopeChange}
                  />
                </div>
              ) : (
                <span className="font-mono text-xs text-muted-foreground">{draftPack.id}</span>
              )}
              <SegmentedRadioGroup
                ariaLabel={t('snippetStudio.editorModeAria')}
                size="xs"
                value={editorMode}
                options={[
                  { value: 'visual', label: t('snippetStudio.tab.editor') },
                  { value: 'json', label: t('snippetStudio.tab.json') },
                ]}
                onChange={onEditorModeChange}
              />
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <label className="flex min-w-0 flex-col gap-1">
                <span className="text-xs font-medium text-muted-foreground">
                  {t('snippetStudio.field.packId')}
                </span>
                <Input
                  value={draftPack.id}
                  readOnly={!isNewDraft}
                  spellCheck={false}
                  className="h-7 font-mono text-xs"
                  onChange={(e) => onUpdatePackMeta({ id: e.target.value })}
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                <span className="text-xs font-medium text-muted-foreground">
                  {t('snippetStudio.field.packName')}
                </span>
                <Input
                  value={draftPack.name}
                  className="h-7 text-xs"
                  onChange={(e) => onUpdatePackMeta({ name: e.target.value })}
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                <span className="text-xs font-medium text-muted-foreground">
                  {t('snippetStudio.field.languages')}
                </span>
                <Input
                  value={draftPack.languages.join(', ')}
                  spellCheck={false}
                  className="h-7 font-mono text-xs"
                  onChange={(e) =>
                    onUpdatePackMeta({
                      languages: e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </label>
            </div>
          </div>
        )}
      </div>

      {editorMode === 'json' ? (
        <div className="min-h-0 flex-1 p-4">
          <div className="h-full overflow-hidden rounded-lg border border-border">
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  {t('loading')}
                </div>
              }
            >
              <CodeEditorMonaco
                value={rawJsonText}
                filePath={`snippet-studio://${draftPack.id}.json`}
                language="json"
                readOnly={isReadOnly}
                minimap={false}
                wrapLines
                height="100%"
                onChange={onRawJsonChange}
              />
            </Suspense>
          </div>
        </div>
      ) : (
        <>
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-muted/20 px-4 py-2">
            <div
              className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto pb-0.5"
              role="tablist"
              aria-label={t('snippetStudio.snippetListAria')}
            >
              {draftPack.snippets.map((item, idx) => {
                const primary = normalizeSnippetPrefixes(item.prefix)[0] ?? `#${idx + 1}`;
                const active = idx === selectedSnippetIdx;
                return (
                  <div key={item.id ?? `${primary}-${idx}`} className="flex shrink-0 items-center">
                    <button
                      ref={(el) => {
                        snippetTabRefs.current[idx] = el;
                      }}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      tabIndex={active ? 0 : -1}
                      onClick={() => onSelectSnippet(idx)}
                      onKeyDown={(ev) => handleSnippetTabKeyDown(ev, idx)}
                      className={`inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 font-mono text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        active
                          ? 'border-primary/40 bg-background font-medium text-foreground shadow-2xs'
                          : 'border-transparent text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                      }`}
                    >
                      <span>{primary}</span>
                      {item.supportsSurround ? (
                        <Badge variant="outline" className="px-1 py-0 text-xs">
                          {t('snippetStudio.surroundBadge')}
                        </Badge>
                      ) : null}
                    </button>
                  </div>
                );
              })}
            </div>

            {!isReadOnly ? (
              <div className="flex shrink-0 items-center gap-1">
                {draftPack.snippets.length > 1 ? (
                  <AppTooltip content={t('snippetStudio.removeSnippet')}>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={t('snippetStudio.removeSnippet')}
                      className="text-muted-foreground hover:text-destructive"
                      onClick={() => onRemoveSnippet(selectedSnippetIdx)}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </AppTooltip>
                ) : null}
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="h-7 shrink-0 gap-1 whitespace-nowrap text-xs"
                  onClick={onAddSnippet}
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  {t('snippetStudio.newSnippet')}
                </Button>
              </div>
            ) : null}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {activeSnippet ? (
              <div className="flex flex-col gap-4">
                <SnippetPrimaryFields
                  snippet={activeSnippet}
                  readOnly={isReadOnly}
                  onChange={onUpdateSnippet}
                />
                {!projectId ? (
                  <p className="text-xs text-muted-foreground">
                    {t('snippetStudio.generate.noProject')}
                  </p>
                ) : previewVersion ? (
                  <SnippetGeneration
                    key={JSON.stringify([
                      projectId,
                      draftScope,
                      draftPack.id,
                      selectedSnippetIdx,
                      isReadOnly,
                    ])}
                    projectId={projectId}
                    baseline={previewVersion}
                    pack={draftPack}
                    snippet={activeSnippet}
                    onAccept={isReadOnly ? undefined : onUpdateSnippet}
                  />
                ) : null}
                <SnippetBodyEditor
                  value={normalizeSnippetBody(activeSnippet.body)}
                  language={activeLanguage}
                  snippetKey={`${draftPack.id}-${selectedSnippetIdx}`}
                  readOnly={isReadOnly}
                  onChange={(nextBody) =>
                    onUpdateSnippet({
                      ...activeSnippet,
                      body: nextBody.split('\n'),
                    })
                  }
                />
                <SnippetMetadataForm
                  key={`${draftPack.id}-${selectedSnippetIdx}`}
                  snippet={activeSnippet}
                  language={activeLanguage}
                  readOnly={isReadOnly}
                  projectId={projectId}
                  onCloneToLayer={onCloneToLayer}
                  onChange={onUpdateSnippet}
                />
              </div>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}

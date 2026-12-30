/**
 * @file 渲染代码片段工作台中间主编辑区，包括包级元信息、Visual/JSON 视图切换与单条片段编辑器。
 * @implementation 复用 CodeEditorMonaco、SegmentedRadioGroup、SnippetMetadataForm 与 SnippetBodyEditor，保持主弹窗文件职责清晰。
 * @updated 2026-12-30T17:05:00+08:00
 */
import { lazy, Suspense } from 'react';
import { Copy, Plus, Trash2 } from 'lucide-react';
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
import { useUiTranslation } from '@/i18n';
import { SnippetBodyEditor } from './snippet-body-editor';
import { SnippetMetadataForm } from './snippet-metadata-form';

const CodeEditorMonaco = lazy(() => import('@components/code/code-editor-monaco'));

export interface SnippetPackEditorProps {
  readonly draftPack: SnippetPackFile;
  readonly isReadOnly: boolean;
  readonly isNewDraft: boolean;
  readonly projectId: string | null;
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
  const activeSnippet = draftPack.snippets[selectedSnippetIdx] ?? null;
  const activeLanguage = draftPack.languages[0] ?? 'typescript';

  return (
    <div className="flex flex-col gap-3">
      {isReadOnly ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
          <span className="text-muted-foreground">{t('snippetStudio.readonlyNotice')}</span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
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
                onClick={() => onCloneToLayer('project')}
              >
                <Copy className="mr-1 h-3 w-3" aria-hidden="true" />
                {t('snippetStudio.cloneToProject')}
              </Button>
            ) : null}
          </div>
        </div>
      ) : isNewDraft ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2">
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
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">
              {t('snippetStudio.field.packId')}
            </span>
            <Input
              value={draftPack.id}
              readOnly={isReadOnly || !isNewDraft}
              spellCheck={false}
              className="h-8 font-mono text-xs"
              onChange={(e) => onUpdatePackMeta({ id: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">
              {t('snippetStudio.field.packName')}
            </span>
            <Input
              value={draftPack.name}
              readOnly={isReadOnly}
              className="h-8 text-xs"
              onChange={(e) => onUpdatePackMeta({ name: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">
              {t('snippetStudio.field.languages')}
            </span>
            <Input
              value={draftPack.languages.join(', ')}
              readOnly={isReadOnly}
              spellCheck={false}
              className="h-8 font-mono text-xs"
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

      {editorMode === 'json' ? (
        <div className="h-[52vh] overflow-hidden rounded-lg border border-border">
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
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1.5 border-y border-border py-2">
            {draftPack.snippets.map((item, idx) => {
              const primary = normalizeSnippetPrefixes(item.prefix)[0] ?? `#${idx + 1}`;
              const active = idx === selectedSnippetIdx;
              return (
                <div key={item.id ?? `${primary}-${idx}`} className="flex items-center">
                  <Button
                    type="button"
                    size="xs"
                    variant={active ? 'secondary' : 'outline'}
                    className="h-6 gap-1 font-mono text-xs"
                    onClick={() => onSelectSnippet(idx)}
                  >
                    <span>{primary}</span>
                    {item.supportsSurround ? (
                      <Badge variant="outline" className="px-1 py-0 text-xs">
                        {t('snippetStudio.surroundBadge')}
                      </Badge>
                    ) : null}
                  </Button>
                  {!isReadOnly && draftPack.snippets.length > 1 && active ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      aria-label={t('snippetStudio.removeSnippet')}
                      className="ml-0.5 h-6 px-1 text-muted-foreground hover:text-destructive"
                      onClick={() => onRemoveSnippet(idx)}
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
              );
            })}
            {!isReadOnly ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-6 gap-1 text-xs"
                onClick={onAddSnippet}
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                {t('snippetStudio.newSnippet')}
              </Button>
            ) : null}
          </div>

          {activeSnippet ? (
            <div className="flex flex-col gap-3">
              <SnippetMetadataForm
                snippet={activeSnippet}
                readOnly={isReadOnly}
                onChange={onUpdateSnippet}
              />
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
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

/**
 * @file 装配代码片段工作台（Snippet Studio）主弹窗，支持四源片段浏览、可视化编辑、真实 Monaco 语法高亮、实时诊断预览与 VS Code 双向导入导出。
 * @implementation 复用 Dialog、CodeEditorMonaco、PackSidebar、SnippetMetadataForm、SnippetBodyEditor、SnippetPreviewPane 与 hostToastStore，严格遵守乐观并发锁（expectedSha256）与无原生控件门禁。
 * @updated 2026-12-30T16:46:00+08:00
 */
import { useEffect, useMemo, useState } from 'react';
import { Copy, Download, Save, Trash2 } from 'lucide-react';
import {
  diagnoseSnippetItem,
  type PluginSnippetItem,
  type SnippetPackFile,
  type SnippetPackSourceLayer,
  type SnippetPackSummary,
  type WritableSnippetLayer,
} from '@shared/editor-extensions';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { SegmentedRadioGroup } from '@components/ui/segmented-radio-group';
import { hostToastStore } from '@components/ui/toast-store';
import { AppTooltip } from '@components/ui/tooltip';
import { translateError, useUiTranslation } from '@/i18n';
import {
  useDeleteSnippetPack,
  useExportVscodeSnippetPack,
  useSnippetPackDetail,
  useSnippetPacks,
  useUpsertSnippetPack,
} from '@/use-query/snippets';
import { PackSidebar, packKeyOf, type LayerFilter } from './pack-sidebar';
import { SnippetPackEditor } from './snippet-pack-editor';
import { SnippetPreviewPane } from './snippet-preview-pane';
import {
  closeSnippetStudio,
  useSnippetStudioState,
} from '@/app/editor-extensions/snippet-studio-store';
import { VscodeImportDialog } from './vscode-import-dialog';

function createBlankSnippet(language: string, initialBody?: string): PluginSnippetItem {
  const suffix = Math.random().toString(36).slice(2, 6);
  return {
    id: `custom.${suffix}`,
    prefix: `snip${suffix}`,
    detail: 'New Snippet',
    body: initialBody ?? `// ${language} snippet\n$0`,
  };
}

function createBlankPack(language: string, initialBody?: string): SnippetPackFile {
  const slug = `custom-${Date.now().toString(36).slice(-4)}`;
  return {
    schemaVersion: 2,
    id: slug,
    name: 'Custom Snippets',
    languages: [language || 'typescript'],
    enabled: true,
    snippets: [createBlankSnippet(language || 'typescript', initialBody)],
  };
}

export interface SnippetStudioDialogProps {
  readonly activeProjectId?: string | null;
}

export function SnippetStudioDialog({ activeProjectId = null }: SnippetStudioDialogProps) {
  const { t } = useUiTranslation('workbench');
  const { open, seed } = useSnippetStudioState();
  const projectId = seed?.projectId ?? activeProjectId;

  const [layerFilter, setLayerFilter] = useState<LayerFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLayer, setSelectedLayer] = useState<SnippetPackSourceLayer | null>(null);
  const [selectedPackId, setSelectedPackId] = useState<string | null>(null);
  const [draftScope, setDraftScope] = useState<WritableSnippetLayer>('user');
  const [draftPack, setDraftPack] = useState<SnippetPackFile | null>(null);
  const [draftSha256, setDraftSha256] = useState<string | null>(null);
  const [isNewDraft, setIsNewDraft] = useState(false);
  const [selectedSnippetIdx, setSelectedSnippetIdx] = useState(0);
  const [editorMode, setEditorMode] = useState<'visual' | 'json'>('visual');
  const [rawJsonText, setRawJsonText] = useState('');
  const [importOpen, setImportOpen] = useState(false);

  const packsQuery = useSnippetPacks(projectId, open);
  const detailQuery = useSnippetPackDetail(
    selectedLayer,
    selectedPackId,
    projectId,
    open && !isNewDraft,
  );
  const upsertMutation = useUpsertSnippetPack();
  const deleteMutation = useDeleteSnippetPack();
  const exportMutation = useExportVscodeSnippetPack();

  const packs = useMemo(() => packsQuery.data?.packs ?? [], [packsQuery.data?.packs]);

  // Initialize from seed or default first pack when opened
  useEffect(() => {
    if (!open) return;
    if (seed?.selectionBody) {
      const lang = seed.initialLanguage || 'typescript';
      const blank = createBlankPack(lang, seed.selectionBody);
      setIsNewDraft(true);
      setDraftScope(projectId ? 'project' : 'user');
      setDraftPack(blank);
      setDraftSha256(null);
      setSelectedLayer(null);
      setSelectedPackId(null);
      setSelectedSnippetIdx(0);
      setRawJsonText(JSON.stringify(blank, null, 2));
      return;
    }
    if (seed?.initialPackId && packs.length > 0) {
      const match = packs.find(
        (p) => p.id === seed.initialPackId && (!seed.initialLayer || p.layer === seed.initialLayer),
      );
      if (match) {
        setIsNewDraft(false);
        setSelectedLayer(match.layer);
        setSelectedPackId(match.id);
        return;
      }
    }
    if (!selectedPackId && !isNewDraft && packs.length > 0) {
      const first = packs[0];
      if (first) {
        setSelectedLayer(first.layer);
        setSelectedPackId(first.id);
      }
    }
  }, [open, seed, packs, selectedPackId, isNewDraft, projectId]);

  // Sync loaded pack detail into editable draft
  useEffect(() => {
    if (isNewDraft || !detailQuery.data) return;
    setDraftPack(detailQuery.data.pack);
    setDraftSha256(detailQuery.data.sha256);
    if (detailQuery.data.layer === 'user' || detailQuery.data.layer === 'project') {
      setDraftScope(detailQuery.data.layer);
    }
    setSelectedSnippetIdx(0);
    setRawJsonText(JSON.stringify(detailQuery.data.pack, null, 2));
  }, [detailQuery.data, isNewDraft]);

  const isReadOnly = !isNewDraft && (detailQuery.data?.readonly ?? true);
  const activeSnippet = draftPack?.snippets[selectedSnippetIdx] ?? null;
  const activeLanguage = draftPack?.languages[0] ?? 'typescript';
  const liveDiagnostics = useMemo(() => {
    if (!draftPack || !activeSnippet) return [];
    return diagnoseSnippetItem(activeSnippet, draftPack.languages);
  }, [draftPack, activeSnippet]);

  const handleSelectPack = (pack: SnippetPackSummary) => {
    setIsNewDraft(false);
    setSelectedLayer(pack.layer);
    setSelectedPackId(pack.id);
    setEditorMode('visual');
  };

  const handleCreateNewPack = () => {
    const lang = seed?.initialLanguage || 'typescript';
    const blank = createBlankPack(lang);
    setIsNewDraft(true);
    setDraftScope(projectId ? 'project' : 'user');
    setDraftPack(blank);
    setDraftSha256(null);
    setSelectedLayer(null);
    setSelectedPackId(null);
    setSelectedSnippetIdx(0);
    setRawJsonText(JSON.stringify(blank, null, 2));
    setEditorMode('visual');
  };

  const handleCloneToLayer = (targetScope: WritableSnippetLayer) => {
    if (!draftPack) return;
    const cloned: SnippetPackFile = {
      ...draftPack,
      id: `${draftPack.id}-custom`,
      name: `${draftPack.name} (Custom)`,
    };
    setIsNewDraft(true);
    setDraftScope(targetScope);
    setDraftPack(cloned);
    setDraftSha256(null);
    setSelectedLayer(null);
    setSelectedPackId(null);
    setRawJsonText(JSON.stringify(cloned, null, 2));
  };

  const handleUpdatePackMeta = (patch: Partial<SnippetPackFile>) => {
    if (!draftPack || isReadOnly) return;
    const nextPack: SnippetPackFile = { ...draftPack, ...patch };
    setDraftPack(nextPack);
    setRawJsonText(JSON.stringify(nextPack, null, 2));
  };

  const handleUpdateSnippet = (nextSnippet: PluginSnippetItem) => {
    if (!draftPack || isReadOnly) return;
    const nextSnippets = draftPack.snippets.map((s, i) =>
      i === selectedSnippetIdx ? nextSnippet : s,
    );
    const nextPack: SnippetPackFile = { ...draftPack, snippets: nextSnippets };
    setDraftPack(nextPack);
    setRawJsonText(JSON.stringify(nextPack, null, 2));
  };

  const handleAddSnippet = () => {
    if (!draftPack || isReadOnly) return;
    const nextSnippets = [...draftPack.snippets, createBlankSnippet(activeLanguage)];
    const nextPack: SnippetPackFile = { ...draftPack, snippets: nextSnippets };
    setDraftPack(nextPack);
    setSelectedSnippetIdx(nextSnippets.length - 1);
    setRawJsonText(JSON.stringify(nextPack, null, 2));
  };

  const handleRemoveSnippet = (index: number) => {
    if (!draftPack || isReadOnly || draftPack.snippets.length <= 1) return;
    const nextSnippets = draftPack.snippets.filter((_, i) => i !== index);
    const nextPack: SnippetPackFile = { ...draftPack, snippets: nextSnippets };
    setDraftPack(nextPack);
    setSelectedSnippetIdx(Math.max(0, index - 1));
    setRawJsonText(JSON.stringify(nextPack, null, 2));
  };

  const handleSave = async () => {
    if (!draftPack || isReadOnly) return;
    let packToSave = draftPack;
    if (editorMode === 'json') {
      try {
        packToSave = JSON.parse(rawJsonText) as SnippetPackFile;
      } catch (err) {
        hostToastStore.show({
          message: translateError(err, 'Invalid JSON'),
          tone: 'error',
        });
        return;
      }
    }
    try {
      const saved = await upsertMutation.mutateAsync({
        scope: draftScope,
        ...(draftScope === 'project' && projectId ? { projectId } : {}),
        pack: packToSave,
        expectedSha256: isNewDraft ? null : draftSha256,
      });
      setIsNewDraft(false);
      setSelectedLayer(saved.layer);
      setSelectedPackId(saved.pack.id);
      setDraftPack(saved.pack);
      setDraftSha256(saved.sha256);
      setRawJsonText(JSON.stringify(saved.pack, null, 2));
      hostToastStore.show({
        message: t('snippetStudio.toast.saved'),
        tone: 'success',
      });
    } catch (err) {
      const isConflict =
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        (err as { status?: number }).status === 409;
      hostToastStore.show({
        message: isConflict
          ? t('snippetStudio.toast.conflict')
          : translateError(err, 'Save failed'),
        tone: 'error',
      });
    }
  };

  const handleDeletePack = async () => {
    if (!draftPack || isReadOnly || isNewDraft) return;
    try {
      await deleteMutation.mutateAsync({
        scope: draftScope,
        ...(draftScope === 'project' && projectId ? { projectId } : {}),
        packId: draftPack.id,
        expectedSha256: draftSha256,
      });
      setSelectedLayer(null);
      setSelectedPackId(null);
      setDraftPack(null);
      hostToastStore.show({
        message: t('snippetStudio.toast.deleted'),
        tone: 'success',
      });
    } catch (err) {
      hostToastStore.show({
        message: translateError(err, 'Delete failed'),
        tone: 'error',
      });
    }
  };

  const handleExportVscode = async () => {
    if (!selectedLayer || !selectedPackId) return;
    try {
      const res = await exportMutation.mutateAsync({
        layer: selectedLayer,
        packId: selectedPackId,
        projectId,
      });
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(res.content);
      }
      hostToastStore.show({
        message: t('snippetStudio.toast.exported'),
        tone: 'success',
      });
    } catch (err) {
      hostToastStore.show({
        message: translateError(err, 'Export failed'),
        tone: 'error',
      });
    }
  };

  const selectedKey =
    !isNewDraft && selectedLayer && selectedPackId
      ? packKeyOf(selectedLayer, selectedPackId)
      : null;

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) closeSnippetStudio();
        }}
      >
        <DialogContent className="flex h-[84vh] max-w-6xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="flex-row items-center justify-between gap-4 border-b border-border px-4 py-3">
            <div className="min-w-0">
              <DialogTitle className="text-sm font-semibold">
                {t('snippetStudio.title')}
              </DialogTitle>
              <DialogDescription className="truncate text-xs">
                {t('snippetStudio.description')}
              </DialogDescription>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 pr-6">
              {!isNewDraft && selectedLayer && selectedPackId ? (
                <AppTooltip content={t('snippetStudio.exportVscode')}>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      void handleExportVscode();
                    }}
                  >
                    <Download className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                    {t('snippetStudio.exportVscode')}
                  </Button>
                </AppTooltip>
              ) : null}
              {!isReadOnly && !isNewDraft ? (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={deleteMutation.isPending}
                  onClick={() => {
                    void handleDeletePack();
                  }}
                >
                  <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                  {t('snippetStudio.deletePack')}
                </Button>
              ) : null}
              {!isReadOnly ? (
                <Button
                  type="button"
                  size="xs"
                  disabled={upsertMutation.isPending}
                  onClick={() => {
                    void handleSave();
                  }}
                >
                  <Save className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                  {upsertMutation.isPending ? t('snippetStudio.saving') : t('snippetStudio.save')}
                </Button>
              ) : null}
            </div>
          </DialogHeader>

          <div className="flex min-h-0 flex-1">
            <PackSidebar
              packs={packs}
              selectedKey={selectedKey}
              layerFilter={layerFilter}
              searchQuery={searchQuery}
              onLayerFilterChange={setLayerFilter}
              onSearchQueryChange={setSearchQuery}
              onSelectPack={handleSelectPack}
              onCreateNewPack={handleCreateNewPack}
              onOpenImportDialog={() => setImportOpen(true)}
            />

            <main className="flex min-w-0 flex-1 flex-col overflow-y-auto p-4">
              {!draftPack ? (
                <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
                  {t('loading')}
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {isReadOnly ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
                      <span className="text-muted-foreground">
                        {t('snippetStudio.readonlyNotice')}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => handleCloneToLayer('user')}
                        >
                          <Copy className="mr-1 h-3 w-3" aria-hidden="true" />
                          {t('snippetStudio.cloneToUser')}
                        </Button>
                        {projectId ? (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => handleCloneToLayer('project')}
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
                            ? [
                                {
                                  value: 'project' as const,
                                  label: t('snippetStudio.layer.project'),
                                },
                              ]
                            : []),
                        ]}
                        onChange={setDraftScope}
                      />
                    </div>
                  ) : null}
                  <SnippetPackEditor
                    draftPack={draftPack}
                    isReadOnly={isReadOnly}
                    isNewDraft={isNewDraft}
                    editorMode={editorMode}
                    rawJsonText={rawJsonText}
                    selectedSnippetIdx={selectedSnippetIdx}
                    onEditorModeChange={setEditorMode}
                    onRawJsonChange={setRawJsonText}
                    onUpdatePackMeta={handleUpdatePackMeta}
                    onSelectSnippet={setSelectedSnippetIdx}
                    onUpdateSnippet={handleUpdateSnippet}
                    onAddSnippet={handleAddSnippet}
                    onRemoveSnippet={handleRemoveSnippet}
                  />
                </div>
              )}
            </main>

            <SnippetPreviewPane snippet={activeSnippet} diagnostics={liveDiagnostics} />
          </div>
        </DialogContent>
      </Dialog>

      <VscodeImportDialog
        open={importOpen}
        projectId={projectId}
        onOpenChange={setImportOpen}
        onImported={(scope, packId) => {
          setIsNewDraft(false);
          setSelectedLayer(scope);
          setSelectedPackId(packId);
        }}
      />
    </>
  );
}

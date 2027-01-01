/**
 * @file 装配代码片段工作台（Snippet Studio）主弹窗，支持四源片段浏览、可视化编辑、真实 Monaco 语法高亮、实时诊断预览与 VS Code 双向导入导出。
 * @implementation 三栏工作台分离顾问、模型预览与乐观锁保存，按活动项目和片段包基线约束生成入口。
 * @updated 2026-12-31T22:57:00+08:00
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import {
  diagnoseSnippetItem,
  snippetPackFileSchema,
  type PluginSnippetItem,
  type SnippetImportSpec,
  type SnippetPackFile,
  type SnippetPackSourceLayer,
  type SnippetPackSummary,
  type WritableSnippetLayer,
} from '@shared/editor-extensions';
import { Button } from '@components/ui/button';
import { Dialog, DialogContent } from '@components/ui/dialog';
import { hostToastStore } from '@components/ui/toast-store';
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
import { SnippetStudioHeader } from './snippet-studio-header';
import {
  closeSnippetStudio,
  useSnippetStudioState,
} from '@/app/editor-extensions/snippet-studio-store';
import { VscodeImportDialog } from './vscode-import-dialog';
import './snippet-studio.css';

function createBlankSnippet(
  language: string,
  defaultDetail: string,
  initialBody?: string,
  initialImports?: readonly SnippetImportSpec[],
): PluginSnippetItem {
  const suffix = Math.random().toString(36).slice(2, 6);
  return {
    id: `custom.${suffix}`,
    prefix: `snip${suffix}`,
    detail: defaultDetail,
    ...(initialImports && initialImports.length > 0 ? { imports: [...initialImports] } : {}),
    body: initialBody ?? `// ${language} snippet\n$0`,
  };
}

function createBlankPack(
  language: string,
  defaultPackName: string,
  defaultDetail: string,
  initialBody?: string,
  initialImports?: readonly SnippetImportSpec[],
): SnippetPackFile {
  const slug = `custom-${Date.now().toString(36).slice(-4)}`;
  return {
    schemaVersion: 2,
    id: slug,
    name: defaultPackName,
    languages: [language || 'typescript'],
    enabled: true,
    snippets: [
      createBlankSnippet(language || 'typescript', defaultDetail, initialBody, initialImports),
    ],
  };
}

export interface SnippetStudioDialogProps {
  readonly activeProjectId?: string | null;
  readonly onAskAi?: (prompt: string) => void;
}

export function SnippetStudioDialog({ activeProjectId = null, onAskAi }: SnippetStudioDialogProps) {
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

  const packsQuery = useSnippetPacks(projectId, open, {
    includeFirstDetail: true,
    ...(seed?.initialLayer ? { initialLayer: seed.initialLayer } : {}),
    ...(seed?.initialPackId ? { initialPackId: seed.initialPackId } : {}),
  });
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

  const appliedSeedRef = useRef<typeof seed | null>(null);
  const defaultPackName = t('snippetStudio.defaultPackName');
  const defaultSnippetDetail = t('snippetStudio.defaultSnippetDetail');

  useEffect(() => {
    if (!open) {
      appliedSeedRef.current = null;
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const seedUnapplied = appliedSeedRef.current !== seed;
    if (seedUnapplied && seed?.selectionBody) {
      appliedSeedRef.current = seed;
      const lang = seed.initialLanguage || 'typescript';
      const blank = createBlankPack(
        lang,
        defaultPackName,
        defaultSnippetDetail,
        seed.selectionBody,
        seed.selectionImports,
      );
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
    if (seedUnapplied && seed?.initialPackId && packs.length > 0) {
      const match = packs.find(
        (p) => p.id === seed.initialPackId && (!seed.initialLayer || p.layer === seed.initialLayer),
      );
      if (match) {
        appliedSeedRef.current = seed;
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
  }, [
    open,
    seed,
    packs,
    selectedPackId,
    isNewDraft,
    projectId,
    defaultPackName,
    defaultSnippetDetail,
  ]);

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
    const blank = createBlankPack(lang, defaultPackName, defaultSnippetDetail);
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
      name: `${draftPack.name}${t('snippetStudio.cloneSuffix')}`,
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
    const nextSnippets = [
      ...draftPack.snippets,
      createBlankSnippet(activeLanguage, defaultSnippetDetail),
    ];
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

  const handleEditorModeChange = (nextMode: 'visual' | 'json') => {
    if (nextMode === editorMode) return;
    if (editorMode === 'json' && nextMode === 'visual' && !isReadOnly) {
      try {
        const parsed = snippetPackFileSchema.safeParse(JSON.parse(rawJsonText));
        if (!parsed.success) {
          hostToastStore.show({
            message: t('snippetStudio.toast.invalidJson'),
            tone: 'error',
          });
          return;
        }
        setDraftPack(parsed.data);
        setSelectedSnippetIdx((prev) =>
          Math.min(prev, Math.max(0, parsed.data.snippets.length - 1)),
        );
      } catch (err) {
        hostToastStore.show({
          message: translateError(err, t('snippetStudio.toast.invalidJson')),
          tone: 'error',
        });
        return;
      }
    }
    setEditorMode(nextMode);
  };

  const handleSave = async () => {
    if (!draftPack || isReadOnly) return;
    let packToSave = draftPack;
    if (editorMode === 'json') {
      try {
        const parsed = snippetPackFileSchema.safeParse(JSON.parse(rawJsonText));
        if (!parsed.success) {
          hostToastStore.show({
            message: t('snippetStudio.toast.invalidJson'),
            tone: 'error',
          });
          return;
        }
        packToSave = parsed.data;
      } catch (err) {
        hostToastStore.show({
          message: translateError(err, t('snippetStudio.toast.invalidJson')),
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
          : translateError(err, t('snippetStudio.toast.saveFailed')),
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
        message: translateError(err, t('snippetStudio.toast.deleteFailed')),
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
        message: translateError(err, t('snippetStudio.toast.exportFailed')),
        tone: 'error',
      });
    }
  };

  const selectedKey =
    !isNewDraft && selectedLayer && selectedPackId
      ? packKeyOf(selectedLayer, selectedPackId)
      : null;

  const activeLayerBadge = isNewDraft ? draftScope : selectedLayer;
  const previewBlocked =
    !open || importOpen || upsertMutation.isPending || deleteMutation.isPending;
  const baselineReady =
    isNewDraft ||
    (!detailQuery.isFetching &&
      detailQuery.data?.sha256 === draftSha256 &&
      selectedLayer === detailQuery.data?.layer &&
      selectedPackId === draftPack?.id);
  const previewVersion =
    !previewBlocked && baselineReady && activeProjectId === projectId
      ? (draftSha256 ?? 'new')
      : undefined;

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) closeSnippetStudio();
        }}
      >
        <DialogContent className="snippet-studio-dialog flex flex-col gap-0 overflow-hidden p-0">
          <SnippetStudioHeader
            packName={draftPack?.name}
            activeLayerBadge={activeLayerBadge}
            onAskAi={
              onAskAi
                ? () => {
                    const scope =
                      selectedLayer === 'project' || selectedLayer === 'user'
                        ? selectedLayer
                        : projectId
                          ? 'project'
                          : 'user';
                    const prompt =
                      draftPack && selectedLayer && !isNewDraft
                        ? `请帮我编辑代码片段包 ${selectedLayer}/${draftPack.id}（语言：${draftPack.languages.join(', ')}）：`
                        : `请帮我在 ${scope} 层新建一个 ${activeLanguage} 代码片段包，需求如下：`;
                    onAskAi(prompt);
                    closeSnippetStudio();
                    hostToastStore.show({
                      message: t('snippetStudio.askAiReadyToast'),
                      tone: 'success',
                    });
                  }
                : undefined
            }
            canExport={!isNewDraft && Boolean(selectedLayer && selectedPackId)}
            canDelete={!isReadOnly && !isNewDraft}
            canSave={!isReadOnly}
            isDeleting={deleteMutation.isPending}
            isSaving={upsertMutation.isPending}
            onExportVscode={() => void handleExportVscode()}
            onDeletePack={() => void handleDeletePack()}
            onSave={() => void handleSave()}
          />

          <div className="snippet-studio-layout min-h-0 flex-1">
            <PackSidebar
              packs={packs}
              isLoading={packsQuery.isPending}
              isError={packsQuery.isError}
              onRetry={() => {
                void packsQuery.refetch();
              }}
              selectedKey={selectedKey}
              layerFilter={layerFilter}
              searchQuery={searchQuery}
              onLayerFilterChange={setLayerFilter}
              onSearchQueryChange={setSearchQuery}
              onSelectPack={handleSelectPack}
              onCreateNewPack={handleCreateNewPack}
              onOpenImportDialog={() => setImportOpen(true)}
            />

            <main className="flex min-h-0 min-w-0 flex-col bg-background">
              {detailQuery.isError && !isNewDraft ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
                  <p className="text-xs text-muted-foreground">{t('snippetStudio.loadFailed')}</p>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      void detailQuery.refetch();
                    }}
                  >
                    <RotateCw className="mr-1 h-3 w-3" aria-hidden="true" />
                    {t('snippetStudio.retry')}
                  </Button>
                </div>
              ) : !draftPack ? (
                <div className="flex flex-1 flex-col gap-3 p-5" aria-busy="true">
                  <div className="h-8 w-2/3 animate-pulse rounded bg-muted" />
                  <div className="h-72 w-full animate-pulse rounded-lg bg-muted/60" />
                </div>
              ) : (
                <SnippetPackEditor
                  projectId={projectId}
                  previewVersion={previewVersion}
                  draftScope={draftScope}
                  onDraftScopeChange={setDraftScope}
                  onCloneToLayer={handleCloneToLayer}
                  draftPack={draftPack}
                  isReadOnly={isReadOnly}
                  isNewDraft={isNewDraft}
                  editorMode={editorMode}
                  rawJsonText={rawJsonText}
                  selectedSnippetIdx={selectedSnippetIdx}
                  onEditorModeChange={handleEditorModeChange}
                  onRawJsonChange={setRawJsonText}
                  onUpdatePackMeta={handleUpdatePackMeta}
                  onSelectSnippet={setSelectedSnippetIdx}
                  onUpdateSnippet={handleUpdateSnippet}
                  onAddSnippet={handleAddSnippet}
                  onRemoveSnippet={handleRemoveSnippet}
                />
              )}
            </main>

            <SnippetPreviewPane
              snippet={activeSnippet}
              language={activeLanguage}
              diagnostics={liveDiagnostics}
            />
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

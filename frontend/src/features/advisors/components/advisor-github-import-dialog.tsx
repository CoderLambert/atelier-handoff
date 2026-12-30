/**
 * @file 提供从已知开源 GitHub 仓库检索或粘贴单文件链接预览并导入专家顾问的弹窗。
 * @implementation 支持仓库过滤与关键词检索、单文件链接拉取转换、结构化预览与源码微调、个人/项目目录保存及冲突覆盖确认。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useEffect, useRef, useState } from 'react';
import { ExternalLink, FileCode2, FolderGit2, Globe, Loader2, Search } from 'lucide-react';
import {
  KNOWN_ADVISOR_REPOS,
  type AdvisorCatalogItem,
  type GithubAdvisorPreviewResponse,
  type GithubAdvisorSearchItem,
} from '@shared/advisors';
import { ApiError } from '@/api/client';
import { useUiTranslation } from '@/i18n';
import { useGithubAdvisorSearch } from '@/use-query/advisors/use-github-advisor-search';
import { useImportAdvisor } from '@/use-query/advisors/use-import-advisor';
import { usePreviewGithubAdvisor } from '@/use-query/advisors/use-preview-github-advisor';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { Input } from '@components/ui/input';
import { Textarea } from '@components/ui/textarea';
import { AppTooltip } from '@components/ui/tooltip';

export function AdvisorGithubImportDialog({
  open,
  onOpenChange,
  projectId,
  workspaceFree,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string | undefined;
  workspaceFree: boolean;
  onImported: (item: AdvisorCatalogItem) => void;
}) {
  const { t } = useUiTranslation('chat');
  const [tab, setTab] = useState<'search' | 'url'>('search');
  const [repoId, setRepoId] = useState<string>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [selectedItem, setSelectedItem] = useState<GithubAdvisorSearchItem | null>(null);
  const [preview, setPreview] = useState<GithubAdvisorPreviewResponse | null>(null);
  const [draftMarkdown, setDraftMarkdown] = useState('');
  const [previewTab, setPreviewTab] = useState<'structured' | 'source'>('structured');
  const [target, setTarget] = useState<'user' | 'project'>('user');
  const [overwriteConfirm, setOverwriteConfirm] = useState(false);
  const [errorText, setErrorText] = useState('');
  const previewSeqRef = useRef(0);
  const canSaveToProject = !workspaceFree && Boolean(projectId);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchInput), 220);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!open) {
      previewSeqRef.current += 1;
      return;
    }
    setErrorText('');
    setOverwriteConfirm(false);
    if (!canSaveToProject) setTarget('user');
  }, [open, canSaveToProject]);

  const searchQuery = useGithubAdvisorSearch(
    { repoId, query: debouncedQuery },
    open && tab === 'search',
  );
  const previewMutation = usePreviewGithubAdvisor();
  const importMutation = useImportAdvisor();

  function triggerPreview(url: string, domain?: string) {
    const seq = ++previewSeqRef.current;
    setErrorText('');
    setOverwriteConfirm(false);
    previewMutation.mutate(
      { url, domain },
      {
        onSuccess: (data) => {
          if (seq !== previewSeqRef.current) return;
          setPreview(data);
          setDraftMarkdown(data.markdown);
          setPreviewTab('structured');
        },
        onError: (err) => {
          if (seq !== previewSeqRef.current) return;
          setErrorText(err instanceof Error ? err.message : String(err));
        },
      },
    );
  }

  function handleSelectRemote(item: GithubAdvisorSearchItem) {
    setSelectedItem(item);
    triggerPreview(item.blobUrl, item.suggestedDomain);
  }

  function handleImport(overwrite: boolean) {
    if (!draftMarkdown.trim()) return;
    setErrorText('');
    importMutation.mutate(
      {
        markdown: draftMarkdown,
        target: workspaceFree || !projectId ? 'user' : target,
        projectId: target === 'project' && !workspaceFree ? projectId : undefined,
        overwrite,
      },
      {
        onSuccess: (res) => {
          setOverwriteConfirm(false);
          if (!(workspaceFree && res.item.mode !== 'advisory')) {
            onImported(res.item);
          }
          onOpenChange(false);
        },
        onError: (err) => {
          if (err instanceof ApiError && err.status === 409 && err.code === 'ADVISOR_EXISTS') {
            setOverwriteConfirm(true);
            setErrorText(err.message);
            return;
          }
          setOverwriteConfirm(false);
          setErrorText(err instanceof Error ? err.message : String(err));
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(640px,88vh)] w-[min(920px,calc(100vw-2rem))] max-w-none flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-border-subtle px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <div>
              <DialogTitle className="flex items-center gap-2 text-base">
                <FolderGit2 aria-hidden="true" className="size-4 text-primary" />
                <span>{t('advisors.importTitle')}</span>
              </DialogTitle>
              <DialogDescription className="mt-1 text-xs">
                {t('advisors.importDescription')}
              </DialogDescription>
            </div>
            <div className="flex items-center gap-1 rounded-lg border border-border-subtle bg-sidebar p-0.5">
              <button
                type="button"
                onClick={() => setTab('search')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  tab === 'search'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {t('advisors.importTabSearch')}
              </button>
              <button
                type="button"
                onClick={() => setTab('url')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  tab === 'url'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {t('advisors.importTabUrl')}
              </button>
            </div>
          </div>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)] overflow-hidden md:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)]">
          <div className="flex min-h-0 flex-col border-b border-border-subtle md:border-r md:border-b-0">
            {tab === 'search' ? (
              <>
                <div className="shrink-0 space-y-2 border-b border-border-subtle p-3">
                  <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5">
                    <Search
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-muted-foreground"
                    />
                    <Input
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder={t('advisors.importSearchPlaceholder')}
                      aria-label={t('advisors.importSearchPlaceholder')}
                      className="h-6 border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setRepoId('all')}
                      className={`rounded-md px-2 py-0.5 text-2xs font-medium transition-colors ${
                        repoId === 'all'
                          ? 'bg-selected text-foreground'
                          : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                      }`}
                    >
                      {t('advisors.importRepoAll')}
                    </button>
                    {KNOWN_ADVISOR_REPOS.map((repo) => (
                      <AppTooltip key={repo.id} content={repo.description}>
                        <button
                          type="button"
                          onClick={() => setRepoId(repo.id)}
                          className={`rounded-md px-2 py-0.5 text-2xs font-medium transition-colors ${
                            repoId === repo.id
                              ? 'bg-selected text-foreground'
                              : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                          }`}
                        >
                          {repo.label}
                        </button>
                      </AppTooltip>
                    ))}
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
                  {searchQuery.isPending ? (
                    <div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
                      <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
                      <span>{t('advisors.importSearching')}</span>
                    </div>
                  ) : searchQuery.isError ? (
                    <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-xs text-muted-foreground">
                      <div className="text-destructive">
                        {searchQuery.error instanceof Error
                          ? searchQuery.error.message
                          : t('advisors.loadFailed')}
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void searchQuery.refetch()}
                      >
                        {t('advisors.retry')}
                      </Button>
                    </div>
                  ) : !searchQuery.data?.items.length ? (
                    <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                      {t('advisors.importSearchEmpty')}
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <div className="px-2 py-1 text-2xs text-muted-foreground">
                        {t('advisors.importSearchCount', { count: searchQuery.data.totalMatched })}
                      </div>
                      {searchQuery.data.items.map((item) => {
                        const isActive = selectedItem?.rawUrl === item.rawUrl;
                        return (
                          <button
                            key={item.rawUrl}
                            type="button"
                            aria-pressed={isActive}
                            onClick={() => handleSelectRemote(item)}
                            className={`flex w-full flex-col gap-0.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                              isActive ? 'bg-selected' : 'hover:bg-accent/70'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-xs font-medium text-foreground">
                                {item.title}
                              </span>
                              <Badge
                                variant="secondary"
                                className="h-4 shrink-0 rounded px-1.5 py-0 text-2xs font-normal"
                              >
                                {item.repoLabel}
                              </Badge>
                            </div>
                            <div className="truncate font-mono text-2xs text-muted-foreground">
                              {item.path}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex flex-1 flex-col gap-3 p-4">
                <label className="space-y-1.5 text-xs">
                  <span className="font-medium text-foreground">
                    {t('advisors.importUrlLabel')}
                  </span>
                  <Input
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && customUrl.trim() && !previewMutation.isPending) {
                        e.preventDefault();
                        triggerPreview(customUrl);
                      }
                    }}
                    placeholder={t('advisors.importUrlPlaceholder')}
                    className="font-mono text-xs"
                  />
                </label>
                <div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!customUrl.trim() || previewMutation.isPending}
                    onClick={() => triggerPreview(customUrl)}
                  >
                    {previewMutation.isPending ? (
                      <Loader2 aria-hidden="true" className="mr-1.5 size-3.5 animate-spin" />
                    ) : (
                      <Globe aria-hidden="true" className="mr-1.5 size-3.5" />
                    )}
                    <span>{t('advisors.importFetchPreview')}</span>
                  </Button>
                </div>
                <div className="mt-2 space-y-1.5 rounded-xl border border-border-subtle bg-sidebar/50 p-3 text-xs text-muted-foreground">
                  {KNOWN_ADVISOR_REPOS.map((repo) => (
                    <div key={repo.id} className="flex items-center justify-between gap-2">
                      <span className="font-medium text-foreground">{repo.label}</span>
                      <a
                        href={repo.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-2xs text-primary hover:underline"
                      >
                        <span>{t('advisors.importRepoLink')}</span>
                        <ExternalLink aria-hidden="true" className="size-3" />
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex min-h-0 flex-col bg-sidebar/30">
            {previewMutation.isPending ? (
              <div className="flex flex-1 items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                <span>{t('advisors.importPreviewLoading')}</span>
              </div>
            ) : !preview ? (
              <div className="flex flex-1 items-center justify-center px-6 text-center text-xs text-muted-foreground">
                {t('advisors.importPreviewPlaceholder')}
              </div>
            ) : (
              <>
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border-subtle px-4 py-2.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-foreground">
                      {preview.frontmatter.name}
                    </span>
                    <Badge variant="outline" className="h-4.5 px-1.5 text-2xs">
                      {preview.frontmatter.domain}
                    </Badge>
                    <span className="text-2xs text-muted-foreground">
                      {t('advisors.tokenEstimate', { count: preview.estimatedTokens })}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1 rounded-md border border-border-subtle bg-sidebar p-0.5">
                    <button
                      type="button"
                      onClick={() => setPreviewTab('structured')}
                      className={`rounded px-2 py-0.5 text-2xs ${
                        previewTab === 'structured'
                          ? 'bg-card font-medium text-foreground'
                          : 'text-muted-foreground'
                      }`}
                    >
                      {t('advisors.importViewStructured')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTab('source')}
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-2xs ${
                        previewTab === 'source'
                          ? 'bg-card font-medium text-foreground'
                          : 'text-muted-foreground'
                      }`}
                    >
                      <FileCode2 aria-hidden="true" className="size-3" />
                      <span>{t('advisors.importViewSource')}</span>
                    </button>
                  </div>
                </div>

                {previewTab === 'structured' ? (
                  <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3 text-xs">
                    <div>
                      <div className="mb-1 font-medium text-foreground">
                        {t('advisors.mission')}
                      </div>
                      <p className="leading-relaxed text-muted-foreground">
                        {preview.sections.mission}
                      </p>
                    </div>
                    <div>
                      <div className="mb-1 font-medium text-foreground">
                        {t('advisors.criticalRules')}
                      </div>
                      <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                        {preview.sections.criticalRules.map((rule) => (
                          <li key={rule}>{rule}</li>
                        ))}
                      </ul>
                    </div>
                    {preview.sections.checklist.length > 0 ? (
                      <div>
                        <div className="mb-1 font-medium text-foreground">
                          {t('advisors.checklist')}
                        </div>
                        <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                          {preview.sections.checklist.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="min-h-0 flex-1 p-3">
                    <Textarea
                      value={draftMarkdown}
                      onChange={(e) => {
                        setDraftMarkdown(e.target.value);
                        setOverwriteConfirm(false);
                      }}
                      className="h-full w-full resize-none rounded-lg border border-border bg-background p-3 font-mono text-xs leading-relaxed text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    />
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <DialogFooter className="shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-sidebar/40 px-5 py-3 sm:justify-between">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted-foreground">{t('advisors.importTargetLabel')}</span>
            <button
              type="button"
              onClick={() => {
                setTarget('user');
                setOverwriteConfirm(false);
                setErrorText('');
              }}
              className={`rounded-md border px-2 py-1 text-2xs transition-colors ${
                target === 'user' || !canSaveToProject
                  ? 'border-primary bg-selected font-medium text-foreground'
                  : 'border-border-subtle text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('advisors.importTargetUser')}
            </button>
            <button
              type="button"
              disabled={!canSaveToProject}
              onClick={() => {
                setTarget('project');
                setOverwriteConfirm(false);
                setErrorText('');
              }}
              className={`rounded-md border px-2 py-1 text-2xs transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                target === 'project' && canSaveToProject
                  ? 'border-primary bg-selected font-medium text-foreground'
                  : 'border-border-subtle text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('advisors.importTargetProject')}
            </button>
          </div>

          <div className="flex items-center gap-2">
            {errorText ? (
              <AppTooltip content={errorText}>
                <span className="max-w-xs truncate text-xs text-destructive">{errorText}</span>
              </AppTooltip>
            ) : null}
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              {t('advisors.importClose')}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!draftMarkdown.trim() || importMutation.isPending}
              variant={overwriteConfirm ? 'destructive' : 'default'}
              onClick={() => handleImport(overwriteConfirm)}
            >
              {importMutation.isPending
                ? t('advisors.importSaving')
                : overwriteConfirm
                  ? t('advisors.importConfirmOverwrite')
                  : t('advisors.importAction')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

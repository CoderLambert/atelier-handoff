/**
 * @file 提供智能体页面的 GitHub 已知仓库检索、链接预览与预填编辑器对话框。
 * @implementation 支持从 awesome-subagents / wshobson/agents 检索或粘贴公开链接，防并发竞态，解析后一键预填至智能体编辑器。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useDeferredValue, useRef, useState } from 'react';
import { Download, ExternalLink, Link2, Loader2, Search } from 'lucide-react';
import type { AgentConfig } from '@shared/types';
import {
  KNOWN_AGENT_REPOS,
  type GithubAgentPreviewResponse,
  type GithubAgentSearchItem,
} from '@shared/agents/github-import';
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
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { messageOf } from '@features/extensions';
import { useGithubAgentSearch } from '@/use-query/agents/use-github-agent-search';
import { usePreviewGithubAgent } from '@/use-query/agents/use-preview-github-agent';
import { AppTooltip } from '@components/ui/tooltip';

export function AgentGithubImportDialog({
  onClose,
  onSelectDraft,
}: {
  onClose: () => void;
  onSelectDraft: (draft: Partial<AgentConfig>) => void;
}) {
  const { t } = useUiTranslation('extensions');
  const [tab, setTab] = useState<'search' | 'url'>('search');
  const [repoId, setRepoId] = useState('all');
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [urlInput, setUrlInput] = useState('');
  const [selectedItem, setSelectedItem] = useState<GithubAgentSearchItem | null>(null);
  const [preview, setPreview] = useState<GithubAgentPreviewResponse | null>(null);
  const [error, setError] = useState('');
  const previewSeqRef = useRef(0);

  const searchQuery = useGithubAgentSearch({ repoId, query: deferredQuery }, tab === 'search');
  const previewMutation = usePreviewGithubAgent();

  const repos = searchQuery.data?.repos ?? KNOWN_AGENT_REPOS;
  const items = searchQuery.data?.items ?? [];
  const totalMatched = searchQuery.data?.totalMatched ?? 0;
  const warnings = searchQuery.data?.warnings ?? [];

  const runPreview = async (url: string, item?: GithubAgentSearchItem) => {
    const trimmed = url.trim();
    if (!trimmed) return;
    const seq = ++previewSeqRef.current;
    setError('');
    setSelectedItem(item ?? null);
    try {
      const result = await previewMutation.mutateAsync({ url: trimmed });
      if (seq !== previewSeqRef.current) return;
      setPreview(result);
    } catch (cause) {
      if (seq !== previewSeqRef.current) return;
      setPreview(null);
      setError(messageOf(cause));
    }
  };

  const handleImportToEditor = () => {
    if (!preview) return;
    onSelectDraft({
      name: preview.name,
      description: preview.description,
      instructions: preview.instructions,
      mode: preview.mode,
      capabilities: preview.capabilities,
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[85vh] max-w-4xl flex-col gap-3 overflow-hidden p-5">
        <DialogHeader className="flex-row items-start justify-between gap-3 space-y-0">
          <div className="min-w-0">
            <DialogTitle className="flex items-center gap-2 text-base">
              <Download className="size-4 text-primary" aria-hidden="true" />
              {t('agents.importGithubTitle')}
            </DialogTitle>
            <DialogDescription className="mt-1 text-xs">
              {t('agents.importGithubDescription')}
            </DialogDescription>
          </div>
          <div className="flex shrink-0 items-center rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setTab('search')}
              className={cn(
                'rounded-md px-2.5 py-1 transition-colors',
                tab === 'search'
                  ? 'bg-background font-medium text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t('agents.importGithubSearchTab')}
            </button>
            <button
              type="button"
              onClick={() => setTab('url')}
              className={cn(
                'rounded-md px-2.5 py-1 transition-colors',
                tab === 'url'
                  ? 'bg-background font-medium text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t('agents.importGithubUrlTab')}
            </button>
          </div>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <div className="flex min-h-0 flex-col gap-2.5 overflow-hidden rounded-lg border border-border/80 bg-muted/20 p-3">
            {tab === 'search' ? (
              <>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={t('agents.importGithubSearchPlaceholder')}
                    className="h-8 pl-8 text-xs"
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setRepoId('all')}
                    className={cn(
                      'rounded-full border px-2 py-0.5 text-2xs transition-colors',
                      repoId === 'all'
                        ? 'border-primary/40 bg-primary/10 font-medium text-primary'
                        : 'border-border bg-background text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {t('agents.importGithubAllRepos')}
                  </button>
                  {repos.map((repo) => (
                    <AppTooltip key={repo.id} content={repo.description}>
                      <button
                        type="button"
                        onClick={() => setRepoId(repo.id)}
                        className={cn(
                          'rounded-full border px-2 py-0.5 text-2xs transition-colors',
                          repoId === repo.id
                            ? 'border-primary/40 bg-primary/10 font-medium text-primary'
                            : 'border-border bg-background text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {repo.label}
                      </button>
                    </AppTooltip>
                  ))}
                </div>
                <div className="text-2xs text-muted-foreground">
                  {searchQuery.isFetching
                    ? t('agents.importGithubLoading')
                    : t('agents.importGithubMatched', { count: totalMatched })}
                </div>
                {warnings.length > 0 ? (
                  <div
                    role="status"
                    className="rounded-md border border-border bg-muted/60 px-2.5 py-1.5 text-2xs text-foreground"
                  >
                    {warnings.join('；')}
                  </div>
                ) : null}
                <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
                  {searchQuery.isError ? (
                    <p className="text-xs text-destructive" role="alert">
                      {messageOf(searchQuery.error)}
                    </p>
                  ) : items.length === 0 && !searchQuery.isFetching ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      {t('agents.importGithubEmpty')}
                    </p>
                  ) : (
                    items.map((item) => {
                      const active = selectedItem?.rawUrl === item.rawUrl;
                      return (
                        <button
                          key={`${item.repoId}:${item.path}`}
                          type="button"
                          onClick={() => void runPreview(item.rawUrl, item)}
                          className={cn(
                            'flex w-full flex-col gap-0.5 rounded-md border px-2.5 py-2 text-left transition-colors',
                            active
                              ? 'border-primary/45 bg-primary/10'
                              : 'border-transparent bg-background/70 hover:border-border hover:bg-accent/50',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-medium text-foreground">
                              {item.title}
                            </span>
                            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground">
                              {item.repoLabel}
                            </span>
                          </div>
                          <span className="truncate text-2xs text-muted-foreground">
                            {item.path}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            ) : (
              <div className="flex flex-col gap-2">
                <label className="text-xs font-medium text-foreground" htmlFor="agent-gh-url">
                  {t('agents.importGithubUrlLabel')}
                </label>
                <div className="flex gap-2">
                  <Input
                    id="agent-gh-url"
                    value={urlInput}
                    onChange={(event) => setUrlInput(event.target.value)}
                    placeholder={t('agents.importGithubUrlPlaceholder')}
                    className="h-8 text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={!urlInput.trim() || previewMutation.isPending}
                    onClick={() => void runPreview(urlInput)}
                  >
                    <Link2 className="size-3.5" aria-hidden="true" />
                    {t('agents.importGithubPreview')}
                  </Button>
                </div>
                <p className="text-2xs text-muted-foreground">{t('agents.importGithubUrlHint')}</p>
              </div>
            )}
          </div>

          <div className="flex min-h-0 flex-col gap-2 overflow-hidden rounded-lg border border-border/80 bg-background p-3">
            {previewMutation.isPending ? (
              <div className="flex flex-1 items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                {t('agents.importGithubLoadingPreview')}
              </div>
            ) : error ? (
              <p className="text-xs text-destructive" role="alert">
                {error}
              </p>
            ) : preview ? (
              <>
                <div className="flex items-start justify-between gap-2 border-b border-border/60 pb-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-foreground">
                      {preview.name}
                    </div>
                    {preview.description ? (
                      <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                        {preview.description}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 text-2xs text-muted-foreground">
                    <span className="rounded bg-muted px-1.5 py-0.5">
                      {preview.mode === 'edit' ? t('agents.editMode') : t('agents.readonlyMode')}
                    </span>
                    <span>
                      {t('agents.importGithubTokens', { count: preview.estimatedTokens })}
                    </span>
                    <a
                      href={selectedItem?.blobUrl ?? preview.rawUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={t('agents.importGithubOpenSource')}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                    </a>
                  </div>
                </div>
                <pre className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap rounded-md bg-muted/35 p-2.5 font-mono text-2xs leading-relaxed text-foreground/90">
                  {preview.instructions}
                </pre>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center text-center text-xs text-muted-foreground">
                {t('agents.importGithubSelectPrompt')}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="button" disabled={!preview} onClick={handleImportToEditor}>
            <Download className="size-3.5" aria-hidden="true" />
            {t('agents.importGithubApply')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

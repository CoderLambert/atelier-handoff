/**
 * @file 工作台设置中的 Orca 市场浏览与源码分析弹窗。
 * @implementation 目录与链接分析使用两个键盘可访问的页签，从列表打开时锁定对应的源码提交。
 * @updated 2027-01-01T16:51:18+08:00
 */
import { useState } from 'react';
import { BookOpen, ScanSearch, Store } from 'lucide-react';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@components/ui/dialog';
import { Input } from '@components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@components/ui/tabs';
import { useUiTranslation } from '@/i18n';
import { useOrcaAnalysis } from '@/use-query/plugins/use-orca-analysis';
import type { MarketHandoff } from './market-actions';
import { MarketMcpImport } from './market-mcp-import';
import { MarketCatalog } from './market-catalog';
import { MarketReport } from './market-report';

function MarketBody(handoff: MarketHandoff) {
  const { t } = useUiTranslation('plugins');
  const [tab, setTab] = useState('catalog');
  const [target, setTarget] = useState('');
  const [draft, setDraft] = useState('');
  const [invalid, setInvalid] = useState(false);
  const result = useOrcaAnalysis(target);
  function analyze(address: string) {
    const normalized = address.trim();
    if (!URL.canParse(normalized)) {
      setInvalid(true);
      return;
    }
    const url = new URL(normalized);
    if (
      url.origin !== 'https://github.com' ||
      url.username ||
      url.password ||
      url.pathname.split('/').filter(Boolean).length < 2
    ) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setDraft(normalized);
    setTab('analysis');
    if (target === normalized) void result.refetch();
    else setTarget(normalized);
  }
  return (
    <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col gap-3">
      <TabsList aria-label={t('market.title')} className="shrink-0 self-start">
        <TabsTrigger value="catalog">
          <BookOpen />
          {t('market.catalog')}
        </TabsTrigger>
        <TabsTrigger value="analysis">
          <ScanSearch />
          {t('market.analysis')}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="catalog" keepMounted className="flex min-h-0 flex-1 flex-col">
        <MarketCatalog onInspect={analyze} onInstall={handoff.onInstall} />
      </TabsContent>
      <TabsContent value="analysis" className="flex min-h-0 flex-1 flex-col gap-3">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            analyze(draft);
          }}
          className="space-y-2"
        >
          <label htmlFor="orca-market-url" className="text-xs font-medium">
            {t('market.address')}
          </label>
          <div className="flex items-center gap-2">
            <Input
              id="orca-market-url"
              type="url"
              value={draft}
              aria-invalid={invalid}
              onChange={(e) => {
                setDraft(e.target.value);
                setInvalid(false);
              }}
              placeholder={t('market.urlHint')}
            />
            <Button
              type="submit"
              size="sm"
              disabled={!draft.trim() || (result.isFetching && draft.trim() === target)}
            >
              <ScanSearch />
              {t('market.analyze')}
            </Button>
          </div>
          {invalid ? (
            <p role="alert" className="text-destructive text-xs">
              {t('market.urlError')}
            </p>
          ) : null}
        </form>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {!target ? (
            <p className="text-muted-foreground text-sm">{t('market.analysisHint')}</p>
          ) : null}
          {result.isFetching ? (
            <p role="status" className="text-muted-foreground py-3 text-sm">
              {t('market.analyzing')}
            </p>
          ) : null}
          {result.error ? (
            <div
              role="alert"
              className="settings-notice settings-notice-error flex items-center gap-3"
            >
              <span className="flex-1 break-words">
                {t('market.analysisFailed')} · {result.error.message}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void result.refetch()}
              >
                {t('market.retry')}
              </Button>
            </div>
          ) : null}
          {result.data ? <MarketReport report={result.data} {...handoff} /> : null}
        </div>
      </TabsContent>
    </Tabs>
  );
}
export function OrcaMarketDialog({
  projects,
  activeProjectId,
  onInstall,
}: Omit<MarketHandoff, 'onImport'>) {
  const [open, setOpen] = useState(false);
  const [mcp, setMcp] = useState<{ projectId: string; text: string }>();

  const { t } = useUiTranslation('plugins');
  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button type="button" variant="outline" size="sm" className="ml-auto">
            <Store />
            {t('market.open')}
          </Button>
        </DialogTrigger>
        <DialogContent className="flex h-[min(760px,calc(100dvh-40px))] w-[min(960px,calc(100vw-48px))] max-w-none flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>{t('market.title')}</DialogTitle>
            <DialogDescription>{t('market.intro')}</DialogDescription>
          </DialogHeader>
          <MarketBody
            projects={projects}
            activeProjectId={activeProjectId}
            onInstall={(source) => {
              setOpen(false);
              onInstall(source);
            }}
            onImport={(projectId, text) => {
              setOpen(false);
              setMcp({ projectId, text });
            }}
          />
        </DialogContent>
      </Dialog>
      {mcp ? <MarketMcpImport {...mcp} onClose={() => setMcp(undefined)} /> : null}
    </>
  );
}

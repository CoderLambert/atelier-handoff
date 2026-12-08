/**
 * @file 提供外部 MCP 生态配置的粘贴归一化与本机客户端一键发现导入弹窗。
 * @implementation 复用 mcp-parse 与 mcp-discover 接口，将多生态配置单向转换为 Atelier 标准 MCP 扩展并保存。
 * @updated 2026-12-08T04:05:00-06:00
 */
import { useState } from 'react';
import { Check, ClipboardPaste, Radar, RefreshCw } from 'lucide-react';
import { Badge } from '@components/ui/badge';
import { EmptyState } from '@components/ui/empty-state';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@components/ui/tabs';
import { Textarea } from '@components/ui/textarea';
import { useUiTranslation } from '@/i18n';
import {
  messageOf,
  useDiscoverExternalMcps,
  useExtensionMutation,
  useParseExternalMcp,
  type McpAdapterCandidate,
  type McpAdapterSource,
} from '../api';
import { ActionButton, ErrorMessage, FeatureDialog, Field } from '../components';

function candidateKey(item: McpAdapterCandidate, index: number) {
  return `${item.source}:${item.name}:${index}`;
}

function transportSummary(item: McpAdapterCandidate) {
  if (item.transport.type === 'stdio') {
    const args = item.transport.args.join(' ');
    return args ? `${item.transport.command} ${args}` : item.transport.command;
  }
  return item.transport.url;
}

const sourceLabelKeys = {
  project: 'mcpImport.sourceProject',
  mcporter: 'mcpImport.sourceMcporter',
  'claude-code': 'mcpImport.sourceClaudeCode',
  'claude-desktop': 'mcpImport.sourceClaudeDesktop',
  cursor: 'mcpImport.sourceCursor',
  workbuddy: 'mcpImport.sourceWorkbuddy',
  openclaw: 'mcpImport.sourceOpenclaw',
  codex: 'mcpImport.sourceCodex',
  paste: 'mcpImport.sourcePaste',
} as const satisfies Record<McpAdapterSource, string>;

export function McpImportDialog({
  projectId,
  onClose,
  onImported,
}: {
  projectId: string;
  onClose: () => void;
  onImported: (message: string) => void;
}) {
  const { t } = useUiTranslation('extensions');
  const [tab, setTab] = useState<'paste' | 'discover'>('paste');
  const [rawText, setRawText] = useState('');
  const [parsedItems, setParsedItems] = useState<McpAdapterCandidate[]>([]);
  const [hasParsed, setHasParsed] = useState(false);
  const [importingKey, setImportingKey] = useState<string>();
  const [importedKeys, setImportedKeys] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');

  const parseMutation = useParseExternalMcp(projectId);
  const discoverQuery = useDiscoverExternalMcps(projectId, tab === 'discover');
  const saveMutation = useExtensionMutation(projectId);
  const busy = parseMutation.isPending || saveMutation.isPending;

  async function handleParse() {
    if (!rawText.trim() || parseMutation.isPending) return;
    setError('');
    try {
      const items = await parseMutation.mutateAsync({ text: rawText, source: 'paste' });
      setParsedItems(items);
      setHasParsed(true);
    } catch (cause) {
      setError(messageOf(cause, 'project'));
    }
  }

  async function handleImport(item: McpAdapterCandidate, key: string) {
    if (!item.valid || saveMutation.isPending) return;
    setError('');
    setImportingKey(key);
    try {
      await saveMutation.mutateAsync({
        method: 'POST',
        body: {
          kind: 'mcp',
          name: item.name,
          description: item.description,
          enabled: false,
          transport: item.transport,
          allowedTools: [],
        },
      });
      setImportedKeys((prev) => ({ ...prev, [key]: true }));
      onImported(t('mcpImport.importedNotice', { name: item.name }));
    } catch (cause) {
      setError(messageOf(cause, 'project'));
    } finally {
      setImportingKey(undefined);
    }
  }

  function renderCandidateCard(item: McpAdapterCandidate, index: number) {
    const key = candidateKey(item, index);
    const done = importedKeys[key] === true;
    const isCurrentImporting = importingKey === key;
    return (
      <div key={key} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="truncate text-sm font-medium">{item.name}</strong>
              <Badge variant="outline">{item.transport.type.toUpperCase()}</Badge>
              {!item.valid ? (
                <Badge variant="destructive">{t('mcpImport.invalidBadge')}</Badge>
              ) : null}
            </div>
            <p className="mt-1 truncate font-mono text-xs text-muted-foreground">
              {transportSummary(item)}
            </p>
            {item.description ? (
              <p className="mt-1 text-xs text-muted-foreground">{item.description}</p>
            ) : null}
          </div>
          <ActionButton
            variant={done ? 'outline' : 'default'}
            disabled={!item.valid || done || busy}
            onClick={() => void handleImport(item, key)}
          >
            {done ? (
              <>
                <Check data-icon="inline-start" aria-hidden="true" />
                {t('mcpImport.imported')}
              </>
            ) : isCurrentImporting ? (
              t('mcpImport.importing')
            ) : (
              t('mcpImport.importAction')
            )}
          </ActionButton>
        </div>
        {item.warnings.length > 0 ? (
          <ul className="space-y-1 text-xs text-muted-foreground">
            {item.warnings.map((warning, wIndex) => (
              <li key={wIndex}>• {warning}</li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  }

  return (
    <FeatureDialog title={t('mcpImport.title')} busy={busy} onClose={onClose}>
      <p className="ext-help">{t('mcpImport.subtitle')}</p>
      <Tabs
        value={tab}
        onValueChange={(value) => {
          setError('');
          setTab(value === 'discover' ? 'discover' : 'paste');
        }}
      >
        <TabsList aria-label={t('mcpImport.tabsLabel')}>
          <TabsTrigger value="paste">
            <ClipboardPaste data-icon="inline-start" aria-hidden="true" />
            {t('mcpImport.tabPaste')}
          </TabsTrigger>
          <TabsTrigger value="discover">
            <Radar data-icon="inline-start" aria-hidden="true" />
            {t('mcpImport.tabDiscover')}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="paste" className="space-y-3 pt-3">
          <Field label={t('mcpImport.pasteLabel')}>
            <Textarea
              rows={7}
              value={rawText}
              placeholder={t('mcpImport.pastePlaceholder')}
              onChange={(event) => setRawText(event.target.value)}
            />
          </Field>
          <div className="flex justify-end">
            <ActionButton
              variant="default"
              disabled={!rawText.trim() || busy}
              onClick={() => void handleParse()}
            >
              {parseMutation.isPending ? t('mcpImport.parsing') : t('mcpImport.parseButton')}
            </ActionButton>
          </div>
          {hasParsed && parsedItems.length === 0 ? (
            <p className="ext-help">{t('mcpImport.parseEmpty')}</p>
          ) : null}
          {parsedItems.length > 0 ? (
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {parsedItems.map((item, idx) => renderCandidateCard(item, idx))}
            </div>
          ) : null}
        </TabsContent>

        <TabsContent value="discover" className="space-y-3 pt-3">
          <div className="flex justify-end">
            <ActionButton
              disabled={discoverQuery.isFetching || busy}
              onClick={() => void discoverQuery.refetch()}
            >
              <RefreshCw data-icon="inline-start" aria-hidden="true" />
              {t('mcpImport.rescan')}
            </ActionButton>
          </div>
          {discoverQuery.isPending ? (
            <p className="ext-help">{t('mcpImport.scanning')}</p>
          ) : discoverQuery.error ? (
            <ErrorMessage error={messageOf(discoverQuery.error, 'project')} />
          ) : (discoverQuery.data?.length ?? 0) === 0 ? (
            <EmptyState
              icon={<Radar />}
              title={t('mcpImport.discoverEmptyTitle')}
              description={t('mcpImport.discoverEmptyDesc')}
            />
          ) : (
            <div className="max-h-80 space-y-4 overflow-y-auto pr-1">
              {(discoverQuery.data ?? []).map((group) => (
                <div key={`${group.source}:${group.filePath}`} className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{t(sourceLabelKeys[group.source])}</Badge>
                    <span className="truncate font-mono text-xs text-muted-foreground">
                      {group.filePath}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {group.items.map((item, idx) => renderCandidateCard(item, idx))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <ErrorMessage error={error} />
      <div className="ext-dialog-actions">
        <ActionButton disabled={busy} onClick={onClose}>
          {t('common.close')}
        </ActionButton>
      </div>
    </FeatureDialog>
  );
}

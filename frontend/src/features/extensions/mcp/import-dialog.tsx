/**
 * @file 提供外部 MCP 生态配置的粘贴归一化与本机客户端一键发现导入弹窗。
 * @implementation 支持示例填充、快捷键解析、已存在去重标识、批量一键导入以及导入后直达测试与工具授权。
 * @updated 2027-01-01T03:07:32+08:00
 */
import { useState, type KeyboardEvent } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  ClipboardPaste,
  Radar,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { EmptyState } from '@components/ui/empty-state';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@components/ui/tabs';
import { Textarea } from '@components/ui/textarea';
import { useUiTranslation } from '@/i18n';
import {
  messageOf,
  returnedItem,
  useDiscoverExternalMcps,
  useExtensionMutation,
  useParseExternalMcp,
  type McpAdapterCandidate,
  type McpAdapterSource,
  type McpExtension,
} from '../api';
import { ActionButton, ErrorMessage, FeatureDialog, Field } from '../components';

const EXAMPLE_SNIPPET = `{
  "mcpServers": {
    "netease-163-mail": {
      "type": "stdio",
      "command": "node",
      "args": ["/abs/path/to/netease-163-mail-mcp/dist/index.js"],
      "env": {
        "MAIL_USER": "yourname@163.com",
        "MAIL_AUTH_CODE": "your_auth_code"
      },
      "description": "网易 163 邮箱连接器"
    }
  }
}`;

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

export function McpImportDialog({
  projectId,
  existingNames,
  initialText,
  onClose,
  onImported,
  onOpenAndTest,
}: {
  initialText?: string;
  projectId: string;
  existingNames: ReadonlySet<string>;
  onClose: () => void;
  onImported: (message: string) => void;
  onOpenAndTest?: (item: McpExtension) => void;
}) {
  const { t } = useUiTranslation('extensions');
  const [tab, setTab] = useState<'paste' | 'discover'>('paste');
  const [rawText, setRawText] = useState(initialText ?? '');
  const [parsedItems, setParsedItems] = useState<McpAdapterCandidate[]>([]);
  const [hasParsed, setHasParsed] = useState(false);
  const [importingKey, setImportingKey] = useState<string>();
  const [batchImporting, setBatchImporting] = useState(false);
  const [importedMap, setImportedMap] = useState<Record<string, McpExtension | true>>({});
  const [error, setError] = useState('');

  const parseMutation = useParseExternalMcp(projectId);
  const discoverQuery = useDiscoverExternalMcps(projectId, tab === 'discover');
  const saveMutation = useExtensionMutation(projectId);
  const busy = parseMutation.isPending || saveMutation.isPending || batchImporting;

  const isAlreadyAdded = (name: string) => existingNames.has(name);

  async function handleParse() {
    if (!rawText.trim() || parseMutation.isPending) return;
    setError('');
    try {
      const items = await parseMutation.mutateAsync({ text: rawText, source: 'paste' });
      setParsedItems(items);
      setHasParsed(true);
      setImportedMap((prev) =>
        Object.fromEntries(Object.entries(prev).filter(([k]) => !k.startsWith('paste:'))),
      );
    } catch (cause) {
      setError(messageOf(cause, 'project'));
    }
  }

  function handleTextareaKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      void handleParse();
    }
  }

  async function saveCandidate(item: McpAdapterCandidate): Promise<McpExtension | undefined> {
    const response = await saveMutation.mutateAsync({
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
    const saved = returnedItem(response);
    return saved?.kind === 'mcp' ? saved : undefined;
  }

  async function handleImport(item: McpAdapterCandidate, key: string) {
    if (!item.valid || isAlreadyAdded(item.name) || busy) return;
    setError('');
    setImportingKey(key);
    try {
      const saved = await saveCandidate(item);
      setImportedMap((prev) => ({ ...prev, [key]: saved ?? true }));
      onImported(t('mcpImport.importedNotice', { name: item.name }));
    } catch (cause) {
      setError(messageOf(cause, 'project'));
    } finally {
      setImportingKey(undefined);
    }
  }

  async function handleImportBatch(items: McpAdapterCandidate[]) {
    const seen = new Set<string>();
    const eligible = items
      .map((item, idx) => ({ item, key: candidateKey(item, idx) }))
      .filter(({ item, key }) => {
        if (!item.valid || isAlreadyAdded(item.name) || importedMap[key] || seen.has(item.name)) {
          return false;
        }
        seen.add(item.name);
        return true;
      });
    if (eligible.length === 0 || busy) return;
    setError('');
    setBatchImporting(true);
    let count = 0;
    try {
      for (const { item, key } of eligible) {
        setImportingKey(key);
        const saved = await saveCandidate(item);
        setImportedMap((prev) => ({ ...prev, [key]: saved ?? true }));
        count += 1;
      }
    } catch (cause) {
      setError(messageOf(cause, 'project'));
    } finally {
      if (count > 0) {
        onImported(t('mcpImport.batchImportedNotice', { count }));
      }
      setImportingKey(undefined);
      setBatchImporting(false);
    }
  }

  function renderCandidateCard(item: McpAdapterCandidate, index: number) {
    const key = candidateKey(item, index);
    const savedEntry = importedMap[key];
    const done = Boolean(savedEntry);
    const exists = !done && isAlreadyAdded(item.name);
    const isCurrentImporting = importingKey === key;
    const envCount =
      item.transport.type === 'stdio' ? Object.keys(item.transport.env ?? {}).length : 0;
    const headerCount =
      item.transport.type !== 'stdio' ? Object.keys(item.transport.headers ?? {}).length : 0;

    return (
      <div
        key={key}
        className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3 transition-colors"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <strong className="truncate text-sm font-medium">{item.name}</strong>
              <Badge variant="outline">{item.transport.type.toUpperCase()}</Badge>
              {envCount > 0 ? (
                <Badge variant="secondary">{t('mcpImport.envCount', { count: envCount })}</Badge>
              ) : null}
              {headerCount > 0 ? (
                <Badge variant="secondary">
                  {t('mcpImport.headerCount', { count: headerCount })}
                </Badge>
              ) : null}
              {exists ? <Badge variant="secondary">{t('mcpImport.alreadyExists')}</Badge> : null}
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
          <div className="flex shrink-0 items-center gap-1.5">
            {savedEntry && savedEntry !== true && onOpenAndTest ? (
              <ActionButton
                variant="default"
                disabled={busy}
                onClick={() => onOpenAndTest(savedEntry)}
              >
                <ArrowUpRight data-icon="inline-start" aria-hidden="true" />
                {t('mcpImport.openAndTest')}
              </ActionButton>
            ) : (
              <ActionButton
                variant={done || exists ? 'outline' : 'default'}
                disabled={!item.valid || done || exists || busy}
                onClick={() => void handleImport(item, key)}
              >
                {done ? (
                  <>
                    <Check data-icon="inline-start" aria-hidden="true" />
                    {t('mcpImport.imported')}
                  </>
                ) : exists ? (
                  t('mcpImport.alreadyExists')
                ) : isCurrentImporting ? (
                  t('mcpImport.importing')
                ) : (
                  t('mcpImport.importAction')
                )}
              </ActionButton>
            )}
          </div>
        </div>
        {item.warnings.length > 0 ? (
          <ul className="space-y-1 rounded-md bg-muted/60 px-2.5 py-2 text-xs text-muted-foreground">
            {item.warnings.map((warning, wIndex) => (
              <li key={wIndex} className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>{warning}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  }

  const eligibleParsedCount = parsedItems.filter(
    (item, idx) =>
      item.valid && !isAlreadyAdded(item.name) && !importedMap[candidateKey(item, idx)],
  ).length;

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
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">{t('mcpImport.shortcutHint')}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => {
                setRawText(EXAMPLE_SNIPPET);
                setError('');
              }}
            >
              <Sparkles data-icon="inline-start" aria-hidden="true" />
              {t('mcpImport.fillExample')}
            </Button>
          </div>
          <Field label={t('mcpImport.pasteLabel')}>
            <Textarea
              className="font-mono text-xs"
              rows={7}
              spellCheck={false}
              value={rawText}
              placeholder={t('mcpImport.pastePlaceholder')}
              onKeyDown={handleTextareaKeyDown}
              onChange={(event) => setRawText(event.target.value)}
            />
          </Field>
          <div className="flex items-center justify-end gap-2">
            {eligibleParsedCount > 1 ? (
              <ActionButton disabled={busy} onClick={() => void handleImportBatch(parsedItems)}>
                {t('mcpImport.importAll', { count: eligibleParsedCount })}
              </ActionButton>
            ) : null}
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
              {(discoverQuery.data ?? []).map((group) => {
                const eligibleInGroup = group.items.filter(
                  (item, idx) =>
                    item.valid &&
                    !isAlreadyAdded(item.name) &&
                    !importedMap[candidateKey(item, idx)],
                ).length;
                return (
                  <div key={`${group.source}:${group.filePath}`} className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Badge variant="secondary">{t(sourceLabelKeys[group.source])}</Badge>
                        <span className="truncate font-mono text-xs text-muted-foreground">
                          {group.filePath}
                        </span>
                      </div>
                      {eligibleInGroup > 1 ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => void handleImportBatch(group.items)}
                        >
                          {t('mcpImport.importAll', { count: eligibleInGroup })}
                        </Button>
                      ) : null}
                    </div>
                    <div className="space-y-2">
                      {group.items.map((item, idx) => renderCandidateCard(item, idx))}
                    </div>
                  </div>
                );
              })}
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

/**
 * @file 在终端工具栏提供基于本机 ~/.ssh/config 的只读 SSH 主机搜索与一键连接下拉菜单。
 * @implementation 复用 @components/ui/popover、input、button；支持按别名/主机名/用户名实时过滤，一键在新终端标签通过 workbenchTerminalRunBus 发起安全转义的 ssh 连接。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useMemo, useState } from 'react';
import { RefreshCw, Server, TerminalSquare } from 'lucide-react';
import { buildSshConnectCommand, type SshHostEntry } from '@shared/terminal/enhancements';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { workbenchTerminalRunBus } from '@/app/plugins/host-sdk/terminal-run-bus';
import { useUiTranslation } from '@/i18n';
import { useSshHosts } from '@/use-query/terminal/use-ssh-hosts';
import { AppTooltip } from '@components/ui/tooltip';

export interface SshHostsMenuProps {
  readonly sessionId: string;
  readonly projectId: string;
  readonly disabled?: boolean;
}

function formatHostSubtitle(host: SshHostEntry): string | undefined {
  if (!host.hostName && !host.user && host.port === undefined) return undefined;
  const target = host.hostName ?? host.alias;
  const withUser = host.user ? `${host.user}@${target}` : target;
  return host.port !== undefined && host.port !== 22 ? `${withUser}:${host.port}` : withUser;
}

export function SshHostsMenu({ sessionId, projectId, disabled }: SshHostsMenuProps) {
  const { t } = useUiTranslation('terminal');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connectingAlias, setConnectingAlias] = useState<string | null>(null);
  const sshHosts = useSshHosts(open);

  const filteredHosts = useMemo(() => {
    const hosts = sshHosts.data?.hosts ?? [];
    const needle = query.trim().toLowerCase();
    if (!needle) return hosts;
    return hosts.filter(
      (host) =>
        host.alias.toLowerCase().includes(needle) ||
        host.hostName?.toLowerCase().includes(needle) ||
        host.user?.toLowerCase().includes(needle),
    );
  }, [sshHosts.data?.hosts, query]);

  const connectToHost = async (alias: string) => {
    if (connectingAlias !== null) return;
    setConnectError(null);
    let command: string;
    try {
      command = buildSshConnectCommand(alias);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn('[terminal] failed to build SSH command:', error);
      setConnectError(detail || t('ssh.loadFailed'));
      return;
    }
    const requestId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setConnectingAlias(alias);
    try {
      const result = await workbenchTerminalRunBus.enqueue({
        requestId,
        pluginId: 'atelier.terminal',
        sessionId,
        projectId,
        request: {
          command,
          title: t('ssh.tabTitle', { alias }),
          reuseByTitle: false,
          focus: true,
        },
      });
      if (!result.ok) {
        console.warn('[terminal] SSH terminal enqueue failed:', result);
        setConnectError(result.message || t('ssh.loadFailed'));
        return;
      }
      setOpen(false);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn('[terminal] failed to launch SSH terminal:', error);
      setConnectError(detail || t('ssh.loadFailed'));
    } finally {
      setConnectingAlias(null);
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setConnectError(null);
      }}
    >
      <PopoverTrigger asChild>
        <AppTooltip content={t('ssh.open')}>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            disabled={disabled}
            aria-label={t('ssh.open')}
          >
            <Server className="size-3.5" aria-hidden="true" />
          </Button>
        </AppTooltip>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-2">
        <div className="mb-2 flex items-center gap-1.5">
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('ssh.searchPlaceholder')}
            aria-label={t('ssh.searchPlaceholder')}
            className="h-8 text-xs"
          />
          <AppTooltip content={t('ssh.refresh')}>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={t('ssh.refresh')}
              disabled={sshHosts.isFetching}
              onClick={() => void sshHosts.refetch()}
            >
              <RefreshCw className="size-3" aria-hidden="true" />
            </Button>
          </AppTooltip>
        </div>

        {connectError && (
          <p
            role="alert"
            className="mb-2 rounded-sm bg-destructive/10 px-2 py-1.5 text-xs text-destructive"
          >
            {connectError}
          </p>
        )}

        <div className="max-h-64 overflow-y-auto">
          {sshHosts.isPending ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">{t('ssh.loading')}</p>
          ) : sshHosts.isError ? (
            <p className="px-2 py-3 text-xs text-destructive">{t('ssh.loadFailed')}</p>
          ) : filteredHosts.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">
              {t(query.trim() ? 'ssh.noMatches' : 'ssh.empty')}
            </p>
          ) : (
            <div className="flex flex-col gap-0.5" role="list" aria-label={t('ssh.listLabel')}>
              {filteredHosts.map((host) => {
                const subtitle = formatHostSubtitle(host);
                return (
                  <button
                    key={host.alias}
                    type="button"
                    role="listitem"
                    disabled={connectingAlias !== null}
                    className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:outline-none disabled:opacity-50"
                    onClick={() => void connectToHost(host.alias)}
                  >
                    <TerminalSquare
                      className="size-3.5 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{host.alias}</span>
                      {subtitle && (
                        <span className="block truncate text-2xs text-muted-foreground">
                          {subtitle}
                        </span>
                      )}
                    </span>
                    {host.proxyJump && (
                      <AppTooltip content={t('ssh.proxyJump', { host: host.proxyJump })}>
                        <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-2xs text-muted-foreground">
                          {t('ssh.proxyJumpBadge')}
                        </span>
                      </AppTooltip>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

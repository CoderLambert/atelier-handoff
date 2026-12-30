/**
 * @file 渲染本地 Mock Server 控制与 CLI 终端桥接弹窗。
 * @implementation 支持启停内置本地 Mock、配置端口、查看实时请求日志以及通过宿主终端启动 Scalar/Bruno/Apifox CLI。
 * @updated 2026-12-27T05:25:00-06:00
 */
import React, { useState } from 'react';
import { Play, Radio, RefreshCw, Sparkles, Square, Terminal } from 'lucide-react';
import { shellQuote } from '../../../shared/redaction.js';
import type { StudioModalSharedProps } from './types.js';

export function MockServerModal({
  store,
  actions,
  sdk,
  ui,
  t,
  renderModalShell,
}: StudioModalSharedProps): React.ReactElement {
  const { Button, Input, Badge } = ui;
  const [mockPort, setMockPort] = useState('');
  const [scalarSpecPath, setScalarSpecPath] = useState('openapi.yaml');

  const handleStartScalarTerminal = async () => {
    const spec = scalarSpecPath.trim() || 'openapi.yaml';
    const cmd = `npx --yes @scalar/cli document mock ${shellQuote(spec)}`;
    const res = await sdk.workbench.terminal.runInTab({
      command: cmd,
      title: 'API Studio: Scalar Mock',
      reuseByTitle: true,
      focus: true,
    });
    if (res.ok) {
      sdk.ui.toast({ message: `Started Scalar Mock in terminal (${spec})`, tone: 'success' });
    } else {
      sdk.ui.toast({
        message: res.message || `Terminal unavailable (${res.reason})`,
        tone: 'error',
      });
    }
  };

  const handleRunExternalCli = async (tool: {
    label: string;
    command: string;
    cwdRelative?: string;
  }) => {
    const res = await sdk.workbench.terminal.runInTab({
      command: tool.command,
      title: `API Studio: ${tool.label}`,
      cwdRelative: tool.cwdRelative,
      reuseByTitle: true,
      clearBeforeRun: true,
      focus: true,
    });
    if (res.ok) {
      sdk.ui.toast({ message: `Running ${tool.label} in terminal`, tone: 'info' });
    } else {
      sdk.ui.toast({ message: res.message || `Terminal error (${res.reason})`, tone: 'error' });
    }
  };

  const handleAskAiCliFailure = async () => {
    const toolsDesc = store.cliTools.map((c) => `- ${c.label}: \`${c.command}\``).join('\n');
    await sdk.workbench.chat.insertToComposer({
      text: `我在内置终端运行 API 外部测试 CLI 时遇到失败，请结合终端输出和项目代码帮我排查：\n${toolsDesc}\n`,
      mode: 'replace',
      focus: true,
    });
    sdk.ui.toast({ message: 'Inserted CLI debug prompt into chat composer', tone: 'success' });
    close();
  };

  return renderModalShell(
    t('mockModalTitle'),
    <>
      {/* Built-in Worker Mock Mode */}
      <div
        style={{
          padding: 10,
          borderRadius: 8,
          border: '1px solid var(--ui-border)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <strong>Built-in Mock Server (127.0.0.1)</strong>
          <Badge variant={store.mock.running ? 'default' : 'secondary'}>
            {store.mock.running ? `Running ${store.mock.baseUrl}` : 'Stopped'}
          </Badge>
        </div>
        {store.mock.running ? (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 11, color: 'var(--ui-muted-foreground)' }}>
              {store.mock.routeCount} routes · {store.mock.requestCount} requests served
            </span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => void actions.applyMockBaseUrlToActiveEnv()}
            >
              <span>{t('useMockBaseUrl')}</span>
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="xs"
              onClick={() => void actions.stopMockServer()}
            >
              <Square size={11} />
              <span>{t('stopMock')}</span>
            </Button>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <Input
              value={mockPort}
              placeholder="Port (empty = random)"
              className="h-7 w-40 font-mono text-xs"
              onChange={(e) => setMockPort(e.target.value)}
            />
            <Button
              type="button"
              variant="default"
              size="xs"
              onClick={() => {
                const parsedPort = mockPort.trim() ? Number(mockPort.trim()) : undefined;
                void actions.startMockServer(
                  parsedPort !== undefined && Number.isInteger(parsedPort) ? parsedPort : undefined,
                );
              }}
            >
              <Radio size={11} />
              <span>{t('startMock')}</span>
            </Button>
          </div>
        )}
      </div>

      {/* Long-lived Terminal @scalar/cli Mock */}
      <div
        style={{
          padding: 10,
          borderRadius: 8,
          border: '1px solid var(--ui-border)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <strong>Long-Lived Terminal Mock (@scalar/cli)</strong>
        <div style={{ display: 'flex', gap: 6 }}>
          <Input
            value={scalarSpecPath}
            placeholder="openapi.yaml"
            className="h-7 flex-1 font-mono text-xs"
            onChange={(e) => setScalarSpecPath(e.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => void handleStartScalarTerminal()}
          >
            <Terminal size={11} />
            <span>{t('startScalarMock')}</span>
          </Button>
        </div>
      </div>

      {/* External CLI Bridge (Bruno / Apifox CLI) */}
      <div
        style={{
          padding: 10,
          borderRadius: 8,
          border: '1px solid var(--ui-border)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <strong>{t('cliBridgeTitle')}</strong>
          <div style={{ display: 'flex', gap: 4 }}>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => {
                void (async () => {
                  const res = await actions.scanWorkspace();
                  sdk.ui.toast({ message: res.message, tone: 'info' });
                })();
              }}
            >
              <RefreshCw size={11} />
              <span>{t('rescanCli')}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => void handleAskAiCliFailure()}
            >
              <Sparkles size={11} />
              <span>{t('askAiCliError')}</span>
            </Button>
          </div>
        </div>
        {store.cliTools.length === 0 ? (
          <div style={{ fontSize: 11.5, color: 'var(--ui-muted-foreground)' }}>
            No `.bru` (Bruno) or `apifox.json` configs discovered yet. Click Rescan Workspace.
          </div>
        ) : (
          store.cliTools.map((tool) => (
            <div
              key={tool.configPath}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: '4px 6px',
                borderRadius: 6,
                background: 'var(--ui-background)',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 500 }}>{tool.label}</div>
                <code style={{ fontSize: 10.5, color: 'var(--ui-muted-foreground)' }}>
                  {tool.command}
                </code>
              </div>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => void handleRunExternalCli(tool)}
              >
                <Play size={11} />
                <span>{t('runInTerminal')}</span>
              </Button>
            </div>
          ))
        )}
      </div>
    </>,
  );
}

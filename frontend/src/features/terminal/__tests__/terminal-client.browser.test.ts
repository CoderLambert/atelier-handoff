/**
 * @file 验证终端客户端的真实解析、连接和视图租约（Playwright L2 组件层）。
 * @implementation 复用 Playwright component fixture 与回环 WebSocket，核对隐藏应答、主题切换、输出阻塞时的输入回执与连接恢复。
 * @updated 2026-12-30T23:50:00+08:00
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT, sendJsonResponse } from '#e2e/drivers/component-bundle.js';
import {
  terminalClientFrameSchema,
  type TerminalClientFrame,
  type TerminalRecord,
} from '@shared/terminal';

const RECORD: TerminalRecord = {
  runtimeId: '11111111-1111-4111-8111-111111111111',
  terminalId: '22222222-2222-4222-8222-222222222222',
  sessionId: '33333333-3333-4333-8333-333333333333',
  projectId: '44444444-4444-4444-8444-444444444444',
  workspaceId: null,
  initialCwd: '/fixture',
  shellName: 'bash',
  cols: 80,
  rows: 24,
  state: 'running',
  createdAt: '2026-11-25T00:00:00.000Z',
  exitCode: null,
  exitSignal: null,
};

const XTERM_CSS = readFileSync(
  path.join(FRONTEND_ROOT, '..', 'node_modules', '@xterm', 'xterm', 'css', 'xterm.css'),
  'utf8',
);

const ENTRY_CODE = `
  import { Terminal } from '@xterm/xterm';
  import {
    getTerminalClient,
    activateTerminalRuntime,
    disposeTerminalClients,
  } from '@features/terminal/terminal-client';
  const record = ${JSON.stringify(RECORD)};
  activateTerminalRuntime(record.runtimeId);
  const client = getTerminalClient(record, { receive() {}, refreshRuntime() {} });
  let first, second, releaseWrite;
  const write = Terminal.prototype.write;
  Terminal.prototype.write = function (data, callback) {
    if (data === 'BLOCK_OUTPUT') {
      releaseWrite = () => write.call(this, data, callback);
      return;
    }
    write.call(this, data, callback);
  };
  window.fixture = {
    mount() { first = client.attachView(document.querySelector('#one')); },
    hide() { first?.release(); },
    detach() { second?.release(); },
    remount() { second = client.attachView(document.querySelector('#two')); },
    move() { second = client.attachView(document.querySelector('#two')); first?.release(); },
    state() { return client.getSnapshot(); },
    outputStalled() { return typeof releaseWrite === 'function'; },
    releaseOutput() { releaseWrite?.(); releaseWrite = undefined; },
    reconnect() { client.reconnect(); },
    dismissInputWarning() { client.acknowledgeInputWarning(); },
    runtime() { activateTerminalRuntime('55555555-5555-4555-8555-555555555555'); },
    dispose() { disposeTerminalClients(); },
  };
`;

test('hidden terminals still answer queries and old view cleanup cannot detach a new lease', async ({
  page,
  mountBundle,
}) => {
  // 禁用 WebGL 上下文以确定性回落到 xterm DOM 渲染器，便于逐 span 断言 truecolor/ANSI 前景色
  await page.addInitScript(() => {
    const origGetContext = HTMLCanvasElement.prototype.getContext.bind(HTMLCanvasElement.prototype);
    HTMLCanvasElement.prototype.getContext = function getContext(
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) {
      if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') {
        return null;
      }
      return (origGetContext as (...callArgs: unknown[]) => unknown).apply(this, [type, ...args]);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });

  const frames: TerminalClientFrame[] = [];
  const peers: WebSocket[] = [];
  let sockets: WebSocketServer | undefined;
  let connections = 0;
  let seq = 0;
  let acknowledgeInput = true;

  await mountBundle({
    entryCode: ENTRY_CODE,
    loader: 'ts',
    format: 'iife',
    headHtml: `<style>${XTERM_CSS} .viewport{width:800px;height:400px}.terminal-client{width:100%;height:100%;background:white;color:black} :root[data-theme="midnight"]{color-scheme:dark} :root[data-theme="midnight"] .terminal-client{background:#151b24;color:#e6edf3}</style>`,
    bodyHtml: '<div id="one" class="viewport"></div><div id="two" class="viewport"></div>',
    onRequest(_req, res, url) {
      if (url.pathname === '/api/bootstrap') {
        sendJsonResponse(res, 200, { csrfToken: 'fixture-token' });
        return;
      }
      if (url.pathname.endsWith('/attach-ticket')) {
        sendJsonResponse(res, 200, {
          runtimeId: RECORD.runtimeId,
          ticket: 'a'.repeat(64),
          expiresAt: '2099-01-01T00:00:00.000Z',
          streamPath: '/api/terminals/stream',
          protocol: 'atelier-terminal.v1',
        });
        return;
      }
      sendJsonResponse(res, 404, {});
    },
    onServerCreated(server) {
      sockets = new WebSocketServer({ server, handleProtocols: () => 'atelier-terminal.v1' });
      sockets.on('connection', (socket) => {
        connections += 1;
        peers.push(socket);
        const attachmentId =
          connections === 1
            ? '66666666-6666-4666-8666-666666666666'
            : '77777777-7777-4777-8777-777777777777';
        socket.send(
          JSON.stringify({
            type: 'snapshot',
            attachmentId,
            seq,
            screen: 'initial',
            terminal: RECORD,
          }),
        );
        socket.on('message', (data) => {
          const frame = terminalClientFrameSchema.parse(JSON.parse(data.toString()));
          frames.push(frame);
          if (frame.type === 'ready') {
            socket.send(
              JSON.stringify({
                type: 'readyAccepted',
                attachmentId,
                writable: true,
                terminal: RECORD,
              }),
            );
          }
          if (frame.type === 'input' && acknowledgeInput) {
            socket.send(
              JSON.stringify({ type: 'inputAccepted', attachmentId, inputSeq: frame.inputSeq }),
            );
          }
          if (frame.type === 'resize') {
            socket.send(
              JSON.stringify({
                type: 'resized',
                attachmentId,
                seq: ++seq,
                cols: frame.cols,
                rows: frame.rows,
              }),
            );
            socket.send(
              JSON.stringify({
                type: 'commandResult',
                attachmentId,
                commandSeq: frame.commandSeq,
                ok: true,
              }),
            );
          }
        });
      });
    },
    async onBeforeClose() {
      await page.evaluate(() => {
        const fixture = (window as { fixture?: { dispose?: () => void } }).fixture;
        fixture?.dispose?.();
      });
      for (const socket of peers) socket.terminate();
      if (sockets) {
        const wss = sockets;
        await new Promise<void>((resolve) => wss.close(() => resolve()));
      }
    },
  });

  expect(connections).toBe(0);
  await page.evaluate('window.fixture.mount()');
  await page.waitForFunction('window.fixture.state().phase === "connected"');
  await page.evaluate('window.fixture.move()');
  await expect(page.locator('#two .xterm')).toHaveCount(1);
  await expect(page.locator('#one .xterm')).toHaveCount(0);
  expect(connections).toBe(1);

  await page.evaluate('window.fixture.hide()');
  await page.evaluate('window.fixture.detach()');

  let peer = peers.at(-1);
  expect(peer).toBeDefined();
  const firstPeer = peer;
  const sendOutput = (data: string) => {
    firstPeer?.send(
      JSON.stringify({
        type: 'output',
        attachmentId: '66666666-6666-4666-8666-666666666666',
        seq: ++seq,
        data,
      }),
    );
  };

  sendOutput('\x1b[6n');
  await expect
    .poll(() =>
      frames.some(
        (frame) =>
          frame.type === 'input' &&
          frame.payload.encoding === 'utf8' &&
          /^\x1b\[\d+;\d+R$/u.test(frame.payload.data),
      ),
    )
    .toBe(true);
  expect(frames.filter((frame) => frame.type === 'input')).toHaveLength(1);
  await expect
    .poll(() => frames.some((frame) => frame.type === 'outputAck' && frame.seq === seq))
    .toBe(true);

  await page.evaluate('window.fixture.remount()');
  sendOutput('\r\n\x1b[38;2;198;208;245mPALE_TEXT\x1b[0m');
  const paleText = page.locator('#two .xterm-rows span').getByText('PALE_TEXT', { exact: true });
  await expect(paleText).toBeVisible();
  expect(await paleText.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(198, 208, 245)');

  sendOutput('\r\n\x1b[32mANSI_GREEN\x1b[0m');
  const ansiGreen = page.locator('#two .xterm-rows span').getByText('ANSI_GREEN', { exact: true });
  await expect(ansiGreen).toBeVisible();
  expect(await ansiGreen.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(158, 206, 106)');

  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'midnight';
  });
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('#two .xterm-rows span')).some(
      (el) =>
        el.textContent?.includes('ANSI_GREEN') &&
        getComputedStyle(el).color === 'rgb(158, 206, 106)',
    ),
  );
  expect(connections).toBe(1);

  sendOutput('BLOCK_OUTPUT');
  await page.waitForFunction('window.fixture.outputStalled()');
  await page.locator('#two .xterm-helper-textarea').fill('accepted-while-renderer-busy');
  await expect
    .poll(() =>
      frames.some(
        (frame) =>
          frame.type === 'input' &&
          frame.payload.encoding === 'utf8' &&
          frame.payload.data.includes('accepted-while-renderer-busy'),
      ),
    )
    .toBe(true);

  peer?.close(4000);
  await page.waitForFunction('window.fixture.state().phase === "disconnected"');
  expect(await page.evaluate('window.fixture.state().inputUnconfirmed')).toBe(false);

  await page.evaluate('window.fixture.releaseOutput()');
  await page.evaluate('window.fixture.reconnect()');
  await page.waitForFunction('window.fixture.state().phase === "connected"');

  peer = peers.at(-1);
  expect(peer).toBeDefined();
  const inputCount = frames.filter((frame) => frame.type === 'input').length;
  acknowledgeInput = false;
  await page.locator('#two .xterm-helper-textarea').fill('unconfirmed');
  await page.locator('#two .xterm-helper-textarea').press('Enter');
  await expect
    .poll(() => frames.filter((frame) => frame.type === 'input').length > inputCount)
    .toBe(true);

  peer?.terminate();
  await page.waitForFunction('window.fixture.state().inputUnconfirmed === true');
  await page.evaluate('window.fixture.dismissInputWarning()');
  await page.evaluate('window.fixture.reconnect()');
  await page.waitForFunction('window.fixture.state().phase === "connected"');
  expect(await page.evaluate('window.fixture.state().inputUnconfirmed')).toBe(false);
  expect(connections).toBeGreaterThanOrEqual(2);

  const countAfterReconnect = frames.filter((frame) => frame.type === 'input').length;
  await page.waitForTimeout(80);
  expect(frames.filter((frame) => frame.type === 'input')).toHaveLength(countAfterReconnect);

  await page.evaluate('window.fixture.runtime()');
  await expect(page.locator('.xterm')).toHaveCount(0);
  await expect.poll(() => peers.every((socket) => socket.readyState >= 2)).toBe(true);
});

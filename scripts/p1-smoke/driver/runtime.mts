/**
 * @file 提供 Linux 安装态验收驱动的共享运行时底座。
 * @implementation 封装证据保存、HTTP/API 请求、进程快照采样、角色识别以及设置与浏览器面板公共导航辅助，并定义启动与显示适配契约。
 * @updated 2026-12-29T21:13:00-06:00
 */
import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { readdir, readFile, readlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import {
  record,
  redact,
  type AcceptanceEvidence,
  type LaunchEvidence,
  type ProcessSample,
} from '../contracts.mjs';
import type { TerminalProcessIdentity } from '../terminal.mjs';

export type Chromium = typeof import('playwright-core').chromium;

export interface DisplayAdapter {
  prepareWaylandRuntimeLink(
    runtimeDir: string,
    socketPath: string,
    waylandDisplay: string,
  ): Promise<string>;
  smokeElectronDisplayArgs(mode: 'xvfb' | 'wayland'): string[];
  smokeElectronDisplayEnv(
    display: { mode: 'wayland'; waylandDisplay: string } | { mode: 'xvfb'; xDisplay: string },
    runtimeDir: string,
  ): Record<string, string>;
}

export interface Launch {
  child: ChildProcess;
  browser: Browser;
  page: Page;
  origin: string;
  directory: string;
  metric: LaunchEvidence;
  seen: Map<number, ProcessSample>;
  sample(): Promise<void>;
  stop(): Promise<void>;
}

export interface DriverContext {
  evidence: AcceptanceEvidence;
  terminalShells: TerminalProcessIdentity[];
  save(): Promise<void>;
}

export const root = '/smoke';
export const sampleInterval = 150;
export const freshStarts = 10;

export const redactLog = (text: string): string =>
  redact(text).replace(/\b[a-f0-9]{64}\b/gi, '<hex-64>');

export function createDriverContext(): DriverContext {
  const evidence: AcceptanceEvidence = {
    schema: 1,
    status: 'failed',
    phase: 'prerequisites',
    checks: {},
    launches: [],
  };
  const terminalShells: TerminalProcessIdentity[] = [];
  const save = async (): Promise<void> => {
    await writeFile(join(root, 'acceptance.json'), JSON.stringify(evidence, null, 2) + '\n', {
      mode: 0o600,
    });
  };
  return { evidence, terminalShells, save };
}

export async function appFetch(
  page: Page,
  path: string,
  mutation?: { method: 'POST' | 'PATCH'; body: Record<string, unknown>; token: string },
): Promise<{ status: number; body: string }> {
  return page.evaluate(
    async ({ path, mutation }) => {
      const response = await fetch(path, {
        signal: AbortSignal.timeout(5000),
        ...(mutation
          ? {
              method: mutation.method,
              headers: { 'Content-Type': 'application/json', 'x-atelier-token': mutation.token },
              body: JSON.stringify(mutation.body),
            }
          : {}),
      });
      return { status: response.status, body: await response.text() };
    },
    { path, mutation },
  );
}

export async function api(page: Page, path: string): Promise<Record<string, unknown>> {
  const response = await appFetch(page, path);
  assert.equal(response.status, 200, `API ${path}`);
  return record(JSON.parse(response.body), path);
}

export async function processes(): Promise<ProcessSample[]> {
  const rows: ProcessSample[] = [];
  for (const entry of await readdir('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const path = `/proc/${entry}`;
      const [stat, status, executable, cmdline] = await Promise.all([
        readFile(path + '/stat', 'utf8'),
        readFile(path + '/status', 'utf8'),
        readlink(path + '/exe'),
        readFile(path + '/cmdline', 'utf8'),
      ]);
      const fields = stat
        .slice(stat.lastIndexOf(')') + 2)
        .trim()
        .split(/\s+/);
      const state = fields[0],
        parent = Number(fields[1]),
        startTicks = fields[19];
      if (!state || !Number.isSafeInteger(parent) || !startTicks) continue;
      rows.push({
        pid: Number(entry),
        parent,
        state,
        executable,
        args: cmdline.split('\0').filter(Boolean),
        rssKiB: Number(/VmRSS:\s+(\d+)/.exec(status)?.[1] ?? 0),
        startTicks,
      });
    } catch {
      /* Process exited while its snapshot was being read. */
    }
  }
  return rows;
}

export function role(row: ProcessSample): string {
  if (
    row.executable ===
      '/opt/atelier/resources/runtime/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude' ||
    row.args.some((arg) => arg.includes('/claude-agent-sdk/cli.js'))
  )
    return 'packaged-sdk-cli';
  if (row.args.some((arg) => arg.endsWith('/server/main.js'))) return 'packaged-sidecar';
  return /(?:^|\s)--type=([a-z-]+)/.exec(row.args.join(' '))?.[1] ?? 'electron-main';
}

export async function settings(page: Page, offline: boolean): Promise<void> {
  const from = page.url();
  await page.getByRole('button', { name: '工作台设置', exact: true }).click();
  await page.waitForURL(/#\/settings\/models$/u);
  await page
    .getByText(offline ? '本机网关未连接' : '本机网关可访问', { exact: true })
    .waitFor({ state: 'visible' });
  await page.getByText('命令执行：当前环境不可用', { exact: true }).waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '更多导航操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '工作台后退', exact: true }).click();
  await page.waitForURL(from);
}

export async function openBrowserPanel(page: Page): Promise<void> {
  await page.getByRole('button', { name: '快捷入口', exact: true }).click();
  const search = page.getByRole('textbox', {
    name: '搜索动作、Git、面板或自动化任务…',
    exact: true,
  });
  await search.fill('浏览器');
  await page.getByRole('button', { name: /^浏览器/u }).click();
  await page.locator('.workspace-browser-panel').waitFor({ state: 'visible' });
}

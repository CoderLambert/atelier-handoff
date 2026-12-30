/**
 * @file 在隔离 Electron 渲染器中验收紧凑工作台布局。
 * @implementation 加载真实前端入口和回环 API 夹具，保持渲染沙箱开启，验证双语尺寸、导航及焦点并保存截图和 JSON；不启动生产 main、模型或用户数据。
 * @updated 2026-12-29T21:14:00-06:00
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ElectronApplication, Page } from 'playwright-core';
import { checkCase, screenshot } from './compact-layout/assertions.mjs';
import type { CaseResult } from './compact-layout/fixtures.mjs';
import {
  createFixtureServer,
  launchFixtureElectron,
  type FixtureServer,
} from './compact-layout/harness.mjs';

// Run from any directory: node --import tsx scripts/smoke/compact-layout.mts
// This is renderer acceptance with synthetic API/native-bridge data, not a production-main smoke.
const root = fileURLToPath(new URL('../..', import.meta.url));
const evidenceRoot = join(root, '.local/compact-layout');
await mkdir(evidenceRoot, { recursive: true });
const evidence = await mkdtemp(join(evidenceRoot, 'run-'));

async function sourceDigest() {
  const hash = createHash('sha256');
  for (const directory of ['frontend/src', 'shared/i18n']) {
    const base = join(root, directory);
    const files = (await readdir(base, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile() && /\.(?:tsx?|css)$/.test(entry.name))
      .map((entry) => join(entry.parentPath, entry.name))
      .sort();
    for (const file of files) hash.update(relative(root, file)).update(await readFile(file));
  }
  return hash.digest('hex');
}

const errors: string[] = [];
const cases: CaseResult[] = [];
let fixture: FixtureServer | undefined;
let application: ElectronApplication | undefined;
let page: Page | undefined;
let fatal: string | undefined;
let runtime: { electron: string; noSandboxSwitch: boolean } | undefined;
const startedAt = new Date().toISOString();
const before = await sourceDigest();
try {
  fixture = await createFixtureServer(root, evidenceRoot);
  application = await launchFixtureElectron(root, evidence, fixture.origin);
  runtime = await application.evaluate(({ app }) => {
    return {
      electron: process.versions.electron,
      noSandboxSwitch: app.commandLine.hasSwitch('no-sandbox'),
    };
  });
  assert.equal(runtime.noSandboxSwitch, false);
  page = await application.firstWindow();
  page.setDefaultTimeout(8_000);
  page.setDefaultNavigationTimeout(30_000);
  page.on('pageerror', (error) => errors.push(error.message));
  for (const locale of ['zh-CN', 'en'] as const) {
    for (const size of [
      { width: 1280, height: 800 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
    ]) {
      const result: CaseResult = { locale, ...size, checks: [] };
      cases.push(result);
      try {
        await checkCase(application, page, fixture.origin, evidence, result, fixture.resetState);
      } catch (error) {
        result.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
        await screenshot(
          page,
          join(evidence, `${locale}-${size.width}x${size.height}-failure.png`),
        ).catch(() => {});
      }
      console.log(
        `${result.error ? 'FAIL' : 'PASS'} ${locale} ${size.width}x${size.height}: ${result.checks.length} groups${result.error ? ` — ${result.error.split('\n')[0]}` : ''}`,
      );
    }
  }
} catch (error) {
  fatal = error instanceof Error ? (error.stack ?? error.message) : String(error);
} finally {
  await application
    ?.close()
    .catch((error: unknown) => errors.push(`Electron cleanup: ${String(error)}`));
  if (fixture?.vite.httpServer && 'closeAllConnections' in fixture.vite.httpServer)
    fixture.vite.httpServer.closeAllConnections();
  await fixture?.vite.close();
  await rm(join(evidence, 'profile'), { recursive: true, force: true });
  const after = await sourceDigest();
  const serverErrors = fixture?.serverErrors ?? [];
  const unexpectedRequests = fixture?.unexpectedRequests ?? [];
  const requests = fixture?.requests ?? [];
  const passed =
    !fatal &&
    cases.length === 6 &&
    cases.every((result) => !result.error) &&
    !errors.length &&
    !serverErrors.length &&
    !unexpectedRequests.length &&
    before === after;
  const report = {
    passed,
    startedAt,
    completedAt: new Date().toISOString(),
    sourceDigestBefore: before,
    sourceDigestAfter: after,
    runtime,
    scope:
      'Real frontend and sandboxed Electron renderer; synthetic HTTP/native browser bridge; no production main, model, PTY or user data.',
    cases,
    errors,
    serverErrors,
    unexpectedRequests,
    requests,
    fatal,
  };
  await writeFile(join(evidence, 'result.json'), `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(
    join(evidenceRoot, 'latest.json'),
    `${JSON.stringify({ evidence: relative(root, evidence), passed }, null, 2)}\n`,
  );
  console.log(
    `Compact layout ${passed ? 'passed' : 'failed'}; evidence: ${relative(root, evidence)}/result.json`,
  );
  if (!passed) process.exitCode = 1;
}

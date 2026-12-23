/**
 * @file 提供自定义本地 stdio LSP 5 秒真实 initialize 握手干跑探测（不污染主 LspManager）。
 * @implementation 解析宿主机绝对可执行路径，以受控环境拉起子进程发送标准 LSP initialize 请求，读取 serverInfo 与核心 capabilities 后立即 shutdown/exit 并强制回收子进程。
 * @updated 2026-12-22T20:50:00-08:00
 */
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  StreamMessageReader,
  StreamMessageWriter,
  createMessageConnection,
} from 'vscode-jsonrpc/node';
import {
  ExitNotification,
  InitializeRequest,
  ShutdownRequest,
  type InitializeResult,
} from 'vscode-languageserver-protocol';
import {
  FORBIDDEN_CUSTOM_LSP_ENV_KEYS,
  customLspServerSchema,
  type CustomLspServerConfig,
  type CustomLspTestResult,
} from '#shared/editor-extensions/index.js';
import { buildSafeSpawnCommand } from '#server/infra/platform/toolchain-paths.js';
import { resolveSystemPathExecutable } from './resolver.js';

const TEST_TIMEOUT_MS = 5_000;
const SHUTDOWN_GRACE_MS = 800;
const MAX_STDERR_BYTES = 4_096;

function buildSafeEnv(customEnv?: Readonly<Record<string, string>>): NodeJS.ProcessEnv {
  if (!customEnv) return process.env;
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(customEnv)) {
    if (FORBIDDEN_CUSTOM_LSP_ENV_KEYS.has(key.trim().toUpperCase())) continue;
    clean[key] = value;
  }
  return { ...process.env, ...clean };
}

export async function testCustomLspServer(
  rawConfig: CustomLspServerConfig,
  projectRoot?: string,
): Promise<CustomLspTestResult> {
  const startedAt = Date.now();
  const parsed = customLspServerSchema.safeParse(rawConfig);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid custom LSP configuration.',
      durationMs: Date.now() - startedAt,
    };
  }
  const config = parsed.data;

  const resolved = await resolveSystemPathExecutable(config.command);
  if (!resolved) {
    return {
      ok: false,
      error: `Executable "${config.command}" was not found in system PATH or desktop toolchain directories.`,
      durationMs: Date.now() - startedAt,
    };
  }

  let tempRoot: string | null = null;
  const cwd = projectRoot || (tempRoot = await mkdtemp(join(tmpdir(), 'atelier-lsp-probe-')));
  const spawnSpec = buildSafeSpawnCommand(resolved.command, config.args);
  let stderrText = '';
  let exitCode: number | null = null;

  const proc = spawn(spawnSpec.command, [...spawnSpec.args], {
    cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: buildSafeEnv(config.env),
    shell: false,
    ...(spawnSpec.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
    windowsHide: true,
  });

  if (!proc.stdin || !proc.stdout) {
    try {
      proc.kill('SIGKILL');
    } catch {
      // ignore
    }
    if (tempRoot) await rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
    return {
      ok: false,
      resolvedCommand: resolved.command,
      error: 'Failed to open stdio pipes for custom LSP process.',
      durationMs: Date.now() - startedAt,
    };
  }

  proc.stderr?.on('data', (chunk: Buffer) => {
    if (stderrText.length < MAX_STDERR_BYTES) {
      stderrText += chunk.toString('utf8').slice(0, MAX_STDERR_BYTES - stderrText.length);
    }
  });

  const exitPromise = new Promise<number | null>((resolveExit) => {
    proc.once('exit', (code) => {
      exitCode = code;
      resolveExit(code);
    });
    proc.once('error', () => resolveExit(null));
  });

  const connection = createMessageConnection(
    new StreamMessageReader(proc.stdout),
    new StreamMessageWriter(proc.stdin),
  );
  connection.listen();

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const rootUri = pathToFileURL(cwd).href;
    const initPromise = connection.sendRequest(InitializeRequest.type, {
      processId: process.pid,
      clientInfo: { name: 'Atelier IDE Probe', version: '1.0.0' },
      rootUri,
      workspaceFolders: [{ uri: rootUri, name: 'probe' }],
      ...(config.initializationOptions
        ? { initializationOptions: config.initializationOptions }
        : {}),
      capabilities: {
        textDocument: {
          hover: {},
          completion: {},
          definition: {},
          formatting: {},
          publishDiagnostics: {},
        },
      },
    });

    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`LSP initialize handshake timed out after ${TEST_TIMEOUT_MS}ms.`)),
        TEST_TIMEOUT_MS,
      );
    });

    const earlyExitPromise = exitPromise.then((code) => {
      throw new Error(`Process exited prematurely with code ${code ?? 'unknown'}.`);
    });

    const initResult: InitializeResult = await Promise.race([
      initPromise,
      timeoutPromise,
      earlyExitPromise,
    ]);

    const caps = initResult.capabilities ?? {};
    // Best-effort graceful shutdown
    let shutdownTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        connection.sendRequest(ShutdownRequest.type).catch(() => undefined),
        new Promise<void>((r) => {
          shutdownTimer = setTimeout(r, SHUTDOWN_GRACE_MS);
          shutdownTimer.unref?.();
        }),
      ]);
    } finally {
      if (shutdownTimer) clearTimeout(shutdownTimer);
    }
    await connection.sendNotification(ExitNotification.type).catch(() => undefined);

    return {
      ok: true,
      resolvedCommand: resolved.command,
      ...(initResult.serverInfo
        ? {
            serverInfo: {
              name: initResult.serverInfo.name,
              ...(initResult.serverInfo.version ? { version: initResult.serverInfo.version } : {}),
            },
          }
        : {}),
      capabilities: {
        hover: Boolean(caps.hoverProvider),
        completion: Boolean(caps.completionProvider),
        definition: Boolean(caps.definitionProvider),
        formatting: Boolean(caps.documentFormattingProvider),
        diagnostics: Boolean(caps.diagnosticProvider) || Boolean(caps.textDocumentSync),
      },
      ...(stderrText.trim() ? { stderr: stderrText.trim() } : {}),
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      resolvedCommand: resolved.command,
      exitCode,
      ...(stderrText.trim() ? { stderr: stderrText.trim() } : {}),
      error: msg,
      durationMs: Date.now() - startedAt,
    };
  } finally {
    if (timer) clearTimeout(timer);
    try {
      connection.dispose();
    } catch {
      // ignore
    }
    if (proc.exitCode === null && !proc.killed) {
      try {
        proc.kill('SIGTERM');
      } catch {
        // ignore
      }
      let killTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          exitPromise,
          new Promise<void>((r) => {
            killTimer = setTimeout(r, 300);
            killTimer.unref?.();
          }),
        ]);
      } finally {
        if (killTimer) clearTimeout(killTimer);
      }
      if (proc.exitCode === null) {
        try {
          proc.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    }
    if (tempRoot) {
      await rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

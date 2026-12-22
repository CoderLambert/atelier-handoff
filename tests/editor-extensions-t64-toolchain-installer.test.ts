/**
 * @file 验证 T6.4 极薄 L2 go/uv 隔离安装器、resolver 悬空软链健康自检与 L4 缺失运行时 UI 引导。
 * @implementation 按 TDD 红绿重构顺序验证 GOBIN/GOTOOLCHAIN=auto/GOPROXY 回退、uv 虚拟环境隔离、悬空软链可恢复状态及侧栏 L4 重新检测按钮契约。
 * @updated 2026-12-22T04:58:00-08:00
 */
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { BUILTIN_LSP_EXTENSIONS } from '../shared/editor-extensions/index.js';
import {
  checkManagedPackageHealth,
  managedPackageDir,
  resolveManagedPackage,
} from '../server/modules/editor-extensions/resolver.js';
import {
  installViaGoToolchain,
  installViaUvToolchain,
  type ToolchainExecFn,
} from '../server/modules/editor-extensions/toolchain-installer.js';

const REPO_ROOT = resolve(import.meta.dirname, '..');

async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-t64-'));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('T6.4: installViaGoToolchain isolates GOBIN, injects GOTOOLCHAIN=auto, and falls back to GOPROXY mirror on timeout', async () => {
  await withTempDir(async (dir) => {
    const calls: Array<{
      cmd: string;
      args: readonly string[];
      env: NodeJS.ProcessEnv;
    }> = [];
    const events: string[] = [];

    const mockExec: ToolchainExecFn = async (cmd, args, opts) => {
      calls.push({ cmd, args, env: { ...opts.env } });
      if (calls.length === 1) {
        const err = new Error('connect ETIMEDOUT proxy.golang.org') as NodeJS.ErrnoException;
        err.code = 'ETIMEDOUT';
        throw err;
      }
      const gobin = opts.env.GOBIN;
      assert.ok(gobin, 'GOBIN must be injected');
      await mkdir(gobin, { recursive: true });
      const binPath = join(gobin, process.platform === 'win32' ? 'gopls.exe' : 'gopls');
      await writeFile(binPath, '#!/bin/sh\necho gopls\n', 'utf8');
      await chmod(binPath, 0o755);
      return { stdout: '', stderr: '' };
    };

    const receipt = await installViaGoToolchain({
      dataDir: dir,
      extensionId: 'lsp.go',
      packageSpec: 'golang.org/x/tools/gopls@v0.18.1',
      binaryName: 'gopls',
      version: '0.18.1',
      goBinary: '/usr/local/go/bin/go',
      execImpl: mockExec,
      beforeSwap: async () => {
        events.push('beforeSwap');
      },
    });

    assert.equal(calls.length, 2, 'Should retry with fallback GOPROXY after timeout');
    assert.equal(calls[0]?.cmd, '/usr/local/go/bin/go');
    assert.deepEqual(calls[0]?.args, ['install', 'golang.org/x/tools/gopls@v0.18.1']);
    assert.equal(calls[0]?.env.GOTOOLCHAIN, 'auto');
    assert.match(calls[0]?.env.GOPROXY ?? '', /proxy\.golang\.org/);
    assert.equal(calls[1]?.env.GOTOOLCHAIN, 'auto');
    assert.match(calls[1]?.env.GOPROXY ?? '', /goproxy\.cn/);
    assert.deepEqual(events, ['beforeSwap']);
    assert.equal(receipt.entryKind, 'native-binary');

    const resolved = await resolveManagedPackage(dir, 'lsp.go');
    assert.ok(resolved);
    assert.equal(resolved.source, 'managed');
    assert.equal(resolved.version, '0.18.1');
  });
});

test('T6.4: installViaUvToolchain creates isolated venv and checkManagedPackageHealth detects dangling symlinks as recoverable', async () => {
  await withTempDir(async (dir) => {
    const calls: Array<{ cmd: string; args: readonly string[] }> = [];

    const mockExec: ToolchainExecFn = async (cmd, args) => {
      calls.push({ cmd, args });
      if (args[0] === 'venv') {
        const venvDir = args[1];
        assert.ok(venvDir);
        const binDir = join(venvDir, process.platform === 'win32' ? 'Scripts' : 'bin');
        await mkdir(binDir, { recursive: true });
        const fakePython = join(binDir, process.platform === 'win32' ? 'python.exe' : 'python');
        await writeFile(fakePython, '#!/bin/sh\n', 'utf8');
        await chmod(fakePython, 0o755);
      } else if (args[0] === 'pip' && args[1] === 'install') {
        const pyIdx = args.indexOf('--python');
        const pyPath = args[pyIdx + 1];
        assert.ok(pyPath);
        const binDir = join(pyPath, '..');
        const toolPath = join(binDir, process.platform === 'win32' ? 'ruff.exe' : 'ruff');
        await writeFile(toolPath, '#!/bin/sh\necho ruff\n', 'utf8');
        await chmod(toolPath, 0o755);
      }
      return { stdout: '', stderr: '' };
    };

    const receipt = await installViaUvToolchain({
      dataDir: dir,
      extensionId: 'lsp.ruff',
      packageSpec: 'ruff==0.11.4',
      binaryName: 'ruff',
      version: '0.11.4',
      uvBinary: '/usr/local/bin/uv',
      execImpl: mockExec,
    });

    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.args[0], 'venv');
    assert.equal(calls[1]?.args[0], 'pip');
    assert.equal(receipt.entryKind, 'native-binary');

    const healthy = await checkManagedPackageHealth(dir, 'lsp.ruff');
    assert.equal(healthy.status, 'healthy');

    // Simulate dangling symlink (e.g., system Python upgraded and removed old target)
    const pkgDir = managedPackageDir(dir, 'lsp.ruff');
    const entryAbs = join(pkgDir, receipt.entryRelativePath);
    const missingTarget = join(dir, 'deleted-python-runtime');
    await unlink(entryAbs);
    await symlink(missingTarget, entryAbs);

    const broken = await checkManagedPackageHealth(dir, 'lsp.ruff');
    assert.equal(broken.status, 'dangling-symlink');
    assert.equal(await resolveManagedPackage(dir, 'lsp.ruff'), null);
  });
});

test('T6.4: L4 system-runtime manifests define OS installHints and ExtensionsSidebar exposes Re-detect guidance', async () => {
  for (const id of ['lsp.java', 'lsp.kotlin', 'lsp.go']) {
    const manifest = BUILTIN_LSP_EXTENSIONS.find((m) => m.id === id);
    assert.ok(manifest, `Expected manifest ${id}`);
    assert.ok(manifest.installHints?.macos, `${id} must define macos installHint`);
    assert.ok(manifest.installHints?.linux, `${id} must define linux installHint`);
    assert.ok(manifest.installHints?.windows, `${id} must define windows installHint`);
  }

  const sidebarSrc = await readFile(
    join(REPO_ROOT, 'examples/plugins/code-explorer-ide/src/client/ExtensionsSidebar.tsx'),
    'utf8',
  );
  assert.match(sidebarSrc, /extensions\.redetect/);
  assert.doesNotMatch(sidebarSrc, /<select\b/, 'ExtensionsSidebar must not use raw native <select>');
});

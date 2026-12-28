/**
 * @file 验证编辑器文件加载辅助函数的直读优先路径、服务端 byteSize 复用与旧宿主 Worker 回退。
 * @implementation 覆盖 sdk.workbench.files.readContent 命中时跳过 worker IPC 与 TextEncoder、缺省 byteSize 兜底、aborted/错误透传及旧宿主降级。
 * @updated 2026-12-28T13:26:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadTabFileFast } from './load-tab-file';

test('loadTabFileFast uses sdk.workbench.files.readContent and server byteSize without calling worker', async () => {
  let workerCalls = 0;
  const sdk = {
    workbench: {
      files: {
        readContent: async () => ({
          ok: true as const,
          data: {
            path: 'src/app.ts',
            text: 'const s = "你好";\n',
            mtimeMs: 1735420000000,
            byteSize: 19,
            readOnly: true,
          },
        }),
      },
    },
    worker: {
      call: async <T>(): Promise<T> => {
        workerCalls += 1;
        return {} as T;
      },
    },
  };

  const result = await loadTabFileFast(sdk, { filePath: 'src/app.ts', projectId: 'proj-1' });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.text, 'const s = "你好";\n');
    assert.equal(result.fileSize, 19);
    assert.equal(result.mtimeMs, 1735420000000);
    assert.equal(result.readOnly, true);
    assert.equal(result.source, 'direct');
  }
  assert.equal(workerCalls, 0, 'fast path must never touch worker IPC queue');
});

test('loadTabFileFast computes UTF-8 byteSize only when legacy host omits byteSize', async () => {
  const text = '你好世界';
  const sdk = {
    workbench: {
      files: {
        readContent: async () => ({
          ok: true as const,
          data: {
            path: 'src/cn.ts',
            text,
            mtimeMs: 12345,
          },
        }),
      },
    },
    worker: {
      call: async <T>(): Promise<T> => ({}) as T,
    },
  };

  const result = await loadTabFileFast(sdk, { filePath: 'src/cn.ts', projectId: 'proj-1' });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.fileSize, 12);
    assert.equal(result.mtimeMs, 12345);
    assert.equal(result.readOnly, false);
  }
});

test('loadTabFileFast propagates direct read errors and aborts without falling back to worker', async () => {
  let workerCalls = 0;
  const sdk = {
    workbench: {
      files: {
        readContent: async () => ({
          ok: false as const,
          reason: 'invalid-target' as const,
          message: 'ENOENT: file missing',
        }),
      },
    },
    worker: {
      call: async <T>(): Promise<T> => {
        workerCalls += 1;
        return {} as T;
      },
    },
  };

  const result = await loadTabFileFast(sdk, { filePath: 'src/gone.ts', projectId: 'proj-1' });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, 'invalid-target');
    assert.match(result.message, /ENOENT/);
  }
  assert.equal(workerCalls, 0);
});

test('loadTabFileFast falls back to worker fs.stat + fs.readFile only when direct readContent is unavailable', async () => {
  const calls: string[] = [];
  const sdk = {
    worker: {
      call: async <T>(method: string): Promise<T> => {
        calls.push(method);
        if (method === 'fs.stat') {
          return { size: 42, mtimeMs: 9999 } as T;
        }
        return { content: 'legacy content' } as T;
      },
    },
  };

  const result = await loadTabFileFast(sdk, { filePath: 'src/old.ts', projectId: 'proj-1' });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.text, 'legacy content');
    assert.equal(result.fileSize, 42);
    assert.equal(result.mtimeMs, 9999);
    assert.equal(result.source, 'worker');
  }
  assert.deepEqual(calls.sort(), ['fs.readFile', 'fs.stat']);
});

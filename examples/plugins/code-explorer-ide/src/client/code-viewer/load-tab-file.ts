/**
 * @file 提供编辑器标签页与分屏面板共享的快速文件加载辅助函数。
 * @implementation 优先通过宿主 sdk.workbench.files.readContent 直读并复用服务端 byteSize，仅在旧宿主缺少该能力时回退至 worker fs.stat + fs.readFile。
 * @updated 2026-12-28T13:27:00-08:00
 */
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import type { FileStatResponse, ReadFileResponse } from '../types';

const UTF8_ENCODER = new TextEncoder();

export interface LoadTabFileRequest {
  readonly filePath: string;
  readonly projectId: string | null;
}

export type LoadTabFileResult =
  | {
      readonly ok: true;
      readonly text: string;
      readonly fileSize: number;
      readonly mtimeMs: number | undefined;
      readonly readOnly: boolean;
      readonly source: 'direct' | 'worker';
    }
  | {
      readonly ok: false;
      readonly reason?: string;
      readonly message: string;
    };

export type LoadTabFileSdk = {
  readonly workbench?: {
    readonly files?: {
      readonly readContent?: AtelierHostSDK['workbench']['files']['readContent'];
    };
  };
  readonly worker: {
    readonly call: <T = unknown>(
      method: string,
      params?: Record<string, unknown>,
      options?: { readonly projectId?: string | null },
    ) => Promise<T>;
  };
};

function resolveUtf8ByteSize(text: string, reportedByteSize: number | undefined): number {
  if (
    typeof reportedByteSize === 'number' &&
    Number.isFinite(reportedByteSize) &&
    reportedByteSize >= 0
  ) {
    return reportedByteSize;
  }
  return UTF8_ENCODER.encode(text).byteLength;
}

/**
 * Loads a text file for an editor tab using the host direct HTTP bridge when available,
 * avoiding worker IPC queuing and client-side UTF-8 re-encoding.
 */
export async function loadTabFileFast(
  sdk: LoadTabFileSdk,
  request: LoadTabFileRequest,
): Promise<LoadTabFileResult> {
  const { filePath, projectId } = request;
  const directReadFn = sdk.workbench?.files?.readContent;

  if (typeof directReadFn === 'function') {
    try {
      const res = await directReadFn({ path: filePath, projectId });
      if (res.ok) {
        if (!res.data) {
          return {
            ok: false,
            message: 'Empty file response',
          };
        }
        const text = String(res.data.text ?? '');
        return {
          ok: true,
          text,
          fileSize: resolveUtf8ByteSize(text, res.data.byteSize),
          mtimeMs:
            typeof res.data.mtimeMs === 'number' && Number.isFinite(res.data.mtimeMs)
              ? res.data.mtimeMs
              : undefined,
          readOnly: Boolean(res.data.readOnly),
          source: 'direct',
        };
      }
      return {
        ok: false,
        reason: res.reason,
        message: res.message || 'Failed to read file',
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }

  // Fallback for older hosts that do not expose workbench.files.readContent.
  try {
    const [st, readRes] = await Promise.all([
      sdk.worker
        .call<FileStatResponse>('fs.stat', { path: filePath }, { projectId })
        .catch(() => null),
      sdk.worker.call<ReadFileResponse>('fs.readFile', { path: filePath }, { projectId }),
    ]);
    const text = String(readRes?.content ?? '');
    const mtimeMs =
      typeof st?.mtimeMs === 'number' && Number.isFinite(st.mtimeMs) ? st.mtimeMs : undefined;
    const fileSize =
      st?.size !== undefined && Number.isFinite(Number(st.size))
        ? Math.max(0, Number(st.size))
        : resolveUtf8ByteSize(text, undefined);
    return {
      ok: true,
      text,
      fileSize,
      mtimeMs,
      readOnly: false,
      source: 'worker',
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

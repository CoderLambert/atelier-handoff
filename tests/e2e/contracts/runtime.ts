/**
 * @file 定义双模式 E2E 驱动、运行时句柄、隔离工作区种子与桌面桥替身的共享类型契约。
 * @implementation 纯类型定义模块（零运行时逻辑），供 drivers、seeding、fixtures 与 specs 单向引用。
 * @updated 2026-12-30T14:40:00+08:00
 */
import type { ElectronApplication, Page } from '@playwright/test';
import type { UiTheme } from '#shared/desktop/ui/theme.js';

export type E2EMode = 'web' | 'desktop';

export interface MockGatewayRequestRecord {
  readonly method: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  readonly body: string;
}

export interface MockGatewayHandle {
  readonly origin: string;
  readonly requests: readonly MockGatewayRequestRecord[];
  clearRequests(): void;
  close(): Promise<void>;
}

export interface RuntimeHandle {
  readonly mode: E2EMode;
  readonly origin: string;
  readonly dataDir: string;
  readonly tmpRoot: string;
  readonly mockGateway: MockGatewayHandle;
  readonly electronApp?: ElectronApplication;
  readonly initialPage?: Page;
  close(): Promise<void>;
}

export interface WorkspaceSeed {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly sessionId?: string;
}

export interface SeedProjectOptions {
  readonly name?: string;
  readonly createSession?: boolean;
}

export interface BridgeStubSpec {
  readonly initialTheme?: UiTheme;
}

export interface ElectronAvailability {
  readonly available: boolean;
  readonly executablePath?: string;
  readonly reason?: string;
}

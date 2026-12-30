/**
 * @file 定义 E2E 步骤取证、双主题截屏清单与运行期守卫错误匹配契约。
 * @implementation 基于仓内共享 UiTheme 枚举声明默认双主题（obsidian / midnight）截屏配置与守卫断言接口。
 * @updated 2026-12-30T14:40:00+08:00
 */
import type { UiTheme } from '#shared/desktop/ui/theme.js';

export type ThemeCaptureList = readonly UiTheme[];

export const DEFAULT_CAPTURE_THEMES: ThemeCaptureList = ['obsidian', 'midnight'];

export type ErrorMatcher = string | RegExp | ((message: string) => boolean);

export interface StepEvidenceOptions {
  readonly capture?: boolean;
  readonly themes?: ThemeCaptureList;
}

export interface RuntimeGuardController {
  assertClean(contextLabel?: string): void;
  expectErrors<T>(action: () => Promise<T>, matcher: ErrorMatcher): Promise<T>;
  dispose(): void;
}

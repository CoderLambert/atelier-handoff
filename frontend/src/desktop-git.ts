/**
 * @file 提供前端访问桌面端 Git 桥接接口的统一入口。
 * @implementation 委托 desktop-rpc Git 适配器，优先走 Typed RPC 并兼容旧 window.atelierGit，纯 Web 环境返回 undefined。
 * @updated 2026-12-03T22:32:00-06:00
 */
import type { DesktopGitBridge } from '@shared/desktop-git';
import { resolveDesktopGitBridge } from './desktop-rpc/git';

export function desktopGitBridge(): DesktopGitBridge | undefined {
  return resolveDesktopGitBridge();
}

export const getDesktopGitBridge = desktopGitBridge;

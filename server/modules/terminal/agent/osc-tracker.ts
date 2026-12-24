/**
 * @file 消费 @xterm/headless parser.registerOscHandler 转发的 OSC 133/633/7 语义载荷。
 * @implementation 零手写字节流切分，区分 OSC 7 URL 编码（含远端 SSH 主机隔离与 Windows 盘符还原）与 OSC 633 属性转义，维护命令阶段、命令启动时间戳、退出码与实时 cwd。
 * @updated 2026-12-24T23:55:00+08:00
 */
import { hostname } from 'node:os';
import { fileURLToPath } from 'node:url';
import type { TerminalCommandPhase, TerminalOscState } from '#shared/terminal/agent.js';

const MAX_OSC_PAYLOAD_CHARS = 4096;

export interface TerminalOscTrackerOptions {
  readonly localHostname?: string;
  readonly platform?: NodeJS.Platform;
  readonly now?: () => number;
}

function unescapeVsCodeProperty(raw: string): string {
  return raw.replace(/\\(?:x([0-9a-fA-F]{2})|(\\))/gu, (match, hex: string | undefined, slash) => {
    if (slash) return '\\';
    if (hex) return String.fromCharCode(Number.parseInt(hex, 16));
    return match;
  });
}

function parseOsc7Url(
  rawUrl: string,
  localHostname: string,
  platform: NodeJS.Platform,
): { readonly liveCwd: string | null; readonly remoteHost: string | null } | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'file:') return null;

  const host = parsed.hostname.trim().toLowerCase();
  const isLocal = !host || host === 'localhost' || host === localHostname.trim().toLowerCase();
  if (!isLocal) {
    return { liveCwd: null, remoteHost: parsed.hostname.trim() };
  }

  try {
    const normalized = new URL(`file://${parsed.pathname}`);
    const localPath = fileURLToPath(normalized, { windows: platform === 'win32' });
    return { liveCwd: localPath || null, remoteHost: null };
  } catch {
    return null;
  }
}

export class TerminalOscTracker {
  private readonly localHostname: string;
  private readonly platform: NodeJS.Platform;
  private readonly now: () => number;
  private integrationActive = false;
  private phase: TerminalCommandPhase = 'unknown';
  private lastExitCode: number | null = null;
  private liveCwd: string | null = null;
  private remoteHost: string | null = null;
  private commandStartedAtMs: number | null = null;

  constructor(options: TerminalOscTrackerOptions = {}) {
    this.localHostname = options.localHostname ?? hostname();
    this.platform = options.platform ?? process.platform;
    this.now = options.now ?? Date.now;
  }

  handleOsc(ident: number, data: string): void {
    if (!data || data.length > MAX_OSC_PAYLOAD_CHARS) return;

    if (ident === 7) {
      const parsed = parseOsc7Url(data, this.localHostname, this.platform);
      if (!parsed) return;
      if (parsed.remoteHost) {
        this.remoteHost = parsed.remoteHost;
      } else if (parsed.liveCwd) {
        this.liveCwd = parsed.liveCwd;
        this.remoteHost = null;
      }
      return;
    }

    if (ident !== 133 && ident !== 633) return;

    const parts = data.split(';');
    const command = parts[0];
    if (command === 'A' || command === 'B') {
      this.integrationActive = true;
      this.phase = 'prompt';
      this.commandStartedAtMs = null;
      return;
    }
    if (command === 'C') {
      this.integrationActive = true;
      this.phase = 'executing';
      this.commandStartedAtMs = this.now();
      return;
    }
    if (command === 'D') {
      this.integrationActive = true;
      this.phase = 'prompt';
      this.commandStartedAtMs = null;
      const rawCode = parts[1]?.trim();
      if (rawCode && /^-?\d+$/u.test(rawCode)) {
        const parsedCode = Number.parseInt(rawCode, 10);
        this.lastExitCode = Number.isSafeInteger(parsedCode) ? parsedCode : null;
      } else {
        this.lastExitCode = null;
      }
      return;
    }
    if (ident === 633 && command === 'P') {
      const property = parts.slice(1).join(';');
      if (property.startsWith('Cwd=')) {
        const decoded = unescapeVsCodeProperty(property.slice(4)).trim();
        if (decoded) {
          this.liveCwd = decoded;
          this.remoteHost = null;
        }
      }
    }
  }

  snapshot(): TerminalOscState {
    return {
      integrationActive: this.integrationActive,
      phase: this.phase,
      lastExitCode: this.lastExitCode,
      liveCwd: this.liveCwd,
      remoteHost: this.remoteHost,
      commandStartedAtMs: this.commandStartedAtMs,
    };
  }
}

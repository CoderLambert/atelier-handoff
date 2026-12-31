/**
 * @file 提供工具一次性调用票据门禁与项目目录写操作串行锁。
 * @implementation 按调用 ID 去重签发，绑定工具、参数、SDK 提示与子任务，核销后防止重放，并串行化获批写入。
 * @updated 2027-01-01T02:17:50+08:00
 */
import { randomUUID } from 'node:crypto';
import { fingerprint } from '#server/infra/attachments/files.js';

export interface ToolTicketEntry {
  id: string;
  name: string;
  hash: string;
  subagentId?: string;
  sdkPromptId?: string;
}

export function callHash(args: Record<string, unknown>): string {
  return fingerprint(
    JSON.stringify(args, (_key, value) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
        : value,
    ),
  );
}

/** Issues and verifies one-time tickets binding PreToolUse hooks to MCP tool handlers. */
export class ToolInvocationGate {
  private readonly issued = new Map<string, string>();
  private readonly tickets = new Map<string, ToolTicketEntry>();

  constructor(private readonly isActorActive: (subagentId: string) => boolean = () => true) {}

  issue(
    id: string,
    name: string,
    args: Record<string, unknown>,
    subagentId?: string,
    sdkPromptId?: string,
  ): string {
    const previous = this.issued.get(id);
    if (previous) {
      const prior = this.matchingEntry(previous, name, args);
      if (
        prior &&
        prior.subagentId === subagentId &&
        prior.sdkPromptId === (sdkPromptId || undefined)
      )
        return previous;
      throw new Error('Tool call already issued');
    }
    const ticket = randomUUID();
    this.issued.set(id, ticket);
    this.tickets.set(ticket, {
      id,
      name,
      hash: callHash(args),
      subagentId,
      ...(sdkPromptId && { sdkPromptId }),
    });
    return ticket;
  }

  matches(ticket: unknown, name: string, args: Record<string, unknown>, id: string): boolean {
    return typeof ticket === 'string' && this.matchingEntry(ticket, name, args)?.id === id;
  }

  private matchingEntry(ticket: string, name: string, args: Record<string, unknown>) {
    const entry = this.tickets.get(ticket);
    return entry?.name === name && entry.hash === callHash(args) ? entry : undefined;
  }

  claim(ticket: unknown, name: string, args: Record<string, unknown>): ToolTicketEntry | undefined {
    if (typeof ticket !== 'string') return undefined;
    const entry = this.matchingEntry(ticket, name, args);
    if (!entry) return undefined;
    this.tickets.delete(ticket);
    if (!entry.subagentId || this.isActorActive(entry.subagentId)) return entry;
    return undefined;
  }

  revokeForActor(subagentId: string): void {
    for (const [ticket, entry] of this.tickets) {
      if (entry.subagentId === subagentId) this.tickets.delete(ticket);
    }
  }

  clear(): void {
    this.issued.clear();
    this.tickets.clear();
  }
}

/** Acquired at execution time, after user approval. Held until the actual side effect settles. */
export class ProjectWrites {
  private readonly tails = new Map<string, Promise<void>>();

  async run<T>(
    verify: () => void | Promise<void>,
    effect: () => Promise<T>,
    directory = '',
  ): Promise<T> {
    const previous = this.tails.get(directory);
    let unlock: () => void = () => {};
    const tail = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    this.tails.set(directory, tail);
    try {
      await previous;
      await verify();
      return await effect();
    } finally {
      if (this.tails.get(directory) === tail) this.tails.delete(directory);
      unlock();
    }
  }
}

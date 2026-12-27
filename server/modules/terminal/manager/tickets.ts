/**
 * @file 管理人工终端 WebSocket 连接一次性票据的签发、核销与撤销。
 * @implementation 强校验 Origin、TTL 与终端会话状态，并在关闭或重签时回收旧票据。
 * @updated 2026-12-26T07:38:00-06:00
 */
import { randomBytes } from 'node:crypto';
import {
  terminalLimits,
  terminalProtocol,
  terminalStreamPath,
  type TerminalTicketResponse,
} from '#shared/terminal.js';
import { isTerminalClosedOrClosing, type TerminalInstance } from '../terminal-instance.js';
import { terminalError, type TerminalTicket } from './types.js';

export interface TicketHost {
  assertRuntime(runtimeId: string): void;
  assertSupported(): void;
  owned(sessionId: string, terminalId: string): TerminalInstance;
  assertTerminalSession(entry: TerminalInstance): void;
}

export function revokeTerminalTickets(
  tickets: Map<string, TerminalTicket>,
  terminalId: string,
): void {
  for (const [token, claim] of tickets) {
    if (claim.terminalId === terminalId || claim.expiresAt <= Date.now()) {
      tickets.delete(token);
    }
  }
}

export function issueTerminalTicket(
  tickets: Map<string, TerminalTicket>,
  host: TicketHost,
  sessionId: string,
  runtimeId: string,
  terminalId: string,
  origin: string,
): TerminalTicketResponse {
  host.assertRuntime(runtimeId);
  host.assertSupported();
  try {
    if (!origin || new URL(origin).origin !== origin) throw new Error();
  } catch {
    throw terminalError('ORIGIN_DENIED', 403);
  }
  const entry = host.owned(sessionId, terminalId);
  if (isTerminalClosedOrClosing(entry.record.state) || entry.record.state === 'creating')
    throw terminalError('TERMINAL_CLOSED');
  if (entry.record.state !== 'exited') host.assertTerminalSession(entry);
  revokeTerminalTickets(tickets, terminalId);
  const ticket = randomBytes(32).toString('hex');
  const expiresAt = Date.now() + terminalLimits.ticketTtlMs;
  tickets.set(ticket, { sessionId, terminalId, origin, expiresAt });
  return {
    runtimeId,
    ticket,
    expiresAt: new Date(expiresAt).toISOString(),
    streamPath: terminalStreamPath,
    protocol: terminalProtocol,
  };
}

export function consumeTerminalTicket(
  tickets: Map<string, TerminalTicket>,
  host: TicketHost,
  ticket: string,
  origin: string,
): { sessionId: string; terminalId: string } {
  host.assertSupported();
  const claim = tickets.get(ticket);
  if (!claim || claim.origin !== origin || claim.expiresAt <= Date.now())
    throw terminalError('TERMINAL_TICKET_INVALID', 403);
  tickets.delete(ticket);
  const entry = host.owned(claim.sessionId, claim.terminalId);
  if (isTerminalClosedOrClosing(entry.record.state)) throw terminalError('TERMINAL_CLOSED');
  if (entry.record.state !== 'exited') host.assertTerminalSession(entry);
  return { sessionId: claim.sessionId, terminalId: claim.terminalId };
}

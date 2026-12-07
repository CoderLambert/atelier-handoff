/**
 * @file 实现项目工单、阶段与原子会话引用的类型化 SQLite 仓储。
 * @implementation 提供工单序号分配、状态/阶段读写及面向 ScopeProvider 与可见性过滤的快速查询。
 * @updated 2026-12-07T06:54:00-06:00
 */
import { asc, desc, eq, max } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { AppError } from '#shared/errors.js';
import {
  ticketAttentionKindSchema,
  ticketSessionRoleSchema,
  ticketStageKindSchema,
  ticketStageStatusSchema,
  ticketStatusSchema,
  type Ticket,
  type TicketDetail,
  type TicketSessionRef,
  type TicketStage,
} from '#shared/tickets/types.js';
import { permissionTierSchema } from '#shared/run/permission-tier.js';
import { sessionDeletionRepository } from './session-deletion.js';
import { ticketSessionRefs, ticketStages, tickets } from '../schema/tickets.js';

function mapTicket(row: typeof tickets.$inferSelect): Ticket {
  return {
    id: row.id,
    seq: row.seq,
    code: row.code,
    title: row.title,
    description: row.description,
    projectId: row.projectId,
    baseBranch: row.baseBranch,
    branch: row.branch,
    useWorktree: row.useWorktree === 1,
    worktreeId: row.worktreeId ?? null,
    worktreeCleaned: row.worktreeCleaned === 1,
    status: ticketStatusSchema.parse(row.status),
    attentionKind: row.attentionKind ? ticketAttentionKindSchema.parse(row.attentionKind) : null,
    skipPlan: row.skipPlan === 1,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    archivedAt: row.archivedAt ?? null,
  };
}

function mapStage(row: typeof ticketStages.$inferSelect): TicketStage {
  return {
    id: row.id,
    ticketId: row.ticketId,
    seq: row.seq,
    kind: ticketStageKindSchema.parse(row.kind),
    label: row.label,
    status: ticketStageStatusSchema.parse(row.status),
    permissionTier: permissionTierSchema.parse(row.permissionTier),
    summary: row.summary ?? null,
    feedback: row.feedback ?? null,
    sessionId: row.sessionId ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapSessionRef(row: typeof ticketSessionRefs.$inferSelect): TicketSessionRef {
  return {
    ticketId: row.ticketId,
    stageId: row.stageId,
    sessionId: row.sessionId,
    projectId: row.projectId,
    worktreeId: row.worktreeId ?? null,
    role: ticketSessionRoleSchema.parse(row.role),
    createdAt: row.createdAt,
  };
}

export function ticketsRepository(db: BetterSQLite3Database) {
  const deletion = sessionDeletionRepository(db);

  function listStages(ticketId: string): TicketStage[] {
    return db
      .select()
      .from(ticketStages)
      .where(eq(ticketStages.ticketId, ticketId))
      .orderBy(asc(ticketStages.seq))
      .all()
      .map(mapStage);
  }

  function listSessionRefs(ticketId: string): TicketSessionRef[] {
    return db
      .select()
      .from(ticketSessionRefs)
      .where(eq(ticketSessionRefs.ticketId, ticketId))
      .orderBy(asc(ticketSessionRefs.createdAt))
      .all()
      .map(mapSessionRef);
  }

  return {
    nextSeq(): number {
      const row = db
        .select({ maxSeq: max(tickets.seq) })
        .from(tickets)
        .get();
      return (row?.maxSeq ?? 0) + 1;
    },

    get(id: string): Ticket | undefined {
      const row = db.select().from(tickets).where(eq(tickets.id, id)).get();
      return row ? mapTicket(row) : undefined;
    },

    getDetail(id: string): TicketDetail | undefined {
      const ticket = this.get(id);
      if (!ticket) return undefined;
      return {
        ...ticket,
        stages: listStages(id),
        sessionRefs: listSessionRefs(id),
      };
    },

    list(filter?: { projectId?: string }): TicketDetail[] {
      const rows = filter?.projectId
        ? db
            .select()
            .from(tickets)
            .where(eq(tickets.projectId, filter.projectId))
            .orderBy(asc(tickets.sortOrder), desc(tickets.updatedAt))
            .all()
        : db.select().from(tickets).orderBy(asc(tickets.sortOrder), desc(tickets.updatedAt)).all();
      return rows.map((row) => {
        const ticket = mapTicket(row);
        return {
          ...ticket,
          stages: listStages(ticket.id),
          sessionRefs: listSessionRefs(ticket.id),
        };
      });
    },

    saveTicket(ticket: Ticket): void {
      const row = {
        id: ticket.id,
        seq: ticket.seq,
        code: ticket.code,
        title: ticket.title,
        description: ticket.description,
        projectId: ticket.projectId,
        baseBranch: ticket.baseBranch,
        branch: ticket.branch,
        useWorktree: ticket.useWorktree ? 1 : 0,
        worktreeId: ticket.worktreeId,
        worktreeCleaned: ticket.worktreeCleaned ? 1 : 0,
        status: ticket.status,
        attentionKind: ticket.attentionKind,
        skipPlan: ticket.skipPlan ? 1 : 0,
        sortOrder: ticket.sortOrder,
        createdAt: ticket.createdAt,
        updatedAt: ticket.updatedAt,
        archivedAt: ticket.archivedAt,
      };
      db.insert(tickets).values(row).onConflictDoUpdate({ target: tickets.id, set: row }).run();
    },

    saveStage(stage: TicketStage): void {
      const row = {
        id: stage.id,
        ticketId: stage.ticketId,
        seq: stage.seq,
        kind: stage.kind,
        label: stage.label,
        status: stage.status,
        permissionTier: stage.permissionTier,
        summary: stage.summary,
        feedback: stage.feedback,
        sessionId: stage.sessionId,
        createdAt: stage.createdAt,
        updatedAt: stage.updatedAt,
      };
      db.insert(ticketStages)
        .values(row)
        .onConflictDoUpdate({ target: ticketStages.id, set: row })
        .run();
    },

    listStages,
    listSessionRefs,

    attachSession(ref: TicketSessionRef): void {
      if (deletion.contains(ref.sessionId))
        throw new AppError('SESSION_DELETING', '会话正在删除或已删除。', 409);
      db.insert(ticketSessionRefs)
        .values(ref)
        .onConflictDoUpdate({ target: ticketSessionRefs.sessionId, set: ref })
        .run();
    },

    detachSession(sessionId: string): boolean {
      const result = db
        .delete(ticketSessionRefs)
        .where(eq(ticketSessionRefs.sessionId, sessionId))
        .run();
      return result.changes > 0;
    },

    findSessionRef(sessionId: string): TicketSessionRef | undefined {
      const row = db
        .select()
        .from(ticketSessionRefs)
        .where(eq(ticketSessionRefs.sessionId, sessionId))
        .get();
      return row ? mapSessionRef(row) : undefined;
    },

    listAllSessionIds(): string[] {
      return db
        .select({ sessionId: ticketSessionRefs.sessionId })
        .from(ticketSessionRefs)
        .all()
        .map((row) => row.sessionId);
    },

    countNeedsAttention(): number {
      return db
        .select({ id: tickets.id })
        .from(tickets)
        .where(eq(tickets.status, 'needs_attention'))
        .all().length;
    },
  };
}

export type TicketsRepository = ReturnType<typeof ticketsRepository>;

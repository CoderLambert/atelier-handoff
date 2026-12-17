/**
 * @file 注册项目工单查询与 Backlog 拆单相关的内置 MCP 工具。
 * @implementation 仅在普通项目会话中暴露 list_tickets 与 create_ticket（禁止工单自身原子会话与定时运行挂载以防递归拆单），且强制 autoStart=false 使所有 AI 拆出的工单默认落入 Backlog 待人工审阅启动。
 * @updated 2026-12-17T21:50:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import type { Ticket } from '#shared/tickets/types.js';
import type { RunMcpToolHost, ToolRegistration } from './types.js';

function summarizeTicket(ticket: Ticket) {
  return {
    id: ticket.id,
    code: ticket.code,
    title: ticket.title,
    status: ticket.status,
    branch: ticket.branch,
    baseBranch: ticket.baseBranch,
    useWorktree: ticket.useWorktree,
    skipPlan: ticket.skipPlan,
    updatedAt: ticket.updatedAt,
  };
}

function shouldRegisterTicketTools(host: RunMcpToolHost): boolean {
  const { tickets, run, projectId } = host;
  if (!tickets || !projectId) return false;
  if (host.isPluginEnabled && !host.isPluginEnabled('atelier.tickets', projectId)) return false;
  if (run.scheduleMeta) return false;
  if (tickets.isTicketSession(run.sessionId)) return false;
  return true;
}

export function registerTicketTools(host: RunMcpToolHost, registration: ToolRegistration) {
  if (!shouldRegisterTicketTools(host)) return;
  const { tickets, projectId, verifyCurrent } = host;
  if (!tickets || !projectId) return;
  const { custom, mcpTools } = registration;
  const assertEnabled = () => {
    if (host.isPluginEnabled && !host.isPluginEnabled('atelier.tickets', projectId)) {
      throw new AppError('PLUGIN_DISABLED', '项目工单看板插件已停用。', 403);
    }
  };

  mcpTools.push(
    custom(
      'list_tickets',
      'List project tickets in the current project (code, title, status, branch, baseBranch, useWorktree, skipPlan) so you can inspect existing work and avoid creating duplicate tickets.',
      {
        includeCanceled: z
          .boolean()
          .optional()
          .describe('Include canceled tickets in the result (default false).'),
      },
      async (args) => {
        verifyCurrent();
        assertEnabled();
        const items = tickets.list({
          projectId,
          includeCanceled: args.includeCanceled ?? false,
        });
        return { items: items.map(summarizeTicket) };
      },
    ),
    custom(
      'create_ticket',
      'Create a new project ticket in the Backlog column of the current project. Tickets created by this tool always stay in Backlog and are never started automatically—the user reviews and starts them manually. Call once per ticket when breaking down a discussed requirement into concrete, independently executable tickets.',
      {
        title: z.string().trim().min(1).max(200).describe('Short, concrete ticket title.'),
        description: z
          .string()
          .max(10_000)
          .optional()
          .describe(
            'Detailed requirement, scope, acceptance criteria, and relevant file paths for the ticket.',
          ),
        baseBranch: z
          .string()
          .trim()
          .min(1)
          .max(120)
          .optional()
          .describe(
            'Optional Git base branch to branch from; omit to use the current project branch.',
          ),
        branch: z
          .string()
          .trim()
          .min(1)
          .max(120)
          .optional()
          .describe(
            'Optional target Git branch name; omit to auto-generate a ticket branch like ticket/t-001.',
          ),
        useWorktree: z
          .boolean()
          .optional()
          .describe('Isolate this ticket in an independent Git worktree (default true).'),
        skipPlan: z
          .boolean()
          .optional()
          .describe(
            'Skip the readonly Plan stage and go straight to Implement when the user starts the ticket (default false).',
          ),
      },
      async (args) => {
        verifyCurrent();
        assertEnabled();
        const created = await tickets.create({
          projectId,
          title: args.title,
          description: args.description ?? '',
          ...(args.baseBranch ? { baseBranch: args.baseBranch } : {}),
          ...(args.branch ? { branch: args.branch } : {}),
          useWorktree: args.useWorktree ?? true,
          skipPlan: args.skipPlan ?? false,
          autoStart: false,
        });
        return summarizeTicket(created);
      },
    ),
  );
}

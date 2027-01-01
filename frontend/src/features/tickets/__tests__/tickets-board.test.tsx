/**
 * @file 验证项目工单看板列组件与卡片组件的重构状态、空态、筛选重置与拖拽反馈。
 * @implementation 使用 react-dom/server 静态渲染断言列头快捷新建、语境化空态、筛选无匹配重置与卡片拖拽态类名。
 * @updated 2026-12-29T07:45:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TooltipProvider } from '@components/ui/tooltip';
import type { TicketDetail } from '@shared/tickets/types';
import { TicketCard } from '../ticket-card';
import { TicketColumn } from '../ticket-column';

function buildTicket(overrides: Partial<TicketDetail> = {}): TicketDetail {
  return {
    id: 'ticket-1',
    seq: 1,
    code: 'T-001',
    title: '重设计工单看板视觉层级与空态交互',
    description: '提升双主题对比度、卡片密度与拖拽反馈',
    projectId: 'proj-1',
    baseBranch: 'main',
    branch: 'feat/tickets-redesign',
    useWorktree: true,
    worktreeId: 'wt-1',
    worktreeCleaned: false,
    status: 'backlog',
    attentionKind: null,
    skipPlan: false,
    sortOrder: 0,
    createdAt: '2026-12-29T14:00:00.000Z',
    updatedAt: '2026-12-29T15:30:00.000Z',
    archivedAt: null,
    stages: [
      {
        id: 'st-1',
        ticketId: 'ticket-1',
        seq: 1,
        kind: 'plan',
        label: 'Plan',
        status: 'completed',
        permissionTier: 'auto_edits',
        summary: null,
        feedback: null,
        sessionId: null,
        createdAt: '2026-12-29T14:00:00.000Z',
        updatedAt: '2026-12-29T14:30:00.000Z',
      },
      {
        id: 'st-2',
        ticketId: 'ticket-1',
        seq: 2,
        kind: 'implement',
        label: 'Implement',
        status: 'running',
        permissionTier: 'auto_edits',
        summary: null,
        feedback: null,
        sessionId: null,
        createdAt: '2026-12-29T14:30:00.000Z',
        updatedAt: '2026-12-29T15:00:00.000Z',
      },
      {
        id: 'st-3',
        ticketId: 'ticket-1',
        seq: 3,
        kind: 'review',
        label: 'Review',
        status: 'pending',
        permissionTier: 'auto_edits',
        summary: null,
        feedback: null,
        sessionId: null,
        createdAt: '2026-12-29T15:00:00.000Z',
        updatedAt: '2026-12-29T15:00:00.000Z',
      },
    ],
    sessionRefs: [],
    ...overrides,
  };
}

const noop = () => {};
const projectNames = new Map([['proj-1', 'atelier-handoff']]);
const fixedNow = Date.parse('2026-12-29T15:40:00.000Z');

test('TicketColumn renders quick-add button in backlog header and contextual empty hint', () => {
  const html = renderToStaticMarkup(
    createElement(
      TooltipProvider,
      null,
      createElement(TicketColumn, {
        status: 'backlog',
        label: '待办',
        dotClass: 'is-backlog',
        items: [],
        projectNames,
        nowMs: fixedNow,
        selectedTicketId: null,
        busy: false,
        dragOver: false,
        emptyHint: '先登记需求与验收标准，随时启动执行',
        onNewTicket: noop,
        onSelect: noop,
        onQuickAction: noop,
        onDragStart: noop,
        onDragOver: noop,
        onDragLeave: noop,
        onDrop: noop,
      }),
    ),
  );

  assert.match(html, /tickets-column-add-btn/);
  assert.match(html, /tickets-column-empty-card/);
  assert.match(html, /先登记需求与验收标准，随时启动执行/);
  assert.match(html, /tickets-column-count[^>]*tabular-nums/);
});

test('TicketColumn renders filtered empty state with clear-filters button when hasActiveFilter is true', () => {
  const html = renderToStaticMarkup(
    createElement(TicketColumn, {
      status: 'in_progress',
      label: '执行中',
      dotClass: 'is-progress',
      items: [],
      projectNames,
      nowMs: fixedNow,
      selectedTicketId: null,
      busy: false,
      dragOver: false,
      hasActiveFilter: true,
      onClearFilters: noop,
      onSelect: noop,
      onQuickAction: noop,
      onDragStart: noop,
      onDragOver: noop,
      onDragLeave: noop,
      onDrop: noop,
    }),
  );

  assert.match(html, /tickets-column-empty-card/);
  assert.match(html, /is-filtered/);
  assert.match(html, /tickets-column-reset-btn/);
});

test('TicketColumn renders collapsed vertical rail when done column is collapsed', () => {
  const html = renderToStaticMarkup(
    createElement(
      TooltipProvider,
      null,
      createElement(TicketColumn, {
        status: 'done',
        label: '已完成',
        dotClass: 'is-done',
        items: [],
        projectNames,
        nowMs: fixedNow,
        selectedTicketId: null,
        busy: false,
        dragOver: true,
        collapsible: true,
        collapsed: true,
        onToggleCollapse: noop,
        onSelect: noop,
        onQuickAction: noop,
        onDragStart: noop,
        onDragOver: noop,
        onDragLeave: noop,
        onDrop: noop,
      }),
    ),
  );

  assert.match(html, /is-collapsed-rail/);
  assert.match(html, /is-drag-over/);
  assert.match(html, /已完成 · 0/);
});

test('TicketCard marks dragging state, tabular timestamp, and compact stage segments', () => {
  const html = renderToStaticMarkup(
    createElement(
      TooltipProvider,
      null,
      createElement(TicketCard, {
        ticket: buildTicket({ status: 'in_progress' }),
        projectName: 'atelier-handoff',
        nowMs: fixedNow,
        selected: true,
        dragging: true,
        busy: false,
        onSelect: noop,
        onQuickAction: noop,
        onDragStart: noop,
      }),
    ),
  );

  assert.match(html, /is-dragging/);
  assert.match(html, /is-selected/);
  assert.match(html, /ticket-card-time[^>]*tabular-nums/);
  assert.match(html, /is-completed/);
  assert.match(html, /is-running/);
  assert.match(html, /T-001/);
});

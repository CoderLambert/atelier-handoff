/**
 * @file 维护 SDK Tasks DAG 依赖图状态并投影为 Run.plan。
 * @implementation 支持从既有 Run.plan 恢复节点，增量处理 TaskCreate/TaskUpdate（含 blockedBy/blocks/owner/deleted），并保持上限 30 项与扁平清单兼容。
 * @updated 2026-12-14T00:26:00+08:00
 */
import { z } from 'zod';
import type { Step } from '#shared/types.js';

const MAX_PLAN_STEPS = 30;

const taskCreateInputSchema = z.object({
  subject: z.string().trim().min(1).max(1000),
  description: z.string().optional(),
});

const taskUpdateInputSchema = z.object({
  taskId: z.string().trim().min(1).max(120),
  subject: z.string().trim().min(1).max(1000).optional(),
  status: z.enum(['pending', 'in_progress', 'completed', 'deleted']).optional(),
  owner: z.string().max(120).optional(),
  addBlockedBy: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
  addBlocks: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
});

const taskGetInputSchema = z.object({
  taskId: z.string().trim().min(1).max(120),
});

const taskCreateOutputSchema = z.object({
  task: z
    .object({
      id: z.string().trim().min(1),
      subject: z.string().trim().min(1).optional(),
    })
    .optional(),
});

const taskUpdateOutputSchema = z.object({
  success: z.boolean().optional(),
});

interface TaskNode {
  id: string;
  content: string;
  status: Step['status'];
  blockedBy: Set<string>;
  owner?: string;
}

export const sdkTaskGraphTools = ['TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet'] as const;
export type SdkTaskGraphToolName = (typeof sdkTaskGraphTools)[number];

export function isSdkTaskGraphTool(name: string): name is SdkTaskGraphToolName {
  return (sdkTaskGraphTools as readonly string[]).includes(name);
}

export class RunTaskGraph {
  private readonly nodes = new Map<string, TaskNode>();
  private nextSyntheticId = 1;

  constructor(initialPlan: readonly Step[] = []) {
    this.replaceFromFlatPlan(initialPlan);
  }

  replaceFromFlatPlan(steps: readonly Step[]) {
    this.nodes.clear();
    let maxNumericId = 0;
    for (const [index, step] of steps.slice(0, MAX_PLAN_STEPS).entries()) {
      const id = step.id?.trim() || String(index + 1);
      const numeric = Number.parseInt(id, 10);
      if (Number.isFinite(numeric) && numeric > maxNumericId) maxNumericId = numeric;
      this.nodes.set(id, {
        id,
        content: step.content,
        status: step.status,
        blockedBy: new Set((step.blockedBy ?? []).filter((dep) => dep && dep !== id)),
        ...(step.owner?.trim() ? { owner: step.owner.trim() } : {}),
      });
    }
    this.nextSyntheticId = Math.max(this.nextSyntheticId, maxNumericId + 1);
  }

  validateInput(toolName: SdkTaskGraphToolName, args: unknown) {
    if (toolName === 'TaskCreate') {
      taskCreateInputSchema.parse(args);
      return;
    }
    if (toolName === 'TaskUpdate') {
      taskUpdateInputSchema.parse(args);
      return;
    }
    if (toolName === 'TaskGet') {
      taskGetInputSchema.parse(args);
      return;
    }
    z.record(z.string(), z.unknown()).parse(args);
  }

  applyToolResult(
    toolName: 'TaskCreate' | 'TaskUpdate',
    rawInput: unknown,
    rawResponse: unknown,
  ): Step[] | undefined {
    if (toolName === 'TaskCreate') {
      const parsedInput = taskCreateInputSchema.safeParse(rawInput);
      if (!parsedInput.success) return undefined;
      const parsedOutput = taskCreateOutputSchema.safeParse(rawResponse);
      const id =
        parsedOutput.success && parsedOutput.data.task?.id
          ? parsedOutput.data.task.id
          : this.allocateId();
      const numeric = Number.parseInt(id, 10);
      if (Number.isFinite(numeric) && numeric >= this.nextSyntheticId) {
        this.nextSyntheticId = numeric + 1;
      }
      const subject =
        (parsedOutput.success && parsedOutput.data.task?.subject) || parsedInput.data.subject;
      const existing = this.nodes.get(id);
      this.nodes.set(id, {
        id,
        content: subject.trim().slice(0, 1000),
        status: existing?.status ?? 'pending',
        blockedBy: existing?.blockedBy ?? new Set<string>(),
        ...(existing?.owner ? { owner: existing.owner } : {}),
      });
      return this.toPlanSteps();
    }

    const parsedInput = taskUpdateInputSchema.safeParse(rawInput);
    if (!parsedInput.success) return undefined;
    const parsedOutput = taskUpdateOutputSchema.safeParse(rawResponse);
    if (parsedOutput.success && parsedOutput.data.success === false) return undefined;

    const { taskId, subject, status, owner, addBlockedBy, addBlocks } = parsedInput.data;
    if (status === 'deleted') {
      if (!this.nodes.has(taskId)) return undefined;
      this.nodes.delete(taskId);
      for (const node of this.nodes.values()) node.blockedBy.delete(taskId);
      return this.toPlanSteps();
    }

    let node = this.nodes.get(taskId);
    if (!node) {
      if (!subject) return undefined;
      node = {
        id: taskId,
        content: subject,
        status: status ?? 'pending',
        blockedBy: new Set<string>(),
      };
      this.nodes.set(taskId, node);
    } else {
      if (subject) node.content = subject;
      if (status) node.status = status;
    }

    if (owner !== undefined) {
      const trimmedOwner = owner.trim();
      if (trimmedOwner) node.owner = trimmedOwner;
      else delete node.owner;
    }
    if (addBlockedBy?.length) {
      for (const dep of addBlockedBy) {
        if (dep !== taskId) node.blockedBy.add(dep);
      }
    }
    if (addBlocks?.length) {
      for (const targetId of addBlocks) {
        if (targetId === taskId) continue;
        const target = this.nodes.get(targetId);
        if (target) target.blockedBy.add(taskId);
      }
    }
    return this.toPlanSteps();
  }

  toPlanSteps(): Step[] {
    return [...this.nodes.values()].slice(0, MAX_PLAN_STEPS).map((node) => ({
      id: node.id,
      content: node.content,
      status: node.status,
      ...(node.blockedBy.size ? { blockedBy: [...node.blockedBy] } : {}),
      ...(node.owner ? { owner: node.owner } : {}),
    }));
  }

  private allocateId(): string {
    while (this.nodes.has(String(this.nextSyntheticId))) this.nextSyntheticId += 1;
    return String(this.nextSyntheticId++);
  }
}

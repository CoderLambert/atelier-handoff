/**
 * @file 封装原生浏览器 CDP 驱动的基础类型、Zod 响应校验 Schema、元素定位与受控键鼠守卫。
 * @implementation 提供 withExpectedKey/withExpectedMouse 守卫（支持原生编辑命令透传）、失效节点错误转换、getContentQuads 优先的元素中心定位与遮挡检测。
 * @updated 2026-12-28T09:45:00Z
 */
import type { Input, MouseInputEvent } from 'electron';
import { z } from 'zod';
import type { BrowserRefTarget, CdpCommandSender } from '../cdp-snapshot.mjs';

export interface CdpExpectedInputHooks {
  expectedKey?: (input: Input) => boolean;
  expectedMouse?: (input: MouseInputEvent) => boolean;
}

export interface CdpTabSession {
  readonly refs: Map<string, BrowserRefTarget>;
  readonly hooks: CdpExpectedInputHooks;
  readonly send: CdpCommandSender;
  readonly zoomFactor?: () => number;
  readonly platform?: NodeJS.Platform;
}

const coordinate = z.number().finite();
const quadTuple = z.tuple([
  coordinate,
  coordinate,
  coordinate,
  coordinate,
  coordinate,
  coordinate,
  coordinate,
  coordinate,
]);
const contentQuadsSchema = z.object({
  quads: z.array(quadTuple),
});
const boxModelSchema = z.object({
  model: z.object({
    content: quadTuple,
  }),
});
export const layoutMetricsSchema = z.object({
  cssVisualViewport: z
    .object({
      clientWidth: coordinate,
      clientHeight: coordinate,
    })
    .optional(),
  visualViewport: z
    .object({
      clientWidth: coordinate,
      clientHeight: coordinate,
    })
    .optional(),
});
export const resolveNodeSchema = z.object({
  object: z.object({
    objectId: z.string().min(1),
  }),
});
export const callFunctionResultSchema = z.object({
  result: z.object({
    value: z.unknown().optional(),
  }),
  exceptionDetails: z.object({ text: z.string().optional() }).optional(),
});
export const screenshotSchema = z.object({
  data: z.string().min(1),
});

function isStaleNodeError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /Could not find node|No node with given id|Node does not have a layout object|Node is detached/i.test(
    error.message,
  );
}

export async function runNodeCommand<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isStaleNodeError(error)) {
      throw new Error('该页面引用已失效或不可见，请重新读取页面。');
    }
    throw error;
  }
}

export async function withExpectedKey<T>(
  hooks: CdpExpectedInputHooks,
  predicate: (input: Input) => boolean,
  work: () => Promise<T>,
): Promise<T> {
  hooks.expectedKey = predicate;
  try {
    return await work();
  } finally {
    hooks.expectedKey = undefined;
  }
}

export async function withExpectedMouse<T>(
  hooks: CdpExpectedInputHooks,
  predicate: (input: MouseInputEvent) => boolean,
  work: () => Promise<T>,
): Promise<T> {
  hooks.expectedMouse = predicate;
  try {
    return await work();
  } finally {
    hooks.expectedMouse = undefined;
  }
}

export function matchesCoord(actual: number, expected: number, zoom: number): boolean {
  const tol = Math.max(2, Math.ceil(zoom * 2));
  return Math.abs(actual - expected) <= tol || Math.abs(actual - expected * zoom) <= tol;
}

function quadCenter(
  quad: readonly [number, number, number, number, number, number, number, number],
): {
  x: number;
  y: number;
  area: number;
} {
  const [x1, y1, x2, y2, x3, y3, x4, y4] = quad;
  const xs = [x1, x2, x3, x4];
  const ys = [y1, y2, y3, y4];
  const width = Math.max(...xs) - Math.min(...xs);
  const height = Math.max(...ys) - Math.min(...ys);
  return {
    x: (x1 + x2 + x3 + x4) / 4,
    y: (y1 + y2 + y3 + y4) / 4,
    area: width * height,
  };
}

async function tryResolveNodeObjectId(
  session: Pick<CdpTabSession, 'send'>,
  backendNodeId: number,
): Promise<string | undefined> {
  try {
    const parsed = resolveNodeSchema.safeParse(
      await session.send('DOM.resolveNode', { backendNodeId }),
    );
    return parsed.success ? parsed.data.object.objectId : undefined;
  } catch (error) {
    if (isStaleNodeError(error)) throw error;
    return undefined;
  }
}

export async function resolveElementCenter(
  session: Pick<CdpTabSession, 'send'>,
  backendNodeId: number,
  options?: { centerScroll?: boolean },
): Promise<{ x: number; y: number; objectId?: string }> {
  return runNodeCommand(async () => {
    let objectId: string | undefined;
    if (options?.centerScroll) {
      objectId = await tryResolveNodeObjectId(session, backendNodeId);
      if (objectId) {
        try {
          await session.send('Runtime.callFunctionOn', {
            objectId,
            returnByValue: true,
            functionDeclaration: `function() {
              if (typeof this.scrollIntoView === 'function') {
                this.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
              }
            }`,
          });
        } catch {
          await session.send('DOM.scrollIntoViewIfNeeded', { backendNodeId });
        }
      } else {
        await session.send('DOM.scrollIntoViewIfNeeded', { backendNodeId });
      }
    } else {
      await session.send('DOM.scrollIntoViewIfNeeded', { backendNodeId });
    }

    try {
      const parsed = contentQuadsSchema.safeParse(
        await session.send('DOM.getContentQuads', { backendNodeId }),
      );
      if (parsed.success) {
        for (const quad of parsed.data.quads) {
          const center = quadCenter(quad);
          if (center.area > 0) return { x: center.x, y: center.y, objectId };
        }
      }
    } catch (error) {
      if (isStaleNodeError(error)) throw error;
    }

    const { model } = boxModelSchema.parse(
      await session.send('DOM.getBoxModel', { backendNodeId }),
    );
    const center = quadCenter(model.content);
    return { x: center.x, y: center.y, objectId };
  });
}

export async function assertElementNotOccluded(
  session: Pick<CdpTabSession, 'send'>,
  objectId: string | undefined,
  x: number,
  y: number,
): Promise<void> {
  if (!objectId) return;
  try {
    const response = callFunctionResultSchema.safeParse(
      await session.send('Runtime.callFunctionOn', {
        objectId,
        returnByValue: true,
        arguments: [{ value: Math.round(x) }, { value: Math.round(y) }],
        functionDeclaration: `function(cx, cy) {
          const hit = document.elementFromPoint(cx, cy);
          if (!hit) return { ok: true };
          if (hit === this || this.contains(hit) || hit.contains(this)) return { ok: true };
          const label = (hit.getAttribute('aria-label') || hit.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
          return { ok: false, blocker: hit.tagName.toLowerCase() + (label ? ' "' + label + '"' : '') };
        }`,
      }),
    );
    if (!response.success || response.data.exceptionDetails) return;
    const outcome = z
      .union([
        z.object({ ok: z.literal(true) }),
        z.object({ ok: z.literal(false), blocker: z.string() }),
      ])
      .safeParse(response.data.result.value);
    if (outcome.success && !outcome.data.ok) {
      throw new Error(
        `目标元素被页面上的其他元素遮挡（${outcome.data.blocker}），请先关闭弹窗/遮罩或滚动页面后再试。`,
      );
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('目标元素被页面上的其他元素遮挡')) {
      throw error;
    }
  }
}

export async function dispatchExpectedKey(
  session: Pick<CdpTabSession, 'hooks' | 'send'>,
  type: 'rawKeyDown' | 'keyDown' | 'keyUp',
  key: string,
  code: string,
  windowsVirtualKeyCode: number,
  modifiers = 0,
  text?: string,
  commands?: readonly string[],
): Promise<void> {
  await withExpectedKey(
    session.hooks,
    (event) =>
      event.type === (type === 'keyUp' ? 'keyUp' : 'keyDown') &&
      (event.key === key || (key.length === 1 && event.key.toLowerCase() === key.toLowerCase())) &&
      (!code || event.code === code) &&
      event.alt === Boolean(modifiers & 1) &&
      event.control === Boolean(modifiers & 2) &&
      event.meta === Boolean(modifiers & 4) &&
      event.shift === Boolean(modifiers & 8),
    () =>
      session.send('Input.dispatchKeyEvent', {
        type,
        key,
        code,
        windowsVirtualKeyCode,
        modifiers,
        text,
        ...(commands && commands.length > 0 ? { commands } : {}),
      }),
  );
}

export async function dispatchExpectedMouseMove(
  session: Pick<CdpTabSession, 'hooks' | 'send' | 'zoomFactor'>,
  x: number,
  y: number,
): Promise<void> {
  const zoom = session.zoomFactor?.() ?? 1;
  await withExpectedMouse(
    session.hooks,
    (event) =>
      event.type === 'mouseMove' &&
      matchesCoord(event.x, x, zoom) &&
      matchesCoord(event.y, y, zoom),
    () =>
      session.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x,
        y,
        button: 'none',
        buttons: 0,
      }),
  );
}

/**
 * @file 实现原生浏览器 CDP 键鼠输入、表单填充、悬停、点击、滚动与下拉选择动作。
 * @implementation 复用 core.mts 的定位、遮挡检测与受控事件派发守卫，通过 selectAll 编辑命令与 Backspace 可靠清空跨标签富文本草稿后注入文本。
 * @updated 2026-12-28T09:45:00Z
 */
import { z } from 'zod';
import {
  modifiersBitmask,
  resolveKeyDescriptor,
  selectAllModifiers,
  type KeyModifier,
} from '../cdp-keys.mjs';
import {
  assertElementNotOccluded,
  callFunctionResultSchema,
  dispatchExpectedKey,
  dispatchExpectedMouseMove,
  layoutMetricsSchema,
  matchesCoord,
  resolveElementCenter,
  resolveNodeSchema,
  runNodeCommand,
  withExpectedMouse,
  type CdpTabSession,
} from './core.mjs';

export async function executeCdpPressKey(
  session: Pick<CdpTabSession, 'hooks' | 'send'>,
  rawKey: string,
  modifiers?: readonly KeyModifier[],
): Promise<void> {
  const desc = resolveKeyDescriptor(rawKey);
  const mask = modifiersBitmask(modifiers);
  const hasCommandModifier = Boolean(mask & (1 | 2 | 4));
  const downType = hasCommandModifier || !desc.text ? 'rawKeyDown' : 'keyDown';
  await dispatchExpectedKey(
    session,
    downType,
    desc.key,
    desc.code,
    desc.windowsVirtualKeyCode,
    mask,
    hasCommandModifier ? undefined : desc.text,
  );
  await dispatchExpectedKey(
    session,
    'keyUp',
    desc.key,
    desc.code,
    desc.windowsVirtualKeyCode,
    mask,
  );
}

export async function executeCdpType(
  session: CdpTabSession,
  targetRef: string | undefined,
  text: string,
  optionsOrSubmit?: boolean | { clear?: boolean; submit?: boolean },
): Promise<void> {
  const target = session.refs.get(targetRef ?? '');
  if (!target) throw new Error('该页面引用已失效，请重新读取页面。');
  if (!target.editable) throw new Error('该元素不可编辑，请选择输入框。');

  const clear = typeof optionsOrSubmit === 'object' ? (optionsOrSubmit.clear ?? true) : true;
  const submit =
    typeof optionsOrSubmit === 'boolean' ? optionsOrSubmit : Boolean(optionsOrSubmit?.submit);

  await runNodeCommand(() => session.send('DOM.focus', { backendNodeId: target.id }));
  if (clear) {
    const selectMask = modifiersBitmask(selectAllModifiers(session.platform));
    await dispatchExpectedKey(session, 'rawKeyDown', 'a', 'KeyA', 65, selectMask, undefined, [
      'selectAll',
    ]);
    await dispatchExpectedKey(session, 'keyUp', 'a', 'KeyA', 65, selectMask);
    await executeCdpPressKey(session, 'Backspace');
  }
  if (text.length > 0) {
    await session.send('Input.insertText', { text });
  }
  if (submit) {
    await executeCdpPressKey(session, 'Enter');
  }
}

export async function executeCdpSelectOption(
  session: Pick<CdpTabSession, 'refs' | 'send'>,
  targetRef: string | undefined,
  options: { value?: string; label?: string },
): Promise<{ selectedValue: string; selectedLabel: string }> {
  const target = session.refs.get(targetRef ?? '');
  if (!target) throw new Error('该页面引用已失效，请重新读取页面。');

  const resolved = await runNodeCommand(async () =>
    resolveNodeSchema.parse(await session.send('DOM.resolveNode', { backendNodeId: target.id })),
  );

  const response = callFunctionResultSchema.parse(
    await session.send('Runtime.callFunctionOn', {
      objectId: resolved.object.objectId,
      returnByValue: true,
      arguments: [{ value: options.value ?? null }, { value: options.label ?? null }],
      functionDeclaration: `function(targetValue, targetLabel) {
        if (!(this instanceof HTMLSelectElement)) {
          return { error: '目标元素不是原生下拉选择框（<select>）。' };
        }
        const opts = Array.from(this.options);
        let match = null;
        if (targetValue !== null) {
          match = opts.find((o) => o.value === targetValue) ?? null;
        }
        if (!match && targetLabel !== null) {
          const trimmed = String(targetLabel).trim();
          match = opts.find((o) => o.text.trim() === trimmed || o.label.trim() === trimmed)
            ?? opts.find((o) => o.text.trim().toLowerCase() === trimmed.toLowerCase())
            ?? null;
        }
        if (!match) {
          return { error: '未找到匹配的下拉选项。' };
        }
        if (match.disabled) {
          return { error: '目标下拉选项处于禁用状态。' };
        }
        this.value = match.value;
        this.dispatchEvent(new Event('input', { bubbles: true }));
        this.dispatchEvent(new Event('change', { bubbles: true }));
        return { selectedValue: match.value, selectedLabel: match.text.trim() };
      }`,
    }),
  );

  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.text || '选择下拉选项失败。');
  }
  const outcome = z
    .union([
      z.object({ error: z.string() }),
      z.object({ selectedValue: z.string(), selectedLabel: z.string() }),
    ])
    .parse(response.result.value);
  if ('error' in outcome) throw new Error(outcome.error);
  return outcome;
}

export async function executeCdpFillForm(
  session: CdpTabSession,
  fields: readonly {
    readonly target?: string;
    readonly ref?: string;
    readonly value: string;
    readonly clear?: boolean;
  }[],
): Promise<{ filledCount: number }> {
  let filledCount = 0;
  for (const field of fields) {
    const ref = field.target ?? field.ref;
    const target = session.refs.get(ref ?? '');
    if (!target)
      throw new Error(`第 ${filledCount + 1} 项表单引用（${ref ?? ''}）已失效，请重新读取页面。`);
    if (target.role === 'combobox' || target.role === 'listbox') {
      try {
        await executeCdpSelectOption(session, ref, { value: field.value, label: field.value });
        filledCount += 1;
        continue;
      } catch (error) {
        if (!(error instanceof Error) || !error.message.includes('目标元素不是原生下拉选择框')) {
          throw error;
        }
      }
    }
    await executeCdpType(session, ref, field.value, { clear: field.clear });
    filledCount += 1;
  }
  return { filledCount };
}

export async function executeCdpHover(
  session: CdpTabSession,
  targetRef: string | undefined,
): Promise<void> {
  const target = session.refs.get(targetRef ?? '');
  if (!target) throw new Error('该页面引用已失效，请重新读取页面。');

  const { x, y, objectId } = await resolveElementCenter(session, target.id, { centerScroll: true });
  await assertElementNotOccluded(session, objectId, x, y);
  await dispatchExpectedMouseMove(session, x, y);
}

export async function executeCdpClick(
  session: CdpTabSession,
  targetRef: string | undefined,
  optionsOrDouble?: boolean | { doubleClick?: boolean; button?: 'left' | 'right' | 'middle' },
): Promise<void> {
  const target = session.refs.get(targetRef ?? '');
  if (!target) throw new Error('该页面引用已失效，请重新读取页面。');

  const doubleClick =
    typeof optionsOrDouble === 'boolean' ? optionsOrDouble : Boolean(optionsOrDouble?.doubleClick);
  const button = typeof optionsOrDouble === 'object' ? (optionsOrDouble.button ?? 'left') : 'left';
  const pressedButtons = button === 'left' ? 1 : button === 'right' ? 2 : 4;

  const { x, y, objectId } = await resolveElementCenter(session, target.id, { centerScroll: true });
  await assertElementNotOccluded(session, objectId, x, y);
  await dispatchExpectedMouseMove(session, x, y);

  const zoom = session.zoomFactor?.() ?? 1;
  const clicks = doubleClick ? 2 : 1;

  for (let clickCount = 1; clickCount <= clicks; clickCount++) {
    for (const type of ['mousePressed', 'mouseReleased'] as const) {
      await withExpectedMouse(
        session.hooks,
        (event) =>
          event.type === (type === 'mousePressed' ? 'mouseDown' : 'mouseUp') &&
          event.button === button &&
          matchesCoord(event.x, x, zoom) &&
          matchesCoord(event.y, y, zoom),
        () =>
          session.send('Input.dispatchMouseEvent', {
            type,
            x,
            y,
            button,
            clickCount,
            buttons: type === 'mousePressed' ? pressedButtons : 0,
          }),
      );
    }
  }
}

export async function executeCdpScroll(
  session: CdpTabSession,
  options: {
    direction?: 'up' | 'down' | 'left' | 'right';
    amount?: number;
    targetRef?: string;
  },
): Promise<void> {
  const direction = options.direction ?? 'down';
  const amount = options.amount ?? 600;
  let x = 400;
  let y = 300;

  if (options.targetRef) {
    const target = session.refs.get(options.targetRef);
    if (!target) throw new Error('该页面引用已失效，请重新读取页面。');
    const center = await resolveElementCenter(session, target.id);
    x = center.x;
    y = center.y;
  } else {
    try {
      const metrics = layoutMetricsSchema.safeParse(await session.send('Page.getLayoutMetrics'));
      const viewport = metrics.success
        ? (metrics.data.cssVisualViewport ?? metrics.data.visualViewport)
        : undefined;
      if (viewport && viewport.clientWidth > 0 && viewport.clientHeight > 0) {
        x = Math.round(viewport.clientWidth / 2);
        y = Math.round(viewport.clientHeight / 2);
      }
    } catch {
      // Fall back to default viewport coordinates.
    }
  }

  const deltaX = direction === 'right' ? amount : direction === 'left' ? -amount : 0;
  const deltaY = direction === 'down' ? amount : direction === 'up' ? -amount : 0;
  const zoom = session.zoomFactor?.() ?? 1;

  await withExpectedMouse(
    session.hooks,
    (event) =>
      event.type === 'mouseWheel' &&
      matchesCoord(event.x, x, zoom) &&
      matchesCoord(event.y, y, zoom),
    () =>
      session.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x,
        y,
        deltaX,
        deltaY,
      }),
  );
}

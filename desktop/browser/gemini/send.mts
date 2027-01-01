/**
 * @file 在已核验的 Gemini 发送按钮上派发一次原生活动。
 * @implementation 在源隔离世界原子重验按钮、页面与草稿，随后调用固定的发送按钮激活。
 * @updated 2027-01-01T20:00:00+08:00
 */
import { geminiWebOrigin, type GeminiObservation } from '#shared/desktop/gemini-observation.js';
import type { BrowserRefTarget, CdpCommandSender } from '#desktop/browser/cdp-driver/ax-find.mjs';
import { callFunctionResultSchema, resolveNodeSchema } from '#desktop/browser/cdp-driver/core.mjs';
import { geminiObjectGroup, releaseGeminiObjects, resolveGeminiWorld } from './observation.mjs';
import { observeGeminiPage } from './page-observation.mjs';

type ExpectedGeminiControl = NonNullable<BrowserRefTarget['gemini']>['observation'];

// Serialized into the isolated script world together with observeGeminiPage.
function activateSendButton(
  this: HTMLButtonElement,
  expected: ExpectedGeminiControl,
  observe: typeof observeGeminiPage,
  origin: string,
): boolean {
  if (!(this instanceof HTMLButtonElement) || this.disabled || !this.isConnected) return false;
  const current = observe(origin);
  if (!current || current.sendRef !== this) return false;
  const observation: GeminiObservation = JSON.parse(current.observation);
  if (
    observation.url !== expected.url ||
    observation.mode !== expected.mode ||
    observation.inputText !== expected.inputText ||
    observation.userCount !== expected.userCount ||
    observation.replyCount !== expected.replyCount
  )
    return false;
  const { x, y, width, height } = this.getBoundingClientRect();
  const hit = document.elementFromPoint(x + width / 2, y + height / 2);
  if (!this.contains(hit)) return false;
  HTMLElement.prototype.click.call(this);
  return true;
}

export async function clickGeminiSendButton(
  send: CdpCommandSender,
  getUrl: () => string,
  target: BrowserRefTarget,
  markInputDispatched: () => void,
): Promise<void> {
  const control = target.gemini;
  if (control?.control !== 'sendRef') throw new Error('Gemini 发送引用无效。');
  const executionContextId = await resolveGeminiWorld({ send, getUrl });
  try {
    await send('DOM.scrollIntoViewIfNeeded', { backendNodeId: target.id });
    const { object } = resolveNodeSchema.parse(
      await send('DOM.resolveNode', {
        backendNodeId: target.id,
        executionContextId,
        objectGroup: geminiObjectGroup,
      }),
    );
    const expected = control.observation;
    if (getUrl() !== expected.url) throw new Error('Gemini 页面引用已变化，请重新读取页面。');
    markInputDispatched();
    const response = callFunctionResultSchema.parse(
      await send('Runtime.callFunctionOn', {
        objectId: object.objectId,
        functionDeclaration: `function(expected) {
          return (${activateSendButton.toString()}).call(
            this, expected, (${observeGeminiPage.toString()}), ${JSON.stringify(geminiWebOrigin)}
          );
        }`,
        arguments: [{ value: expected }],
        returnByValue: true,
      }),
    );
    if (response.exceptionDetails || response.result.value !== true)
      throw new Error('Gemini 发送控件或会话状态已变化，请重新读取页面。');
  } finally {
    await releaseGeminiObjects(send);
  }
}

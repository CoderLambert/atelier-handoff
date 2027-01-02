/**
 * @file 在 Gemini 的临时控件引用上施加发送与输入前置检查。
 * @implementation 复核标签内输入引用、焦点和预期草稿，按核对结果聚焦提及草稿。
 * @updated 2027-01-02T14:30:00+08:00
 */
import type { DesktopBrowserCall } from '#shared/desktop/browser.js';
import type { CdpTabSession } from '#desktop/browser/cdp-driver/core.mjs';
import { readGeminiPage } from './observation.mjs';

export function guardGeminiControl(
  request: DesktopBrowserCall,
  session: CdpTabSession,
  getUrl: () => string,
): CdpTabSession {
  const args = request.args;
  if (
    request.name === 'browser_fill_form' &&
    request.args.fields.some((field) => session.refs.get(field.target ?? field.ref ?? '')?.gemini)
  )
    throw new Error('Gemini 输入引用仅支持单次输入。');

  const ref =
    ('target' in args ? args.target : undefined) ?? ('ref' in args ? args.ref : undefined) ?? '';
  const target = session.refs.get(ref);
  const gemini = target?.gemini;
  const replaceDraft =
    request.name === 'browser_type' ? request.args.geminiReplaceDraft : undefined;
  if (replaceDraft !== undefined && gemini?.control !== 'inputRef')
    throw new Error('只能替换已核对的 Gemini 任务草稿。');
  if (!gemini) return session;

  const { control, observation: expected } = gemini;
  if (control === 'inputRef') {
    if ((replaceDraft ?? '') !== expected.inputText)
      throw new Error('Gemini 草稿已变化，请重新读取页面。');
    if (request.name !== 'browser_type' || request.args.clear !== false || request.args.submit)
      throw new Error('Gemini 输入引用仅支持不清空及不提交的输入。');
  } else if (
    request.name !== 'browser_click' ||
    request.args.doubleClick ||
    (request.args.button && request.args.button !== 'left')
  ) {
    throw new Error('Gemini 操作引用仅支持单次左键点击。');
  }

  function assertSamePage(): void {
    if (getUrl() !== expected.url || session.refs.get(ref) !== target)
      throw new Error('Gemini 页面引用已变化，请重新读取页面。');
  }

  return {
    ...session,
    send: async (method, params) => {
      if (method === 'Runtime.releaseObjectGroup') return session.send(method, params);
      assertSamePage();
      const mousePress =
        method === 'Input.dispatchMouseEvent' &&
        params &&
        'type' in params &&
        params.type === 'mousePressed';
      const point =
        mousePress &&
        'x' in params &&
        'y' in params &&
        typeof params.x === 'number' &&
        typeof params.y === 'number'
          ? { x: params.x, y: params.y }
          : undefined;
      if (mousePress || method === 'DOM.focus' || method === 'Input.insertText') {
        const { observation: current, controls } = await readGeminiPage(
          {
            send: session.send,
            getUrl,
            interaction: {
              point,
              focused: method === 'Input.insertText',
              selectDraft: method === 'Input.insertText' ? replaceDraft : undefined,
            },
          },
          [control],
        );
        assertSamePage();
        if (
          controls.get(control) !== target.id ||
          current.url !== expected.url ||
          current.mode !== expected.mode ||
          current.inputText !== expected.inputText ||
          current.userCount !== expected.userCount ||
          current.replyCount !== expected.replyCount
        )
          throw new Error('Gemini 控件或会话状态已变化，请重新读取页面。');
      }
      return session.send(method, params);
    },
  };
}

export async function focusMentionDraft(
  args: Extract<DesktopBrowserCall, { name: 'browser_press_key' }>['args'],
  send: CdpTabSession['send'],
  getUrl: () => string,
  assertOwned: () => void,
) {
  if (args.key !== 'Escape' || args.modifiers?.length || !args.geminiMentionDraft)
    throw new Error('Gemini 提及菜单仅支持 Escape。');
  assertOwned();
  await readGeminiPage(
    { send, getUrl, interaction: { focusMentionDraft: args.geminiMentionDraft } },
    [],
  );
  assertOwned();
}

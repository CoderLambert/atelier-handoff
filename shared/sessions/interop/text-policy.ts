/**
 * @file 在绑定原生会话前校验只读文本输入。
 * @implementation 前后端共同拒绝 CLI 可能解释为命令或文件引用的内容，派发时沿用相同限制。
 * @updated 2027-01-01T20:45:00+08:00
 */
const encoder = new TextEncoder();
const limit = 512 * 1024;
export function textIssue(engine: 'opencode' | 'pi', text: string) {
  if (/^\s*[!/]/u.test(text)) return 'textCommand';
  if (engine === 'opencode' && /(?:^|\s)@\S/u.test(text)) return 'textReference';
  if (text.length > limit || (text.length * 3 > limit && encoder.encode(text).length > limit))
    return 'textTooLong';
  return undefined;
}
export function acceptsText(engine: 'opencode' | 'pi', text: string) {
  return !textIssue(engine, text);
}

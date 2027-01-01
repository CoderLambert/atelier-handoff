/**
 * @file 在绑定原生会话前校验只读文本输入。
 * @implementation 拒绝 CLI 可能解释为命令或文件引用的内容，派发时沿用相同限制。
 * @updated 2027-01-01T16:36:00+08:00
 */
export function acceptsText(engine: 'opencode' | 'pi', text: string) {
  return (
    Buffer.byteLength(text) <= 512 * 1024 &&
    !/^\s*[!/]/u.test(text) &&
    (engine !== 'opencode' || !/(?:^|\s)@\S/u.test(text))
  );
}

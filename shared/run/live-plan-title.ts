/**
 * @file 从 Markdown 计划提取一级标题。
 * @implementation 使用保留围栏状态的逐行识别，忽略代码块内的示例标题。
 * @updated 2027-01-01T12:00:00+08:00
 */
/** Recognize an ATX H1, not an example contained in a fenced code block. */
export function livePlanTitle(text: string): string | undefined {
  let fence: string | undefined;
  for (const line of text.split(/\r?\n/u)) {
    const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    const marker = opening?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length && !opening[2]?.trim())
        fence = undefined;
      continue;
    }
    if (fence) continue;
    const title = /^ {0,3}#[\t ]+(.+)$/u
      .exec(line)?.[1]
      ?.trim()
      .replace(/(?:^|[ \t])#+$/u, '')
      .trim();
    if (title) return title;
  }
  return undefined;
}

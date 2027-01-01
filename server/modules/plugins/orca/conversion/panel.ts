/**
 * @file Checks an Orca standalone HTML document for deterministic sandbox conversion.
 * @implementation Accepts visible static semantic HTML including native details, without executable, network, form or CSS dependencies.
 * @updated 2027-01-01T03:05:03+08:00
 */
import { parse, serialize, type DefaultTreeAdapterTypes } from 'parse5';
import { z } from 'zod';
import { readText } from './input.js';
const panel = z
  .array(z.object({ entry: z.string().regex(/\.html?$/iu), ui: z.literal('html').optional() }))
  .length(1);
const tags = new Set(
  'html head title meta body main article header footer aside section h1 h2 h3 h4 h5 h6 p div span ul ol li dt dd dl blockquote hr br code pre em strong b i small table caption thead tbody tr th td details summary time'.split(
    ' ',
  ),
);
export function convertPanel(files: ReadonlyMap<string, Buffer>, config: unknown) {
  const entry = panel.parse(config)[0];
  if (!entry) throw new Error('invalid_panel');
  const html = readText(files, entry.entry, 256 * 1024);
  const document = parse(html);
  const pending: { node: DefaultTreeAdapterTypes.Node; body: boolean }[] = [
    { node: document, body: false },
  ];
  let visible = false,
    count = 0;
  while (pending.length) {
    const item = pending.pop();
    if (!item) break;
    const { node } = item;
    let body = item.body;
    if (++count > 20000) throw new Error('invalid_panel');
    if ('tagName' in node) {
      if (!tags.has(node.tagName) || node.namespaceURI !== 'http://www.w3.org/1999/xhtml')
        throw new Error('invalid_panel');
      body = body || node.tagName === 'body';
      for (const a of node.attrs) {
        if (node.tagName === 'meta' && a.name === 'charset' && /^utf-8$/iu.test(a.value)) continue;
        if (
          ![
            'id',
            'class',
            'lang',
            'dir',
            'role',
            'aria-label',
            'open',
            'colspan',
            'rowspan',
            'scope',
            'datetime',
          ].includes(a.name)
        )
          throw new Error('invalid_panel');
      }
    }
    if (body && node.nodeName === '#text' && 'value' in node && node.value.trim()) visible = true;
    if ('childNodes' in node)
      for (const child of node.childNodes) pending.push({ node: child, body });
  }
  if (!visible) throw new Error('invalid_panel');
  return serialize(document);
}

/**
 * @file 为项目原生角色读取和局部更新 YAML 描述。
 * @implementation 使用 YAML 节点源范围替换描述值，保留行尾注释、原始换行和其他字段。
 * @updated 2027-01-02T13:00:00+08:00
 */
import { isMap, isScalar, parseDocument } from 'yaml';

function descriptionRange(markdown: string) {
  const header = /^(?:\uFEFF)?---\r?\n([\s\S]*?)^---[ \t]*\r?$/mu.exec(markdown);
  if (!header || header.index !== 0 || header[1] === undefined)
    throw new Error('INVALID_FRONTMATTER');

  const doc = parseDocument(header[1], {
    keepSourceTokens: true,
    uniqueKeys: true,
    prettyErrors: false,
  });
  if (doc.errors.length || doc.warnings.length || !isMap(doc.contents))
    throw new Error('INVALID_FRONTMATTER');

  const field = doc.contents.get('description', true);
  if (!isScalar(field) || typeof field.value !== 'string' || !field.range)
    throw new Error('INVALID_FRONTMATTER');
  const offset = markdown.indexOf('\n') + 1;
  const block = field.srcToken?.type === 'block-scalar' ? field.srcToken : undefined;
  const trailing =
    block?.props
      .slice(1)
      .map((token) => ('source' in token ? token.source : ''))
      .join('') ?? '';
  return {
    description: field.value,
    type: field.type,
    start: offset + field.range[0],
    end: offset + field.range[1],
    trailing,
  };
}

export function readSubagentDescription(markdown: string): string {
  return descriptionRange(markdown).description;
}

export function replaceSubagentDescription(markdown: string, description: string): string {
  const { description: current, type, start, end, trailing } = descriptionRange(markdown);
  if (description === current) return markdown;
  if (!description.trim()) throw new Error('INVALID_DESCRIPTION');
  // JSON quoted strings are also YAML double-quoted scalars. Escape Unicode
  // line separators and unpaired surrogates so the encoded text stays one line.
  const doubleQuoted = JSON.stringify(description).replace(
    /[\u0085\u2028\u2029]/gu,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  let replacement = doubleQuoted;
  const singleLine = !/[\p{Cc}\p{Cs}\u2028\u2029]/u.test(description);
  if (type === 'QUOTE_SINGLE' && singleLine) replacement = `'${description.replaceAll("'", "''")}'`;
  if (type === 'PLAIN' && singleLine) {
    const edited = markdown.slice(0, start) + description + markdown.slice(end);
    try {
      const next = descriptionRange(edited);
      if (
        next.description === description &&
        next.start === start &&
        next.end === start + description.length
      )
        replacement = description;
    } catch {
      // Use the quoted form when the user's text would change the YAML syntax.
    }
  }
  return markdown.slice(0, start) + replacement + trailing + markdown.slice(end);
}

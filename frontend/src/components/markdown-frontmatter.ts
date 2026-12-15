/**
 * @file 解析 Markdown 顶部 YAML Frontmatter 并返回正文与格式化字段列表。
 * @implementation 使用 yaml.parseDocument 解析元数据映射并安全格式化标量与集合节点，格式非法时静默回退。
 * @updated 2026-12-14T21:05:00-08:00
 */
import { isCollection, isMap, isScalar, parseDocument, stringify, type Node } from 'yaml';

export function readMarkdownFrontmatter(text: string) {
  const match = /^﻿?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  const rawYaml = match?.[1];
  if (!match || rawYaml === undefined) return undefined;
  const yaml: string = rawYaml;
  const metadata = parseDocument(yaml, { intAsBigInt: true });
  if (metadata.errors.length || !isMap<Node, Node>(metadata.contents)) return undefined;

  function format(node: Node | null): string {
    if (node === null) return 'null';
    if (isScalar(node)) return String(node.value);
    try {
      return stringify(node, { collectionStyle: 'block', verifyAliasOrder: false }).trimEnd();
    } catch {
      return node.range ? yaml.slice(node.range[0], node.range[1]) : '';
    }
  }

  return {
    body: text.slice(match[0].length),
    fields: metadata.contents.items.map(({ key, value }) => ({
      key: format(key),
      value: format(value),
      structured: isCollection(value),
    })),
  };
}

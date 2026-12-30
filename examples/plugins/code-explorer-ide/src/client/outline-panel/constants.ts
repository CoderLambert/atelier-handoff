/**
 * @file OutlinePanel 的符号类型徽章映射常量。
 * @implementation 从 OutlinePanel.tsx 拆分符号徽章文本与语义样式类映射。
 * @updated 2026-12-29T23:44:00-08:00
 */
import type { OutlineSymbolKind } from '../outline-utils';

export const KIND_BADGE: Record<
  OutlineSymbolKind,
  { readonly label: string; readonly cls: string }
> = {
  function: { label: 'fn', cls: 'ce-outline-kind--fn' },
  method: { label: 'm', cls: 'ce-outline-kind--method' },
  class: { label: 'C', cls: 'ce-outline-kind--cls' },
  interface: { label: 'I', cls: 'ce-outline-kind--iface' },
  type: { label: 'T', cls: 'ce-outline-kind--iface' },
  enum: { label: 'E', cls: 'ce-outline-kind--cls' },
  const: { label: 'v', cls: 'ce-outline-kind--var' },
  heading: { label: '#', cls: 'ce-outline-kind--heading' },
  property: { label: 'p', cls: 'ce-outline-kind--prop' },
};

/**
 * @file 提供 GenUI 复选框组与单选框组共用的选项文案与图例渲染辅助。
 * @implementation 复用工作台主题语义类名，避免在 registry.tsx 中重复声明选项标签与必填星号结构。
 * @updated 2026-12-26T02:50:00-06:00
 */
export function renderChoiceCopy(label: string, description?: string) {
  return (
    <span className="genui-checkbox-copy">
      <span className="genui-checkbox-label">{label}</span>
      {description ? <span className="genui-field-hint">{description}</span> : null}
    </span>
  );
}

export function renderChoiceLegend(label?: string, required?: boolean) {
  if (!label) return null;
  return (
    <legend className="genui-field-label">
      {label}
      {required ? <span className="text-destructive ml-0.5">*</span> : null}
    </legend>
  );
}

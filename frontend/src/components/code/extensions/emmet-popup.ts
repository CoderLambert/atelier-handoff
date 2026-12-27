/**
 * @file 提供 Emmet Wrap with Abbreviation 的编辑器内轻量输入浮层。
 * @implementation 使用编辑器 DOM 宿主内绝对定位输入条替代原生弹窗，支持 Enter 提交、Escape 取消与失焦自动清理。
 * @updated 2026-12-27T04:36:00-06:00
 */
import type * as Monaco from 'monaco-editor';

export function openInlineWrapInput(
  editor: Monaco.editor.ICodeEditor,
  onSubmit: (abbreviation: string) => void,
): () => void {
  const hostNode = editor.getDomNode();
  if (!hostNode || typeof document === 'undefined') return () => {};
  const existing = hostNode.querySelector<HTMLElement>('[data-emmet-wrap-input="true"]');
  existing?.remove();

  const bar = document.createElement('div');
  bar.setAttribute('data-emmet-wrap-input', 'true');
  bar.style.position = 'absolute';
  bar.style.top = '8px';
  bar.style.right = '16px';
  bar.style.zIndex = '40';
  bar.style.display = 'flex';
  bar.style.alignItems = 'center';
  bar.style.gap = '6px';
  bar.style.padding = '6px 10px';
  bar.style.borderRadius = '8px';
  bar.style.border = '1px solid var(--border)';
  bar.style.background = 'var(--popover, var(--background))';
  bar.style.color = 'var(--popover-foreground, var(--foreground))';
  bar.style.boxShadow = '0 6px 20px rgba(0,0,0,0.16)';
  bar.style.fontSize = '12px';

  const label = document.createElement('span');
  label.textContent = 'Emmet Wrap:';
  label.style.opacity = '0.75';

  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = 'e.g. div.wrapper>section';
  input.style.width = '210px';
  input.style.padding = '3px 6px';
  input.style.borderRadius = '4px';
  input.style.border = '1px solid var(--border)';
  input.style.background = 'transparent';
  input.style.color = 'inherit';
  input.style.outline = 'none';
  input.style.fontFamily = 'monospace';
  input.style.fontSize = '12px';

  let closed = false;
  const cleanup = (refocus = true) => {
    if (closed) return;
    closed = true;
    bar.remove();
    if (refocus) editor.focus();
  };

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      cleanup(true);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const abbr = input.value.trim();
      cleanup(true);
      if (abbr) onSubmit(abbr);
    }
  });
  input.addEventListener('blur', () => {
    cleanup(false);
  });

  bar.appendChild(label);
  bar.appendChild(input);
  hostNode.appendChild(bar);
  input.focus();

  return () => cleanup(false);
}

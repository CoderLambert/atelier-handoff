/**
 * @file 将本地 Lexical 实例绑定到会话输入的可编辑元素。
 * @implementation 保留原生输入并向运行时同步可选高亮规则；捕获 Enter 或 Tab 时先提交待处理编辑。
 * @updated 2026-11-30T10:25:47+08:00
 */
import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useState,
  useRef,
  type HTMLAttributes,
} from 'react';
import { createComposerEditorRuntime } from './runtime';
import type {
  ComposerEditorHandle,
  ComposerEditorHighlightRange,
  ComposerEditorReference,
  ComposerEditorSnapshot,
} from './types';

export type {
  ComposerEditorHandle,
  ComposerEditorReference,
  ComposerEditorReferenceValue,
  ComposerEditorSelection,
  ComposerEditorSnapshot,
} from './types';

interface ComposerEditorProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onChange' | 'contentEditable' | 'role'
> {
  initialText: string;
  initialReferences?: readonly ComposerEditorReference[];
  highlightRange?: ComposerEditorHighlightRange;
  onChange: (snapshot: ComposerEditorSnapshot) => void;
  placeholder?: string;
  disabled?: boolean;
  maxLength?: number;
}

export const ComposerEditor = forwardRef<ComposerEditorHandle, ComposerEditorProps>(
  function ComposerEditor(
    {
      initialText,
      initialReferences,
      highlightRange,
      onChange,
      placeholder,
      disabled = false,
      maxLength = Infinity,
      onKeyDownCapture,
      onPasteCapture,
      tabIndex,
      ...domProps
    },
    ref,
  ) {
    const elementRef = useRef<HTMLDivElement>(null);
    const optionsRef = useRef({ onChange, maxLength });
    const [runtime] = useState(() =>
      createComposerEditorRuntime({
        text: initialText,
        references: initialReferences,
        maxLength: () => optionsRef.current.maxLength,
        onChange: (snapshot) => optionsRef.current.onChange(snapshot),
      }),
    );
    useLayoutEffect(() => {
      optionsRef.current = { onChange, maxLength };
    }, [maxLength, onChange]);
    useLayoutEffect(() => {
      const root = elementRef.current;
      if (root) return runtime.attach(root);
    }, [runtime]);
    useLayoutEffect(() => {
      runtime.setHighlightRange(highlightRange);
    }, [highlightRange, runtime]);
    useLayoutEffect(() => {
      runtime.editor.setEditable(!disabled);
    }, [disabled, runtime]);
    useImperativeHandle(ref, () => runtime, [runtime]);

    return (
      <div
        {...domProps}
        ref={elementRef}
        role="textbox"
        aria-multiline="true"
        aria-disabled={disabled || undefined}
        aria-placeholder={placeholder}
        data-placeholder={placeholder}
        tabIndex={disabled ? -1 : tabIndex}
        contentEditable={!disabled}
        suppressContentEditableWarning
        onKeyDownCapture={(event) => {
          if ((event.key === 'Enter' || event.key === 'Tab') && !event.nativeEvent.isComposing)
            runtime.flush();
          onKeyDownCapture?.(event);
          if (event.defaultPrevented) event.stopPropagation();
        }}
        onPasteCapture={(event) => {
          onPasteCapture?.(event);
          if (event.defaultPrevented) event.stopPropagation();
        }}
      />
    );
  },
);

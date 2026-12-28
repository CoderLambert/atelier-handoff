/**
 * @file 无 @monaco-editor/react 异步加载壳层的同步 Monaco React 容器组件。
 * @implementation 在容器挂载的同一 React commit 内直接通过 createDirectMonacoSession 同步创建 Monaco 实例，支持模型共享、路径切换与选项热更新。
 * @updated 2026-12-28T13:32:00-08:00
 */
import { useEffect, useRef } from 'react';
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from './monaco-runtime';
import {
  createDirectMonacoSession,
  type DirectMonacoApiLike,
  type DirectMonacoEditorLike,
  type DirectMonacoModelLike,
  type DirectMonacoSession,
} from './direct-monaco-session';

export type DirectMonacoOnMount = (
  editor: Monaco.editor.IStandaloneCodeEditor,
  monaco: PrunedMonaco,
) => void;

export interface DirectMonacoEditorProps {
  readonly monaco: PrunedMonaco;
  readonly defaultValue?: string;
  readonly path?: string;
  readonly language?: string;
  readonly theme?: string;
  readonly height?: string | number;
  readonly keepCurrentModel?: boolean;
  readonly options?: Monaco.editor.IStandaloneEditorConstructionOptions;
  readonly overrideServices?: Monaco.editor.IEditorOverrideServices;
  readonly onMount?: DirectMonacoOnMount;
  readonly onChange?: (
    value: string | undefined,
    event: Monaco.editor.IModelContentChangedEvent,
  ) => void;
}

export function DirectMonacoEditor({
  monaco,
  defaultValue = '',
  path,
  language,
  theme,
  height = '100%',
  keepCurrentModel = false,
  options,
  overrideServices,
  onMount,
  onChange,
}: DirectMonacoEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sessionRef = useRef<DirectMonacoSession<Monaco.editor.IStandaloneCodeEditor> | null>(null);
  const lastPathRef = useRef<string | undefined>(undefined);
  const lastLanguageRef = useRef<string | undefined>(undefined);
  const lastThemeRef = useRef<string | undefined>(undefined);
  const lastOptionsRef = useRef<Monaco.editor.IStandaloneEditorConstructionOptions | undefined>(
    undefined,
  );

  const defaultValueRef = useRef(defaultValue);
  defaultValueRef.current = defaultValue;
  const languageRef = useRef(language);
  languageRef.current = language;
  const onMountRef = useRef(onMount);
  onMountRef.current = onMount;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const session = createDirectMonacoSession<
      PrunedMonaco &
        DirectMonacoApiLike<Monaco.editor.IStandaloneCodeEditor, Monaco.editor.ITextModel>,
      Monaco.editor.IStandaloneCodeEditor & DirectMonacoEditorLike,
      Monaco.editor.ITextModel & DirectMonacoModelLike
    >({
      monaco: monaco as PrunedMonaco &
        DirectMonacoApiLike<Monaco.editor.IStandaloneCodeEditor, Monaco.editor.ITextModel>,
      container,
      defaultValue: defaultValueRef.current,
      language: languageRef.current,
      path,
      theme,
      options: options as Record<string, unknown> | undefined,
      overrideServices: overrideServices as Record<string, unknown> | undefined,
      keepCurrentModel,
      onMount: (editor, m) => {
        onMountRef.current?.(editor, m);
      },
      onChange: (value, event) => {
        onChangeRef.current?.(value, event as Monaco.editor.IModelContentChangedEvent);
      },
    });

    sessionRef.current = session;
    lastPathRef.current = path;
    lastLanguageRef.current = language;
    lastThemeRef.current = theme;
    lastOptionsRef.current = options;

    return () => {
      sessionRef.current = null;
      session.dispose();
    };
    // Mount once per container; prop updates are synchronized via targeted effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monaco]);

  useEffect(() => {
    sessionRef.current?.setKeepCurrentModel(keepCurrentModel);
  }, [keepCurrentModel]);

  useEffect(() => {
    if (!sessionRef.current || path === lastPathRef.current) return;
    lastPathRef.current = path;
    sessionRef.current.switchPath({
      path,
      defaultValue: defaultValueRef.current,
      language: languageRef.current,
    });
  }, [path]);

  useEffect(() => {
    if (!sessionRef.current || language === lastLanguageRef.current) return;
    lastLanguageRef.current = language;
    sessionRef.current.updateLanguage(language);
  }, [language]);

  useEffect(() => {
    if (!sessionRef.current || theme === lastThemeRef.current) return;
    lastThemeRef.current = theme;
    sessionRef.current.updateTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (!sessionRef.current || options === lastOptionsRef.current) return;
    lastOptionsRef.current = options;
    sessionRef.current.updateOptions(options as Record<string, unknown> | undefined);
  }, [options]);

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%',
        height: typeof height === 'number' ? `${height}px` : height,
        position: 'relative',
      }}
    />
  );
}

/**
 * @file 提供流式 Markdown 渲染和共享代码高亮加载器。
 * @implementation 组合 Streamdown、格式插件及 URL 过滤，允许调用方接管网页链接与代码块剪贴板写入。按需加载高亮器并缓存，失败后可重试。
 * @updated 2026-12-04T23:45:00+08:00
 */
import {
  createContext,
  isValidElement,
  memo,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { cjk } from '@streamdown/cjk';
import {
  CodeBlock,
  defaultComponents,
  defaultRehypePlugins,
  Streamdown,
  useIsCodeFenceIncomplete,
  type Components,
  type CustomRenderer,
  type DiagramPlugin,
  type ExtraProps,
  type MermaidErrorComponentProps,
  type PluginConfig,
} from 'streamdown';

import { markdownMessages, type MarkdownLocale, type MarkdownMessages } from './messages.js';

export { markdownMessages } from './messages.js';
export type { MarkdownLocale, MarkdownMessages } from './messages.js';
export type { CustomRenderer, CustomRendererProps } from 'streamdown';
export type { HighlightResult } from '@streamdown/code';

type CodeHighlighter = ReturnType<typeof import('@streamdown/code').createCodePlugin>;
let codeHighlighter: Promise<CodeHighlighter> | undefined;

export function loadCodeHighlighter(): Promise<CodeHighlighter> {
  codeHighlighter ??= import('@streamdown/code')
    .then(({ createCodePlugin }) =>
      createCodePlugin({ themes: ['github-light-high-contrast', 'github-dark-high-contrast'] }),
    )
    .catch((error: unknown) => {
      codeHighlighter = undefined;
      throw error;
    });
  return codeHighlighter;
}

const MessageContext = createContext<MarkdownMessages>(markdownMessages['zh-CN']);
function ImageFallback({ alt }: { alt?: string }) {
  const messages = useContext(MessageContext);
  return <span>{alt || messages.imageFallback}</span>;
}

export interface MarkdownProps {
  text: string;
  locale?: MarkdownLocale;
  messages?: Partial<MarkdownMessages>;
  streaming?: boolean;
  className?: string;
  renderers?: CustomRenderer[];
  onLinkClick?: (url: string, event: MouseEvent<HTMLAnchorElement>) => void;
  onCopyText?: (text: string) => Promise<unknown>;
}

const safePlugins = Object.entries(defaultRehypePlugins)
  .filter(([name]) => name !== 'raw')
  .map(([, plugin]) => plugin);

const DefaultCode = defaultComponents.code;
const languagePattern = /language-([^\s]+)/;
const startLinePattern = /startLine=(\d+)/;
const noLineNumbersPattern = /\bnoLineNumbers\b/;

function defaultCopyText(text: string): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    return Promise.reject(new Error('Clipboard API not available'));
  }
  return navigator.clipboard.writeText(text);
}

function extractCodeText(children: ReactNode): string {
  if (typeof children === 'string') return children;
  if (
    isValidElement(children) &&
    children.props &&
    typeof children.props === 'object' &&
    'children' in children.props &&
    typeof children.props.children === 'string'
  ) {
    return children.props.children;
  }
  return '';
}

function CopyIcon() {
  return (
    <svg
      aria-hidden="true"
      color="currentColor"
      height={14}
      strokeLinejoin="round"
      viewBox="0 0 16 16"
      width={14}
    >
      <path
        clipRule="evenodd"
        d="M2.75 0.5C1.7835 0.5 1 1.2835 1 2.25V9.75C1 10.7165 1.7835 11.5 2.75 11.5H3.75H4.5V10H3.75H2.75C2.61193 10 2.5 9.88807 2.5 9.75V2.25C2.5 2.11193 2.61193 2 2.75 2H8.25C8.38807 2 8.5 2.11193 8.5 2.25V3H10V2.25C10 1.2835 9.2165 0.5 8.25 0.5H2.75ZM7.75 4.5C6.7835 4.5 6 5.2835 6 6.25V13.75C6 14.7165 6.7835 15.5 7.75 15.5H13.25C14.2165 15.5 15 14.7165 15 13.75V6.25C15 5.2835 14.2165 4.5 13.25 4.5H7.75ZM7.5 6.25C7.5 6.11193 7.61193 6 7.75 6H13.25C13.3881 6 13.5 6.11193 13.5 6.25V13.75C13.5 13.8881 13.3881 14 13.25 14H7.75C7.61193 14 7.5 13.8881 7.5 13.75V6.25Z"
        fill="currentColor"
        fillRule="evenodd"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      color="currentColor"
      height={14}
      strokeLinejoin="round"
      viewBox="0 0 16 16"
      width={14}
    >
      <path
        clipRule="evenodd"
        d="M15.5607 3.99999L15.0303 4.53032L6.23744 13.3232C5.55403 14.0066 4.44599 14.0066 3.76257 13.3232L4.2929 12.7929L3.76257 13.3232L0.969676 10.5303L0.439346 9.99999L1.50001 8.93933L2.03034 9.46966L4.82323 12.2626C4.92086 12.3602 5.07915 12.3602 5.17678 12.2626L13.9697 3.46966L14.5 2.93933L15.5607 3.99999Z"
        fill="currentColor"
        fillRule="evenodd"
      />
    </svg>
  );
}

function MarkdownCodeCopyButton({
  code,
  onCopyText,
}: {
  code: string;
  onCopyText: (text: string) => Promise<unknown>;
}) {
  const messages = useContext(MessageContext);
  const isIncomplete = useIsCodeFenceIncomplete();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  async function handleCopy() {
    if (copied || isIncomplete) return;
    try {
      await onCopyText(code);
      setCopied(true);
      window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard backend unavailable; keep button state unchanged so user can retry.
    }
  }

  return (
    <>
      <button
        aria-label={copied ? messages.copied : messages.copyCode}
        className="am:cursor-pointer am:p-1 am:text-muted-foreground am:transition-all am:hover:text-foreground am:disabled:cursor-not-allowed am:disabled:opacity-50"
        data-streamdown="code-block-copy-button"
        disabled={isIncomplete}
        onClick={() => void handleCopy()}
        title={messages.copyCode}
        type="button"
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </button>
      {copied ? (
        <output aria-live="polite" className="am:sr-only">
          {messages.copied}
        </output>
      ) : null}
    </>
  );
}

type CodeComponentProps = ComponentProps<'code'> &
  ExtraProps & {
    'data-block'?: string;
  };

function createCodeComponent(
  onCopyText: (text: string) => Promise<unknown>,
  renderers?: CustomRenderer[],
) {
  return function MarkdownCode(props: CodeComponentProps) {
    const isIncomplete = useIsCodeFenceIncomplete();
    const { node, className, children, 'data-block': dataBlock, ...rest } = props;
    const isBlock = dataBlock !== undefined;
    const language = className ? (languagePattern.exec(className)?.[1] ?? '') : '';
    const hasCustomRenderer = Boolean(
      language && renderers?.some((renderer) => [renderer.language].flat().includes(language)),
    );
    if (!isBlock || language === 'mermaid' || hasCustomRenderer) {
      return <DefaultCode {...props} />;
    }
    const rawMeta = node?.properties?.metastring;
    const metastring = typeof rawMeta === 'string' ? rawMeta : undefined;
    const startLineText = metastring ? startLinePattern.exec(metastring)?.[1] : undefined;
    const parsedStart = startLineText ? Number.parseInt(startLineText, 10) : undefined;
    const startLine = parsedStart !== undefined && parsedStart >= 1 ? parsedStart : undefined;
    const lineNumbers = metastring ? !noLineNumbersPattern.test(metastring) : true;
    const code = extractCodeText(children);
    return (
      <CodeBlock
        className={className}
        code={code}
        isIncomplete={isIncomplete}
        language={language}
        lineNumbers={lineNumbers}
        startLine={startLine}
        {...rest}
      >
        <MarkdownCodeCopyButton code={code} onCopyText={onCopyText} />
      </CodeBlock>
    );
  };
}

const baseComponents: Components = {
  strong: ({ children }) => <strong>{children}</strong>,
  img: ({ alt }) => <ImageFallback alt={alt} />,
  a: ({ href, children }) =>
    href ? (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
};

function createMermaid(messages: MarkdownMessages): DiagramPlugin {
  return {
    name: 'mermaid',
    type: 'diagram',
    language: 'mermaid',
    getMermaid() {
      return {
        initialize() {},
        async render(id, source) {
          if (source.length > 24_000) throw new Error(messages.diagramTooLarge);
          if (/^\s*---(?:\r?\n|$)|%%\s*\{/.test(source))
            throw new Error(messages.diagramCustomConfig);
          const { mermaid } = await import('@streamdown/mermaid');
          return mermaid
            .getMermaid({
              securityLevel: 'strict',
              startOnLoad: false,
              suppressErrorRendering: true,
              fontFamily: 'system-ui, sans-serif',
            })
            .render(id, source);
        },
      };
    },
  };
}

let mathLoader: Promise<PluginConfig['math']> | undefined;
function loadMath() {
  return (mathLoader ??= import('@streamdown/math').then(({ createMathPlugin }) =>
    // The official plugin uses KaTeX's untrusted mode (`trust: false`) by default.
    createMathPlugin({ singleDollarTextMath: true, errorColor: 'currentColor' }),
  ));
}
const controls = {
  code: { copy: true, download: false },
  table: false,
  mermaid: { copy: true, download: false, fullscreen: true, panZoom: true },
};
const rawLanguages = ['mermaid'];
const urlTransform = (url: string) => (/^(https?:\/\/|mailto:)/i.test(url) ? url : '');

function DiagramError({ chart }: MermaidErrorComponentProps) {
  const messages = useContext(MessageContext);
  return (
    <div className="atelier-markdown-diagram-error">
      <p>{messages.diagramError}</p>
      <pre>
        <code>{chart}</code>
      </pre>
    </div>
  );
}
const diagramOptions = { errorComponent: DiagramError };

function standaloneMindmap(text: string) {
  const trimmed = text.trim();
  const [first, ...lines] = trimmed.split(/\r?\n/);
  if (
    first !== 'mindmap' ||
    !lines.length ||
    !lines.every((line) => !line.trim() || /^\s+\S/.test(line))
  )
    return text;
  // Match a fence longer than any runs of backticks already present in the source.
  const length =
    (trimmed.match(/`{3,}/g) ?? []).reduce((max, run) => Math.max(max, run.length), 2) + 1;
  const fence = '`'.repeat(length);
  return `${fence}mermaid\n${trimmed}\n${fence}`;
}

export const Markdown = memo(function Markdown({
  text,
  streaming = false,
  locale = 'zh-CN',
  messages,
  className,
  renderers,
  onLinkClick,
  onCopyText = defaultCopyText,
}: MarkdownProps) {
  const translations = useMemo<MarkdownMessages>(
    () => ({ ...markdownMessages[locale], ...messages }),
    [locale, messages],
  );
  const mermaid = useMemo(() => createMermaid(translations), [translations]);
  const linkComponents = useMemo<Components>(() => {
    const code = createCodeComponent(onCopyText, renderers);
    if (!onLinkClick) {
      return { ...baseComponents, code };
    }
    return {
      ...baseComponents,
      code,
      a: ({ href, children }) => {
        if (!href) return <span>{children}</span>;
        const activate = /^https?:\/\//i.test(href)
          ? (event: MouseEvent<HTMLAnchorElement>) => {
              if (event.defaultPrevented || event.button > 1) return;
              event.preventDefault();
              onLinkClick(href, event);
            }
          : undefined;
        return (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={activate}
            onAuxClick={activate}
          >
            {children}
          </a>
        );
      },
    };
  }, [onLinkClick, onCopyText, renderers]);
  const [code, setCode] = useState<PluginConfig['code']>();
  const [math, setMath] = useState<PluginConfig['math']>();
  const needsCode = !code && /`{3,}|~{3,}/.test(text);
  const needsMath = !math && text.includes('$');

  useEffect(() => {
    if (!needsCode) return;
    let active = true;
    void loadCodeHighlighter().then(
      (highlighter) => {
        if (active) setCode(highlighter);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [needsCode]);

  useEffect(() => {
    if (!needsMath) return;
    let active = true;
    void loadMath().then(
      (plugin) => {
        if (active) setMath(plugin);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [needsMath]);

  const plugins = useMemo<PluginConfig>(
    () => ({
      cjk,
      code,
      math,
      mermaid: streaming ? undefined : mermaid,
      renderers: renderers?.filter(({ language }) => ![language].flat().includes('mermaid')),
    }),
    [code, math, streaming, renderers, mermaid],
  );

  return (
    <MessageContext.Provider value={translations}>
      <div className={className ? `atelier-markdown ${className}` : 'atelier-markdown'}>
        <Streamdown
          prefix="am"
          mode={streaming ? 'streaming' : 'static'}
          isAnimating={streaming}
          skipHtml
          rehypePlugins={safePlugins}
          components={linkComponents}
          urlTransform={urlTransform}
          controls={controls}
          translations={translations}
          mermaid={diagramOptions}
          plugins={plugins}
          codeBlockRawLanguages={rawLanguages}
        >
          {standaloneMindmap(text)}
        </Streamdown>
      </div>
    </MessageContext.Provider>
  );
});

/**
 * @file 提供流式 Markdown 渲染和共享代码高亮加载器。
 * @implementation 组合 Streamdown、格式插件、标题锚点与 [TOC]/目录列表卡片展开及安全 URL 过滤，允许调用方接管网页链接与代码块剪贴板写入。按需加载高亮器并缓存，失败后可重试。
 * @updated 2026-12-30T11:12:00-08:00
 */
import {
  createContext,
  isValidElement,
  memo,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { cjk } from '@streamdown/cjk';
import {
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

import { MarkdownCodeBlock } from './code-block-controls.js';
import { markdownMessages, type MarkdownLocale, type MarkdownMessages } from './messages.js';
import { rehypeSourceLine } from './source-line.js';
import {
  extractMarkdownHeadings,
  normalizeAnchorId,
  rehypeTocAndHeadingIds,
  safeUrlTransform,
  slugifyHeading,
} from './toc.js';

export { markdownMessages } from './messages.js';
export { extractMarkdownHeadings, normalizeAnchorId, slugifyHeading } from './toc.js';
export type { MarkdownHeadingItem } from './toc.js';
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
  sourceLineMap?: boolean;
  sourceLineOffset?: number;
  className?: string;
  renderers?: CustomRenderer[];
  onLinkClick?: (url: string, event: MouseEvent<HTMLAnchorElement>) => void;
  resolveImageSrc?: (src: string) => string | undefined;
  onCopyText?: (text: string) => Promise<unknown>;
}

// 仅过滤 harden（其空 defaultOrigin 会把 AGENTS.md 等相对链接与中文 #锚点误标为 [blocked]）；
// 保留 raw + rehype-sanitize + undoubleClobberPrefix，安全渲染 GitHub 风格布局 HTML
// （如 <div align="center">、<p align="center"><sub>...</sub></p>、<kbd>、<details>），
// 同时由 rehype-sanitize + safeUrlTransform + ImageFallback 严格拦截 <script>、<iframe>、on* 与危险协议。
const sanitizedPlugins = Object.entries(defaultRehypePlugins)
  .filter(([name]) => name !== 'harden')
  .map(([, plugin]) => plugin);
const safePlugins = sanitizedPlugins;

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

type CodeComponentProps = ComponentProps<'code'> &
  ExtraProps & {
    'data-block'?: string;
  };

function createCodeComponent(
  onCopyText: (text: string) => Promise<unknown>,
  renderers?: CustomRenderer[],
) {
  return function MarkdownCode(props: CodeComponentProps) {
    const messages = useContext(MessageContext);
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
      <MarkdownCodeBlock
        className={className}
        code={code}
        isIncomplete={isIncomplete}
        language={language}
        lineNumbers={lineNumbers}
        messages={messages}
        onCopyText={onCopyText}
        rest={rest}
        startLine={startLine}
      />
    );
  };
}

let activeAnchorHitTimer: ReturnType<typeof setTimeout> | undefined;
let activeAnchorHitEl: HTMLElement | null = null;

function flashAnchorTarget(target: HTMLElement): void {
  if (activeAnchorHitTimer !== undefined) {
    clearTimeout(activeAnchorHitTimer);
    activeAnchorHitTimer = undefined;
  }
  if (activeAnchorHitEl && activeAnchorHitEl !== target) {
    activeAnchorHitEl.removeAttribute('data-md-anchor-hit');
  }
  target.setAttribute('data-md-anchor-hit', 'true');
  activeAnchorHitEl = target;
  activeAnchorHitTimer = setTimeout(() => {
    target.removeAttribute('data-md-anchor-hit');
    if (activeAnchorHitEl === target) {
      activeAnchorHitEl = null;
    }
    activeAnchorHitTimer = undefined;
  }, 1400);
}

export function scrollToMarkdownAnchor(anchorEl: HTMLElement, rawHash: string): void {
  const rawId = rawHash.slice(1);
  if (!rawId) return;
  const normalizedId = normalizeAnchorId(rawHash);
  const lowerId = normalizedId.toLowerCase();
  const sluggedId = slugifyHeading(normalizedId);

  const scope =
    anchorEl.closest('.atelier-markdown') ??
    anchorEl.closest('.fv-markdown__preview')?.querySelector('.atelier-markdown') ??
    null;
  let target: HTMLElement | null = null;
  if (scope) {
    const candidates = Array.from(scope.querySelectorAll<HTMLElement>('[id]'));
    target =
      candidates.find(
        (candidate) =>
          candidate.id === normalizedId ||
          candidate.id === rawId ||
          normalizeAnchorId(candidate.id) === normalizedId,
      ) ??
      candidates.find((candidate) => normalizeAnchorId(candidate.id).toLowerCase() === lowerId) ??
      candidates.find(
        (candidate) => slugifyHeading(normalizeAnchorId(candidate.id)) === sluggedId,
      ) ??
      null;
  }
  target ??= document.getElementById(normalizedId) ?? document.getElementById(rawId);
  if (target) {
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    flashAnchorTarget(target);
  }
}

function createAnchorComponent(
  onLinkClick?: (url: string, event: MouseEvent<HTMLAnchorElement>) => void,
) {
  return function MarkdownAnchor({ href, children }: ComponentProps<'a'> & ExtraProps) {
    if (!href) return <span>{children}</span>;
    if (href.startsWith('#')) {
      return (
        <a
          href={href}
          onClick={(event) => {
            if (event.defaultPrevented || event.button > 1) return;
            event.preventDefault();
            scrollToMarkdownAnchor(event.currentTarget, href);
          }}
        >
          {children}
        </a>
      );
    }
    const isExternal = /^(?:https?:\/\/|mailto:)/i.test(href);
    if (!isExternal) {
      return (
        <a
          href={href}
          className="atelier-md-relative-link"
          onClick={(event) => {
            if (event.defaultPrevented || event.button > 1) return;
            event.preventDefault();
            onLinkClick?.(href, event);
          }}
        >
          {children}
        </a>
      );
    }
    const activate =
      onLinkClick && /^https?:\/\//i.test(href)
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
  };
}

function isSafeResolvedImageUrl(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('/') && !url.startsWith('//')) return true;
  if (url.startsWith('blob:') || url.startsWith('data:image/')) return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      if (
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === 'localhost' ||
        parsed.hostname === '[::1]'
      ) {
        return true;
      }
      if (typeof window !== 'undefined' && parsed.origin === window.location.origin) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

function createImageComponent(resolveImageSrc?: (src: string) => string | undefined) {
  return function MarkdownImage({ src, alt, width, height }: ComponentProps<'img'> & ExtraProps) {
    if (typeof src === 'string' && resolveImageSrc) {
      const resolved = resolveImageSrc(src);
      if (resolved && isSafeResolvedImageUrl(resolved)) {
        return (
          <img
            src={resolved}
            alt={alt ?? ''}
            width={width}
            height={height}
            loading="lazy"
            className="atelier-md-image"
          />
        );
      }
    }
    return <ImageFallback alt={alt} />;
  };
}

const baseComponents: Components = {
  strong: ({ children }) => <strong>{children}</strong>,
  img: createImageComponent(),
  a: createAnchorComponent(),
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
  sourceLineMap = false,
  sourceLineOffset = 0,
  locale = 'zh-CN',
  messages,
  className,
  renderers,
  onLinkClick,
  resolveImageSrc,
  onCopyText = defaultCopyText,
}: MarkdownProps) {
  const translations = useMemo<MarkdownMessages>(
    () => ({ ...markdownMessages[locale], ...messages }),
    [locale, messages],
  );
  const mermaid = useMemo(() => createMermaid(translations), [translations]);
  const linkComponents = useMemo<Components>(() => {
    const code = createCodeComponent(onCopyText, renderers);
    return {
      ...baseComponents,
      code,
      ...(onLinkClick ? { a: createAnchorComponent(onLinkClick) } : {}),
      ...(resolveImageSrc ? { img: createImageComponent(resolveImageSrc) } : {}),
    };
  }, [onLinkClick, resolveImageSrc, onCopyText, renderers]);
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

  const docHeadings = useMemo(() => extractMarkdownHeadings(text), [text]);
  const rehypePlugins = useMemo(() => {
    const withToc = [
      ...safePlugins,
      () => rehypeTocAndHeadingIds(docHeadings, translations.tocTitle),
    ];
    if (!sourceLineMap) return withToc;
    if (sourceLineOffset > 0) {
      return [...withToc, () => rehypeSourceLine(sourceLineOffset)];
    }
    return [...withToc, rehypeSourceLine];
  }, [docHeadings, sourceLineMap, sourceLineOffset, translations.tocTitle]);

  return (
    <MessageContext.Provider value={translations}>
      <div className={className ? `atelier-markdown ${className}` : 'atelier-markdown'}>
        <Streamdown
          prefix="am"
          mode={streaming ? 'streaming' : 'static'}
          isAnimating={streaming}
          rehypePlugins={rehypePlugins}
          components={linkComponents}
          urlTransform={safeUrlTransform}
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

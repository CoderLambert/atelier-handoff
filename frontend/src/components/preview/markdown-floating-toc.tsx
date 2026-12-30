/**
 * @file Markdown 预览全局悬浮目录导航（右上角吸顶胶囊 + 滚动高亮追踪 + 快捷筛选跳转浮层）。
 * @implementation 通过零高度 position:sticky 锚点同时适配单栏阅读预览与左右分屏预览，不挤压正文宽度；实时追踪当前可视章节，支持一键展开目录树、关键词筛选与点击平滑跳转高亮。
 * @updated 2026-12-30T11:50:00-08:00
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  extractMarkdownHeadings,
  scrollToMarkdownAnchor,
  type MarkdownHeadingItem,
} from '@atelier/markdown';
import { useUiTranslation } from '@/i18n';
import { Input } from '@components/ui/input';
import { ListTree, Search, X } from 'lucide-react';

const MIN_FLOATING_TOC_HEADINGS = 2;
const FILTER_INPUT_THRESHOLD = 8;
const ACTIVE_HEADING_OFFSET_PX = 96;

function findScrollContainer(el: HTMLElement | null): HTMLElement | null {
  let current = el?.parentElement ?? null;
  while (current) {
    const style = getComputedStyle(current);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
      current.scrollHeight > current.clientHeight + 1
    ) {
      return current;
    }
    current = current.parentElement;
  }
  return el?.closest<HTMLElement>('.ce-md-split-preview-scroll, .fv-markdown__preview') ?? null;
}

function resolveActiveSlug(
  scope: HTMLElement,
  scrollContainer: HTMLElement,
  headings: readonly MarkdownHeadingItem[],
): string {
  const containerTop = scrollContainer.getBoundingClientRect().top;
  let activeSlug = headings[0]?.slug ?? '';
  const headingEls = scope.querySelectorAll<HTMLElement>(
    'h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]',
  );
  for (const headingEl of headingEls) {
    const relativeTop = headingEl.getBoundingClientRect().top - containerTop;
    if (relativeTop <= ACTIVE_HEADING_OFFSET_PX) {
      activeSlug = headingEl.id;
    } else {
      break;
    }
  }
  return activeSlug;
}

export interface MarkdownFloatingTocProps {
  readonly markdown: string;
}

export function MarkdownFloatingToc({ markdown }: MarkdownFloatingTocProps) {
  const { t } = useUiTranslation('inspector');
  const titleText = t('preview.tableOfContents');
  const filterPlaceholder = t('preview.tocFilterPlaceholder');
  const emptyMatchText = t('preview.tocNoMatch');
  const closeLabel = t('preview.tocClose');
  const headings = useMemo(() => extractMarkdownHeadings(markdown), [markdown]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeSlug, setActiveSlug] = useState(() => headings[0]?.slug ?? '');
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const filterInputRef = useRef<HTMLInputElement | null>(null);

  const minLevel = useMemo(
    () => headings.reduce((min, item) => Math.min(min, item.level), 6),
    [headings],
  );

  const filteredHeadings = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return headings;
    return headings.filter((item) => item.text.toLowerCase().includes(needle));
  }, [headings, query]);

  const activeHeading = useMemo(
    () => headings.find((item) => item.slug === activeSlug) ?? headings[0],
    [headings, activeSlug],
  );

  useEffect(() => {
    setActiveSlug(headings[0]?.slug ?? '');
  }, [headings]);

  // Scroll-spy: track which heading is currently at the top of the preview viewport.
  useEffect(() => {
    if (headings.length < MIN_FLOATING_TOC_HEADINGS) return;
    const anchorEl = anchorRef.current;
    if (!anchorEl) return;
    const previewRoot = anchorEl.closest<HTMLElement>('.fv-markdown__preview');
    const scrollContainer = findScrollContainer(anchorEl);
    if (!previewRoot || !scrollContainer) return;

    let rafId = 0;
    const syncActive = () => {
      rafId = 0;
      const scope = previewRoot.querySelector<HTMLElement>('.atelier-markdown') ?? previewRoot;
      const nextSlug = resolveActiveSlug(scope, scrollContainer, headings);
      if (nextSlug) {
        setActiveSlug((prev) => (prev === nextSlug ? prev : nextSlug));
      }
    };

    const handleScroll = () => {
      if (rafId !== 0) return;
      rafId = requestAnimationFrame(syncActive);
    };

    syncActive();
    scrollContainer.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      scrollContainer.removeEventListener('scroll', handleScroll);
      if (rafId !== 0) cancelAnimationFrame(rafId);
    };
  }, [headings]);

  // Close popover on Escape or outside click.
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        containerRef.current &&
        !containerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [open]);

  if (headings.length < MIN_FLOATING_TOC_HEADINGS) {
    return null;
  }

  const handleJump = (slug: string) => {
    const anchorEl = anchorRef.current;
    if (anchorEl) {
      scrollToMarkdownAnchor(anchorEl, `#${slug}`);
    }
    setActiveSlug(slug);
    setOpen(false);
    setQuery('');
  };

  return (
    <div ref={anchorRef} className="atelier-md-ftoc-anchor">
      <div ref={containerRef} className="atelier-md-ftoc">
        <button
          type="button"
          className="atelier-md-ftoc-trigger"
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={titleText}
          onClick={() => {
            setOpen((prev) => {
              const next = !prev;
              if (!next) setQuery('');
              return next;
            });
          }}
        >
          <ListTree size={13} className="atelier-md-ftoc-icon" aria-hidden="true" />
          <span className="atelier-md-ftoc-trigger-label">{activeHeading?.text || titleText}</span>
          <span className="atelier-md-ftoc-trigger-count">{headings.length}</span>
        </button>

        {open ? (
          <div className="atelier-md-ftoc-popover" role="dialog" aria-label={titleText}>
            <div className="atelier-md-ftoc-popover-header">
              <span className="atelier-md-ftoc-popover-title">
                <ListTree size={13} aria-hidden="true" />
                <span>{titleText}</span>
                <span className="atelier-md-ftoc-popover-count">{headings.length}</span>
              </span>
              <button
                type="button"
                className="atelier-md-ftoc-close"
                aria-label={closeLabel}
                onClick={() => {
                  setOpen(false);
                  setQuery('');
                }}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>

            {headings.length >= FILTER_INPUT_THRESHOLD ? (
              <div className="atelier-md-ftoc-search">
                <Search size={12} className="atelier-md-ftoc-search-icon" aria-hidden="true" />
                <Input
                  ref={filterInputRef}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={filterPlaceholder}
                  aria-label={filterPlaceholder}
                  className="atelier-md-ftoc-search-input"
                />
              </div>
            ) : null}

            <div className="atelier-md-ftoc-body">
              {filteredHeadings.length > 0 ? (
                <ul className="atelier-md-ftoc-list">
                  {filteredHeadings.map((item) => {
                    const depth = Math.min(4, Math.max(0, item.level - minLevel));
                    const isActive = item.slug === activeSlug;
                    return (
                      <li
                        key={item.slug}
                        className="atelier-md-ftoc-item"
                        data-level={String(depth)}
                        data-active={isActive ? 'true' : 'false'}
                      >
                        <button
                          type="button"
                          className="atelier-md-ftoc-link"
                          aria-current={isActive ? 'location' : undefined}
                          onClick={() => handleJump(item.slug)}
                        >
                          <span className="atelier-md-ftoc-link-text">{item.text}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="atelier-md-ftoc-empty">{emptyMatchText}</p>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

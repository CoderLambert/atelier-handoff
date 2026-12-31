/**
 * @file 在提交摘要与全宽审查之间交接键盘焦点和阅读位置。
 * @implementation 按提交详情实例保存滚动位置，等目标文件卡片挂载后定位，返回摘要时优先归还原入口。
 * @updated 2027-01-01T00:50:00+08:00
 */
import { useLayoutEffect, useRef, type RefObject } from 'react';

export function useReviewNavigation(
  summary: boolean,
  paneRef: RefObject<HTMLDivElement | null>,
  scrollRef: RefObject<HTMLDivElement | null>,
  cardRefs: RefObject<Map<string, HTMLElement>>,
  onOpenReview?: () => void,
) {
  const previousSummary = useRef(summary);
  const summaryScroll = useRef(0);
  const reviewScroll = useRef(0);
  const origin = useRef<string | undefined>(undefined);
  const selectedCard = useRef<string | undefined>(undefined);

  useLayoutEffect(() => {
    const pane = paneRef.current;
    if (!pane || previousSummary.current === summary) return;
    previousSummary.current = summary;
    if (summary) {
      const trigger =
        origin.current &&
        pane.querySelector<HTMLElement>(`[data-review-entry="${origin.current}"]`);
      pane.scrollTop = summaryScroll.current;
      (trigger || pane).focus({ preventScroll: true });
    } else {
      // A formerly scrollable summary may retain its offset after overflow becomes hidden.
      pane.scrollTop = 0;
      const diff = scrollRef.current;
      (diff ?? pane).focus({ preventScroll: true });
      if (diff) diff.scrollTop = reviewScroll.current;
      if (selectedCard.current) {
        cardRefs.current.get(selectedCard.current)?.scrollIntoView({ block: 'start' });
      }
      selectedCard.current = undefined;
    }
  }, [summary, paneRef, scrollRef, cardRefs]);

  function openReview(card?: string) {
    const pane = paneRef.current;
    summaryScroll.current = pane?.scrollTop ?? 0;
    const active = document.activeElement;
    origin.current =
      active instanceof HTMLElement && pane?.contains(active)
        ? active.dataset.reviewEntry
        : undefined;
    selectedCard.current = card;
    if (card) reviewScroll.current = 0;
    onOpenReview?.();
  }

  function rememberScroll() {
    reviewScroll.current = scrollRef.current?.scrollTop ?? 0;
  }

  return { openReview, rememberScroll };
}

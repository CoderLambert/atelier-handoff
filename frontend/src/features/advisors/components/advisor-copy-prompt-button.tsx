/**
 * @file 提供专家顾问提示词一键复制按钮，支持剪贴板降级与原位 1.8s 状态反馈。
 * @implementation 复用共享 formatAdvisorCopyPrompt 生成无内部 XML 标签的纯净 Markdown 提示词，适配选择器预览栏与已挂载清单弹窗。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { formatAdvisorCopyPrompt, type AdvisorCatalogItem } from '@shared/advisors';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

const COPY_FEEDBACK_MS = 1800;

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy execCommand copy when clipboard permission is unavailable.
    }
  }
  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', 'true');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

export function AdvisorCopyPromptButton({
  advisor,
  catalogItems,
  className,
}: {
  advisor: AdvisorCatalogItem;
  catalogItems?: readonly AdvisorCatalogItem[];
  className?: string;
}) {
  const { t } = useUiTranslation('chat');
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setCopied(false);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [advisor.id]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  async function handleCopy() {
    const memberSet = new Set(advisor.members ?? []);
    const memberAdvisors =
      memberSet.size > 0 && catalogItems
        ? catalogItems.filter((item) => memberSet.has(item.id))
        : [];
    const promptText = formatAdvisorCopyPrompt(advisor, memberAdvisors);
    const ok = await copyTextToClipboard(promptText);
    if (!ok) return;

    setCopied(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setCopied(false);
      timerRef.current = null;
    }, COPY_FEEDBACK_MS);
  }

  return (
    <AppTooltip content={t('advisors.copyPromptTooltip')}>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => void handleCopy()}
        aria-label={copied ? t('advisors.copiedPrompt') : t('advisors.copyPrompt')}
        aria-live="polite"
        className={className ?? 'h-7.5 gap-1.5 rounded-lg px-2.5 text-xs'}
      >
        {copied ? (
          <Check aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
        ) : (
          <Copy aria-hidden="true" className="size-3.5 shrink-0" />
        )}
        <span>{copied ? t('advisors.copiedPrompt') : t('advisors.copyPrompt')}</span>
      </Button>
    </AppTooltip>
  );
}

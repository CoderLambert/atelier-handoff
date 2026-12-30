/**
 * @file 验证 ContextUsagePopover 右下角额度条渲染状态与降级逻辑。
 * @implementation 使用 renderToStaticMarkup 校验空会话隐藏、完整指标展示、警告/危险等级及仅累计用量降级态。
 * @updated 2026-12-29T00:54:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ContextUsage } from '@shared/run/context-usage';
import type { SessionUsageSummary } from '../session-quota';
import { ContextUsagePopover } from '../usage-popover';

function makeContext(overrides: Partial<ContextUsage> = {}): ContextUsage {
  return {
    capturedAt: '2026-12-29T00:00:00.000Z',
    sdkSessionId: 'sdk-1',
    model: 'claude-sonnet',
    usedTokens: 37_455,
    windowTokens: 1_000_000,
    categories: [],
    requestUsage: {
      inputTokens: 1_100,
      outputTokens: 400,
      cacheReadTokens: 8_900,
      cacheCreationTokens: 0,
    },
    ...overrides,
  };
}

const sessionUsage: SessionUsageSummary = {
  runCount: 4,
  inputTokens: 142_300,
  outputTokens: 8_600,
  cacheReadTokens: 120_000,
  cacheCreationTokens: 1_000,
  reasoningTokens: null,
  totalTokens: 271_900,
  estimateUsd: 0.08,
  hasUnknownPricing: true,
  pricingSource: 'sdk',
};

test('ContextUsagePopover renders nothing when neither sample nor sessionUsage is available', () => {
  const html = renderToStaticMarkup(createElement(ContextUsagePopover, {}));
  assert.equal(html, '');
});

test('ContextUsagePopover renders compact tokens, percent, cost, and cache hit in trigger', () => {
  const html = renderToStaticMarkup(
    createElement(ContextUsagePopover, {
      sample: { context: makeContext(), previous: false },
      sessionUsage,
    }),
  );
  assert.match(html, /class="[^"]*context-usage-trigger[^"]*"/);
  assert.match(html, /data-level="normal"/);
  assert.match(html, /37\.5K \(4%\)/);
  assert.match(html, /~\$0\.08/);
  assert.match(html, /89%/);
  assert.match(html, /aria-description="37\.5K \(4%\) · ~\$0\.08 · 缓存 89%"/);
});

test('ContextUsagePopover marks warning, danger, and stale states via data attributes', () => {
  const warningHtml = renderToStaticMarkup(
    createElement(ContextUsagePopover, {
      sample: { context: makeContext({ usedTokens: 740_000 }), previous: true },
    }),
  );
  assert.match(warningHtml, /data-level="warning"/);
  assert.match(warningHtml, /data-stale="true"/);

  const dangerHtml = renderToStaticMarkup(
    createElement(ContextUsagePopover, {
      sample: { context: makeContext({ usedTokens: 910_000 }), previous: false },
    }),
  );
  assert.match(dangerHtml, /data-level="danger"/);
});

test('ContextUsagePopover degrades cleanly to session-only totals without context sample', () => {
  const html = renderToStaticMarkup(
    createElement(ContextUsagePopover, {
      sessionUsage: { ...sessionUsage, estimateUsd: 0.004 },
    }),
  );
  assert.match(html, /272K/);
  assert.match(html, /&lt;\$0\.01/);
  assert.doesNotMatch(html, /<svg/);
});

test('ContextUsagePopover renders calibrated models-dev cost without tilde', () => {
  const html = renderToStaticMarkup(
    <ContextUsagePopover
      sample={{ context: makeContext({ usedTokens: 40_000 }), previous: false }}
      sessionUsage={{
        runCount: 2,
        inputTokens: 10_000,
        outputTokens: 2_000,
        cacheReadTokens: 100_000,
        cacheCreationTokens: 0,
        reasoningTokens: 600,
        totalTokens: 112_000,
        estimateUsd: 0.08,
        hasUnknownPricing: false,
        pricingSource: 'models-dev',
      }}
    />,
  );
  assert.match(html, />\$0\.08</);
  assert.doesNotMatch(html, /~\$0\.08/);
});

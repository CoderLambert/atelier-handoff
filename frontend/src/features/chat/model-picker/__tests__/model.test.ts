/**
 * @file 验证模型选择器的服务商分组、高置信度能力徽章派生、关键词搜索与使用频次排序。
 * @implementation 覆盖 DeepSeek、Gemini 与特化/预览模型的宁缺毋滥能力标注（不向未确认模型误贴推理/识图标签）、静态端点模型来源徽章及按频次置顶排序。
 * @updated 2026-12-25T15:05:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildProviderGroups,
  deriveModelCapabilityBadges,
  deriveModelRowMetrics,
  formatModelPricingBadge,
  filterAndSortModels,
  splitRecentAndOtherModels,
  type CatalogModelEntry,
} from '../model';

const sampleModels: CatalogModelEntry[] = [
  {
    id: 'deepseek:deepseek-flash',
    displayName: 'DeepSeek V4.1 Flash',
    source: 'provider',
    providerId: 'deepseek',
    provider: 'DeepSeek',
  },
  {
    id: 'deepseek:deepseek-v4-pro',
    displayName: 'DeepSeek V4 Pro',
    source: 'provider',
    providerId: 'deepseek',
    provider: 'DeepSeek',
  },
  {
    id: 'gemini:gemini-3.8-flash',
    displayName: 'Gemini 3.8 Flash',
    source: 'provider',
    providerId: 'gemini',
    provider: 'Google Gemini',
    capabilities: { contextWindow: 1_048_576 },
  },
  {
    id: 'gemini:gemini-robotics-er-2-preview',
    displayName: 'Gemini Robotics-ER 2 Preview',
    source: 'provider',
    providerId: 'gemini',
    provider: 'Google Gemini',
    capabilities: { contextWindow: 131_072 },
  },
  {
    id: 'openai:gpt-4o',
    displayName: 'GPT-4o',
    source: 'provider',
    providerId: 'openai',
    provider: 'OpenAI',
  },
];

test('buildProviderGroups groups models by provider with accurate counts', () => {
  const withShunt: CatalogModelEntry[] = [
    ...sampleModels,
    { id: 'deepseek-flash', provider: 'deepseek' },
    { id: 'gpt-6.1-sol', provider: 'chatgpt-plan' },
  ];
  const groups = buildProviderGroups(withShunt);
  assert.deepEqual(
    groups.map((group) => [group.id, group.label, group.count]),
    [
      ['provider:deepseek', 'deepseek', 2],
      ['provider:gemini', 'gemini', 2],
      ['provider:openai', 'openai', 1],
      ['shunt', 'Shunt', 2],
    ],
  );
});

test('deriveModelCapabilityBadges only emits high-confidence badges and never guesses on specialized previews', () => {
  const dsFlash = deriveModelCapabilityBadges(sampleModels[0]!);
  assert.deepEqual(
    dsFlash.map((badge) => badge.kind),
    ['reasoning', 'image'],
  );

  const dsPro = deriveModelCapabilityBadges(sampleModels[1]!);
  assert.deepEqual(
    dsPro.map((badge) => badge.kind),
    ['reasoning'],
  );

  const gemini3 = deriveModelCapabilityBadges(sampleModels[2]!);
  assert.deepEqual(
    gemini3.map((badge) => badge.kind),
    ['reasoning', 'image', 'context'],
  );

  // Specialized preview model must NOT get guessed reasoning/image/pdf/media badges; only API-declared 131K
  const robotics = deriveModelCapabilityBadges(sampleModels[3]!);
  assert.deepEqual(
    robotics.map((badge) => [badge.kind, badge.label]),
    [['context', '131K']],
  );

  const gpt4o = deriveModelCapabilityBadges(sampleModels[4]!);
  assert.deepEqual(
    gpt4o.map((badge) => badge.kind),
    ['image'],
  );

  const fromModelsDev = deriveModelCapabilityBadges({
    id: 'agent-plan:unknown-model',
    source: 'provider',
    providerId: 'agent-plan',
    discoveredFrom: 'models-dev',
  });
  assert.deepEqual(
    fromModelsDev.map((badge) => badge.kind),
    ['modelsDev'],
  );

  const fromStaticFallback = deriveModelCapabilityBadges({
    id: 'agent-plan:minimax-m4',
    source: 'provider',
    providerId: 'agent-plan',
    discoveredFrom: 'static',
  });
  assert.deepEqual(
    fromStaticFallback.map((badge) => badge.kind),
    ['staticFallback'],
  );
});

test('filterAndSortModels filters by provider and capability keyword and sorts by usage frequency', () => {
  const sortedAll = filterAndSortModels(sampleModels, {
    providerKey: 'all',
    query: '',
    usageCounts: {
      'gemini:gemini-3.8-flash': 12,
      'deepseek:deepseek-flash': 4,
    },
  });
  assert.deepEqual(
    sortedAll.slice(0, 2).map((item) => item.id),
    ['gemini:gemini-3.8-flash', 'deepseek:deepseek-flash'],
  );

  const visionOnly = filterAndSortModels(sampleModels, {
    providerKey: 'provider:deepseek',
    query: '识图',
    usageCounts: {},
  });
  assert.deepEqual(
    visionOnly.map((item) => item.id),
    ['deepseek:deepseek-flash'],
  );
});

test('formatModelPricingBadge and deriveModelCapabilityBadges format input/output per 1M rates cleanly', () => {
  assert.equal(formatModelPricingBadge(undefined), undefined);
  assert.equal(
    formatModelPricingBadge({
      inputPerMillionUsd: 1.5,
      outputPerMillionUsd: 7.5,
    }),
    '$1.50 / $7.50',
  );
  assert.equal(
    formatModelPricingBadge({ inputPerMillionUsd: 3, outputPerMillionUsd: 15 }),
    '$3 / $15',
  );
  assert.equal(
    formatModelPricingBadge({
      inputPerMillionUsd: 0.075,
      outputPerMillionUsd: 0.3,
    }),
    '$0.075 / $0.30',
  );

  const badges = deriveModelCapabilityBadges({
    id: 'google-gemini:gemini-4-helium',
    displayName: 'Gemini 4 Helium',
    source: 'provider',
    providerId: 'google-gemini',
    capabilities: {
      reasoning: true,
      contextWindow: 1_048_576,
      pricing: {
        inputPerMillionUsd: 1.5,
        outputPerMillionUsd: 7.5,
        cacheReadPerMillionUsd: 0.375,
      },
    },
  });
  const pricingBadge = badges.find((badge) => badge.kind === 'pricing');
  assert.ok(pricingBadge);
  assert.equal(pricingBadge.label, '$1.50 / $7.50');
  assert.match(pricingBadge.title ?? '', /1M/);
});

test('deriveModelRowMetrics extracts structured capability icons, pricing, cache read rate, and context', () => {
  const metrics = deriveModelRowMetrics({
    id: 'google-gemini:gemini-4-helium',
    displayName: 'Gemini 4 Helium',
    source: 'provider',
    providerId: 'google-gemini',
    capabilities: {
      reasoning: true,
      imageInput: true,
      inputModalities: { image: true, pdf: true, audio: true, video: true },
      contextWindow: 1_048_576,
      pricing: {
        inputPerMillionUsd: 1.5,
        outputPerMillionUsd: 7.5,
        cacheReadPerMillionUsd: 0.075,
      },
    },
  });
  assert.deepEqual(metrics, {
    reasoning: true,
    image: true,
    pdf: true,
    media: true,
    contextLabel: '1.0M',
    pricingLabel: '$1.50 / $7.50',
    cacheReadLabel: '$0.075',
    discoveredFrom: undefined,
  });

  const unpriced = deriveModelRowMetrics(sampleModels[3]!);
  assert.equal(unpriced.pricingLabel, undefined);
  assert.equal(unpriced.cacheReadLabel, undefined);
  assert.equal(unpriced.contextLabel, '131K');
});

test('splitRecentAndOtherModels separates recently used models only when browsing without search query', () => {
  const counts = { 'gemini:gemini-3.8-flash': 3 };
  const browsed = splitRecentAndOtherModels(sampleModels, counts, '');
  assert.equal(browsed.recent.length, 1);
  assert.equal(browsed.recent[0]?.id, 'gemini:gemini-3.8-flash');
  assert.equal(browsed.rest.length, sampleModels.length - 1);

  const searched = splitRecentAndOtherModels(sampleModels, counts, 'gemini');
  assert.equal(searched.recent.length, 0);
  assert.equal(searched.rest.length, sampleModels.length);
});

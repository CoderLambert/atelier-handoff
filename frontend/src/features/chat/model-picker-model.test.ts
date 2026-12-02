/**
 * @file 验证模型选择器的服务商分组、能力徽章派生、关键词搜索与使用频次排序。
 * @implementation 覆盖 DeepSeek、Gemini 与 GPT 模型的思考开关、多模态识图/PDF/音视频及上下文窗口徽章派生与按频次置顶排序。
 * @updated 2026-12-01T20:20:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildProviderGroups,
  deriveModelCapabilityBadges,
  filterAndSortModels,
  type CatalogModelEntry,
} from './model-picker-model';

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
  const groups = buildProviderGroups(sampleModels);
  assert.deepEqual(
    groups.map((group) => [group.id, group.count]),
    [
      ['deepseek', 2],
      ['gemini', 1],
      ['openai', 1],
    ],
  );
});

test('deriveModelCapabilityBadges reflects thinking toggle and multimodal capabilities accurately', () => {
  const dsFlash = deriveModelCapabilityBadges(sampleModels[0]!);
  assert.deepEqual(
    dsFlash.map((badge) => badge.kind),
    ['reasoning', 'thinkingToggle', 'image', 'context'],
  );

  const dsPro = deriveModelCapabilityBadges(sampleModels[1]!);
  assert.deepEqual(
    dsPro.map((badge) => badge.kind),
    ['reasoning', 'thinkingToggle', 'context'],
  );

  const gemini3 = deriveModelCapabilityBadges(sampleModels[2]!);
  assert.deepEqual(
    gemini3.map((badge) => badge.kind),
    ['reasoning', 'image', 'pdf', 'media', 'context'],
  );

  const gpt4o = deriveModelCapabilityBadges(sampleModels[3]!);
  assert.deepEqual(
    gpt4o.map((badge) => badge.kind),
    ['image', 'pdf'],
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
    providerKey: 'deepseek',
    query: '识图',
    usageCounts: {},
  });
  assert.deepEqual(
    visionOnly.map((item) => item.id),
    ['deepseek:deepseek-flash'],
  );
});

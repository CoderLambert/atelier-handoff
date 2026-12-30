/**
 * @file 测试内置精选 MCP 目录的完整性、过滤排序及传输配置格式化。
 * @implementation 校验 6 类精选条目坐标唯一性、中英文简介、关键词/分类匹配、GitHub 链接判定与兼容优先排序。
 * @updated 2026-12-09T01:28:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MCP_CURATED_CATALOG,
  MCP_MARKET_CATEGORIES,
  filterCuratedMcpCatalog,
  isGithubMcpUrl,
  sortMcpPreviewEntries,
} from '@shared/extensions/mcp-catalog';
import { formatMcpTransportSpec } from '../market-model';

test('curated MCP catalog covers all 6 categories with unique official registry sources', () => {
  assert.ok(MCP_CURATED_CATALOG.length >= 20);
  const ids = new Set<string>();
  const categories = new Set<string>();
  for (const item of MCP_CURATED_CATALOG) {
    assert.ok(!ids.has(item.id), `duplicate id: ${item.id}`);
    ids.add(item.id);
    categories.add(item.category);
    assert.equal(item.source, `registry:=${item.id}`);
    assert.ok(item.summaryZh.trim().length > 0);
    assert.ok(item.summaryEn.trim().length > 0);
    assert.ok(item.tags.length > 0);
  }
  for (const category of MCP_MARKET_CATEGORIES) {
    assert.ok(categories.has(category), `missing category: ${category}`);
  }
});

test('filterCuratedMcpCatalog filters by category, Chinese/English keywords, and tags', () => {
  const browserItems = filterCuratedMcpCatalog('', 'browser-automation');
  assert.ok(browserItems.length >= 2);
  assert.ok(browserItems.every((item) => item.category === 'browser-automation'));

  const context7 = filterCuratedMcpCatalog('context7', '');
  assert.equal(context7[0]?.id, 'io.github.upstash/context7');

  const chineseSearch = filterCuratedMcpCatalog('数据库', '');
  assert.ok(chineseSearch.some((item) => item.id === 'com.supabase/mcp'));
  assert.ok(
    chineseSearch.some((item) => item.id === 'io.github.arifulislamat/database-mcp-sqlite'),
  );
});

test('isGithubMcpUrl recognizes GitHub HTTPS links and rejects plain queries', () => {
  assert.equal(isGithubMcpUrl('https://github.com/org/repo/blob/main/.mcp.json'), true);
  assert.equal(isGithubMcpUrl('https://raw.githubusercontent.com/org/repo/main/server.json'), true);
  assert.equal(isGithubMcpUrl('context7'), false);
  assert.equal(isGithubMcpUrl('http://github.com/org/repo'), false);
});

test('sortMcpPreviewEntries prioritizes compatible entries before unsupported ones', () => {
  const sorted = sortMcpPreviewEntries([
    { location: 'registry:=a', key: 'a', name: 'a', description: '', kind: 'mcp', issue: 'bad' },
    { location: 'registry:=b', key: 'b', name: 'b', description: '', kind: 'mcp' },
    { location: 'registry:=c', key: 'c', name: 'c', description: '', kind: 'mcp', issue: 'bad' },
    { location: 'registry:=d', key: 'd', name: 'd', description: '', kind: 'mcp' },
  ]);
  assert.deepEqual(
    sorted.map((item) => item.key),
    ['b', 'd', 'a', 'c'],
  );
});

test('formatMcpTransportSpec formats HTTP and stdio transports cleanly', () => {
  assert.deepEqual(
    formatMcpTransportSpec({
      type: 'http',
      url: 'https://mcp.notion.com/mcp',
      tokenEnv: 'NOTION_TOKEN',
    }),
    {
      mode: 'http',
      endpoint: 'https://mcp.notion.com/mcp',
      envNames: ['NOTION_TOKEN'],
    },
  );
  assert.deepEqual(
    formatMcpTransportSpec({
      type: 'stdio',
      command: '/usr/bin/npx',
      args: ['--yes', '@playwright/mcp@0.0.86'],
      envNames: [],
    }),
    {
      mode: 'stdio',
      endpoint: 'npx --yes @playwright/mcp@0.0.86',
      envNames: [],
    },
  );
});

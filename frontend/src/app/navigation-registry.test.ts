/**
 * @file 验证侧栏导航注册表的分组筛选与启用开关行为。
 * @implementation 确保默认注册表仅暴露已启用的常驻主导航，且扩展新场景时可按 section 与 enabled 正确过滤。
 * @updated 2026-12-02T02:40:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bot } from 'lucide-react';
import {
  getEnabledSidebarNavItems,
  sidebarNavRegistry,
  type SidebarNavItem,
} from './navigation-registry';

test('default sidebar navigation registry exposes persistent primary views in order', () => {
  const items = getEnabledSidebarNavItems('primary');
  assert.deepEqual(
    items.map((item) => item.id),
    ['chat', 'extensions', 'agents', 'schedules'],
  );
  assert.equal(
    items.every((item) => item.enabled),
    true,
  );
});

test('getEnabledSidebarNavItems filters out disabled entries and respects section', () => {
  const custom: readonly SidebarNavItem[] = [
    ...sidebarNavRegistry,
    {
      id: 'settings',
      section: 'system',
      labelKey: 'links.agents',
      Icon: Bot,
      enabled: true,
    },
    {
      id: 'runs',
      section: 'primary',
      labelKey: 'links.schedules',
      Icon: Bot,
      enabled: false,
    },
  ];
  assert.deepEqual(
    getEnabledSidebarNavItems('primary', custom).map((item) => item.id),
    ['chat', 'extensions', 'agents', 'schedules'],
  );
  assert.deepEqual(
    getEnabledSidebarNavItems('system', custom).map((item) => item.id),
    ['settings'],
  );
});

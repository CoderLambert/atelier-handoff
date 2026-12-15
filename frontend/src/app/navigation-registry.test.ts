/**
 * @file 验证全局一级导航注册表的双分组筛选与启用开关行为。
 * @implementation 确保默认注册表按 workspace（工作场景）与 manage（工作台能力）正确分组，包含工单入口并过滤禁用项。
 * @updated 2026-12-14T21:46:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bot } from 'lucide-react';
import {
  getEnabledSidebarNavItems,
  sidebarNavRegistry,
  type SidebarNavItem,
} from './navigation-registry';

test('default navigation registry separates workspace scenes and manage tools', () => {
  assert.deepEqual(
    getEnabledSidebarNavItems('workspace').map((item) => item.id),
    ['chat', 'tickets'],
  );
  assert.deepEqual(
    getEnabledSidebarNavItems('manage').map((item) => item.id),
    ['extensions', 'agents', 'schedules'],
  );
});

test('getEnabledSidebarNavItems filters out disabled entries across sections', () => {
  const custom: readonly SidebarNavItem[] = [
    ...sidebarNavRegistry,
    {
      id: 'runs',
      section: 'workspace',
      labelKey: 'links.chat',
      Icon: Bot,
      enabled: false,
      badge: 3,
    },
  ];
  assert.deepEqual(
    getEnabledSidebarNavItems('workspace', custom).map((item) => item.id),
    ['chat', 'tickets'],
  );
});

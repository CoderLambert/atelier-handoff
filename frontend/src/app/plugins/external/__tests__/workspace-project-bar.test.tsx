/**
 * @file 验证工作区级外部插件宿主项目切换栏的解析逻辑与静态渲染状态。
 * @implementation 使用 node:test 与 renderToStaticMarkup 校验默认项目解析、自定义 Select 控件及跨项目 AI 同步提示。
 * @updated 2026-12-29T09:08:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Project } from '@shared/types';
import {
  resolveWorkspacePluginProjectId,
  WorkspacePluginProjectBar,
} from '../workspace-project-bar';

const SAMPLE_PROJECTS: readonly Project[] = [
  {
    id: 'proj-alpha',
    name: 'atelier-handoff',
    path: '/workspace/atelier-handoff',
    branch: 'main',
    available: true,
    createdAt: '2026-12-01T00:00:00Z',
  },
  {
    id: 'proj-beta',
    name: 'docs-portal',
    path: '/workspace/docs-portal',
    branch: 'main',
    available: true,
    createdAt: '2026-12-02T00:00:00Z',
  },
];

test('resolveWorkspacePluginProjectId prefers valid override, then activeProjectId, then first project', () => {
  assert.equal(resolveWorkspacePluginProjectId(SAMPLE_PROJECTS, 'proj-alpha', null), 'proj-alpha');
  assert.equal(
    resolveWorkspacePluginProjectId(SAMPLE_PROJECTS, 'proj-alpha', 'proj-beta'),
    'proj-beta',
  );
  assert.equal(
    resolveWorkspacePluginProjectId(SAMPLE_PROJECTS, 'proj-alpha', 'proj-deleted'),
    'proj-alpha',
  );
  assert.equal(resolveWorkspacePluginProjectId(SAMPLE_PROJECTS, undefined, null), 'proj-alpha');
  assert.equal(resolveWorkspacePluginProjectId([], 'proj-alpha', null), 'proj-alpha');
});

test('WorkspacePluginProjectBar renders shared Select trigger without native select and hides mismatch when synced', () => {
  const html = renderToStaticMarkup(
    createElement(WorkspacePluginProjectBar, {
      pluginName: 'Todo Kanban',
      projects: SAMPLE_PROJECTS,
      selectedProjectId: 'proj-alpha',
      activeProjectId: 'proj-alpha',
      onSelectProject: () => {},
      onFollowActiveProject: () => {},
    }),
  );

  assert.match(html, /role="combobox"/);
  assert.match(html, /data-slot="select-trigger"/);
  assert.match(html, /Todo Kanban/);
  assert.doesNotMatch(html, /data-sync-mismatch="true"/);
});

test('WorkspacePluginProjectBar shows AI sync mismatch cue and follow button when viewing another project', () => {
  const html = renderToStaticMarkup(
    createElement(WorkspacePluginProjectBar, {
      pluginName: 'Todo Kanban',
      projects: SAMPLE_PROJECTS,
      selectedProjectId: 'proj-beta',
      activeProjectId: 'proj-alpha',
      onSelectProject: () => {},
      onFollowActiveProject: () => {},
    }),
  );

  assert.match(html, /data-sync-mismatch="true"/);
  assert.match(html, /atelier-handoff/);
  assert.match(html, /data-follow-active-project="true"/);
});

/**
 * @file 验证分屏 Git 偏好、工作树锁定及临时收起。
 * @implementation 用浏览器驱动宿主面板适配器，核对实际开关、持久化偏好与实例身份。
 * @updated 2027-01-01T16:50:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';

const gridFixture = (savedTree = true) => `
  import React, {useState} from 'react';
  import {createRoot} from 'react-dom/client';
  import {useGridGit} from '@/app/workspace/session-grid/tools/use-grid-git';

  const projects = {A: {id: 'A', available: true}, B: {id: 'B', available: true}};
  const pane = {id: 'pane', kind: 'pane', tabs: [], active: null};
  const split = {id: 'split', kind: 'split', first: pane, second: pane};
  const initial = {
    A: {open: true, target: ${savedTree ? "{projectId: 'A', worktreeId: 'A-linked'}" : 'null'}},
    B: {open: true, target: null},
  };
  function Fixture() {
    const [focus, setFocus] = useState('A');
    const [width, setWidth] = useState(1366);
    const [collapsed, setCollapsed] = useState(false);
    const [preferences, setPreferences] = useState(initial);
    const [board, setBoard] = useState();
    const [root, setRoot] = useState(split);

    function openGit(project, _tab, _fileTarget, _commit, worktree) {
      setCollapsed(false);
      setBoard({selectionId: crypto.randomUUID(), project, tree: worktree});
    }
    const short = useGridGit({
      gitBoard: board,
      rightCollapsed: collapsed,
      activePanel: board ? 'git' : undefined,
      canDock: width >= 1120,
      fullWindow: width < 1120,
      gitBusy: false,
      openGit,
      collapseRight: () => setCollapsed(true),
      toggleRight: () => setCollapsed(value => !value),
    }, projects[focus], {projectId: focus, git: preferences[focus], root}, true, width,
    (git) => setPreferences(current => ({...current, [focus]: git})));

    return <>
      <button onClick={() => setFocus('B')}>Chat B</button>
      <button onClick={() => openGit(projects.B)}>Git B</button>
      <button onClick={() => setBoard(current => ({...current, tree: 'B-linked'}))}>Select B linked</button>
      <button onClick={() => setCollapsed(current=>!current)}>Toggle Git</button>
      <button onClick={() => setWidth(1050)}>Narrow</button>
      <button onClick={() => setWidth(1366)}>Wide</button>
      <button onClick={() => setWidth(1920)}>Full desktop</button>
      <button onClick={() => short(true)}>Too little conversation space</button>
      <button onClick={() => short(false)}>Now enough conversation space</button>
      <button onClick={() => setRoot(pane)}>Single pane</button>
      <output id="board" data-instance={board?.selectionId} data-collapsed={collapsed}>
        {board ? board.project.id + ':' + (board.tree ?? board.project.id) : 'none'}
      </output>
      <output id="preferences">{JSON.stringify(preferences)}</output>
    </>;
  }
  createRoot(document.getElementById('app')).render(<Fixture />);
`;

test('restores the explicit worktree and keeps it when the focused chat changes projects', async ({
  page,
  mountBundle,
}) => {
  const mounted = await mountBundle({ entryCode: gridFixture() });
  const board = page.locator('#board');
  const preferences = page.locator('#preferences');
  await expect(board).toHaveText('A:A-linked');
  const original = await board.getAttribute('data-instance');
  await page.getByRole('button', { name: 'Chat B' }).click();
  await expect(board).toHaveText('A:A-linked');
  expect(await board.getAttribute('data-instance')).toBe(original);
  await page.getByRole('button', { name: 'Git B' }).click();
  await expect(board).toHaveText('B:B');
  const replacement = await board.getAttribute('data-instance');
  expect(replacement).not.toBe(original);
  await page.getByRole('button', { name: 'Select B linked' }).click();
  await expect(preferences).toContainText('"worktreeId":"B-linked"');
  expect(await board.getAttribute('data-instance')).toBe(replacement);
  expect(mounted.pageErrors).toEqual([]);
});

test('keeps temporary space restrictions out of the Git preference and preserves board identity', async ({
  page,
  mountBundle,
}) => {
  const mounted = await mountBundle({ entryCode: gridFixture() });
  const board = page.locator('#board');
  const preferences = page.locator('#preferences');
  await expect(board).toHaveText('A:A-linked');
  const original = await board.getAttribute('data-instance');
  await page.getByRole('button', { name: 'Narrow' }).click();
  await expect(board).toHaveAttribute('data-collapsed', 'true');
  await expect(preferences).toContainText('"A":{"open":true');
  await page.getByRole('button', { name: 'Wide' }).click();
  await expect(board).toHaveAttribute('data-collapsed', 'false');

  await page.getByRole('button', { name: 'Too little conversation space' }).click();
  await expect(board).toHaveAttribute('data-collapsed', 'true');
  await page.getByRole('button', { name: 'Now enough conversation space' }).click();
  await expect(board).toHaveAttribute('data-collapsed', 'true');
  await page.getByRole('button', { name: 'Single pane' }).click();
  await expect(board).toHaveAttribute('data-collapsed', 'false');

  await page.getByRole('button', { name: 'Toggle Git' }).click();
  await expect(preferences).toContainText('"A":{"open":false');
  await page.getByRole('button', { name: 'Narrow' }).click();
  await page.getByRole('button', { name: 'Wide' }).click();
  await expect(board).toHaveAttribute('data-collapsed', 'true');
  expect(await board.getAttribute('data-instance')).toBe(original);
  expect(mounted.pageErrors).toEqual([]);
});

test('starts implicit Git only when the desktop can keep its navigation visible', async ({
  page,
  mountBundle,
}) => {
  const mounted = await mountBundle({ entryCode: gridFixture(false) });
  const board = page.locator('#board');
  const preferences = page.locator('#preferences');
  await expect(board).toHaveText('none');
  await page.getByRole('button', { name: 'Full desktop' }).click();
  await expect(board).toHaveText('A:A');
  await expect(preferences).toContainText('"A":{"open":true,"target":null}');
  expect(mounted.pageErrors).toEqual([]);
});

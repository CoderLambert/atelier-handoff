/**
 * @file 验证会话顶栏入口的生命周期与作用域。
 * @implementation 隔离两个宿主和一个独立会话，验证插件状态保留、用量菜单重建与离开页面时的清理。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import { mountComponentBundle } from '#e2e/drivers/component-bundle.js';

test('session controls preserve plugin state and isolate detached popovers', async ({ page }) => {
  const fixture = await mountComponentBundle(page, {
    bodyHtml: '<div id="app"></div>',
    entryCode: `
    import React, {useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {SessionControlsProvider,SessionControlSlot, SessionControlOutlet} from '@components/session-controls/session-control-slot';
    function Counter({name}) {
      const [n,setN]=useState(0);
      return <button onClick={()=>setN(n+1)}>{name} {n}</button>;
    }
    function Workspace({name}) {
      const [open,toggle]=useState(false);
      return <main aria-label={name}>
        <SessionControlsProvider enabled docked={false}>
          <button onClick={()=>toggle(!open)}>Show</button>
          {open && <><SessionControlOutlet name="plugins"/><SessionControlOutlet name="usage"/></>}
          <SessionControlSlot name="plugins"><Counter name="Plugin"/></SessionControlSlot>
          <SessionControlSlot name="usage"><Counter name="Usage"/></SessionControlSlot>
        </SessionControlsProvider>
      </main>
    }
    createRoot(document.getElementById('app')).render(<>
      <Workspace name="A" /><Workspace name="B" />
      <SessionControlSlot name="usage"><Counter name="Inline"/></SessionControlSlot>
    </>);
    `,
  });
  try {
    const a = page.getByRole('main', { name: 'A' });
    const b = page.getByRole('main', { name: 'B' });
    await expect(page.getByText('Inline 0')).toBeVisible();
    await a.getByText('Show').click();
    await a.getByText('Plugin 0').click();
    await a.getByText('Usage 0').click();
    await a.getByText('Show').click();
    await expect(a.getByRole('button')).toHaveCount(1);
    await b.getByText('Show').click();
    await expect(b.getByText('Plugin 0')).toBeVisible();
    await a.getByText('Show').click();
    await expect(a.getByText('Plugin 1')).toBeVisible();
    await expect(a.getByText('Usage 0')).toBeVisible();
    await expect(a.getByRole('button')).toHaveCount(3);
    expect(fixture.pageErrors).toEqual([]);
  } finally {
    await fixture.close();
  }
});

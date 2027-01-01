/**
 * @file 验证 Codex 输入栏快捷菜单的设置、焦点和窄栏布局。
 * @implementation 使用 Chromium 夹具验证当前运行快照、权限确认、模型能力与引擎创建入口。
 * @updated 2027-01-01T22:32:00+08:00
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT } from '#e2e/drivers/component-bundle.js';
import { readResolvedCss } from '@/test-utils/read-resolved-css';

const models = [
  { model: 'gpt-5.4', efforts: ['high', 'max'], defaultEffort: 'max' },
  { model: 'gpt-alt', efforts: ['minimal', 'low'], defaultEffort: 'low' },
];
const entry = {
  engine: 'codex',
  available: true,
  nativePolicy: 'codex',
  models: models.map(({ model }) => model),
  codexModels: models,
  approvalModes: ['readonly', 'approval'],
  capabilities: { resume: true, steer: true, approvals: true, mcp: [] },
  tools: [],
};

const entryCode = `
  import React, {useState} from 'react';
  import {createRoot} from 'react-dom/client';
  import {ArrowUp, Mic} from 'lucide-react';
  import {Button} from '@components/ui/button';
  import {ComposerStopButton} from '@features/chat/composer/stop-button';
  import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
  import {TooltipProvider} from '@components/ui/tooltip';
  import {uiI18n} from '@/i18n';
  import {EnginePicker} from '@features/chat/composer/engine-picker/engine-picker';
  const entry=${JSON.stringify(entry)};
  const client=new QueryClient();
  const snapshot={project:{id:'p'}, session:{id:'current',engine:'codex'},messages:[],permissions:[]};
  const run={sessionId:'current', id:'run', status:'running', config:{model:'gpt-5.4',codexEffort:'high',codexAccess:'auto'}};
  function Fixture(){
    const [draft, setDraft]=useState({
      mode:'readonly',text:'unsent draft',model:'gpt-5.4',codexEffort:'high',contextPaths:[],attachmentIds:[]
    });
    const [verified,setVerified]=useState(false);
    window.ready=()=>setVerified(true);
    window.narrow=()=>{
      document.documentElement.dataset.theme='midnight';
      document.querySelector('.chat-composer').style.width='320px';
      return uiI18n.changeLanguage('en');
    };
    return <div className="chat-composer composer" style={{width:'720px',position:'absolute',left:'28px',bottom:'24px'}}>
      <div className="composer-box"><div className="composer-toolbar">
        <div className="composer-toolbar-right"><div className="composer-selection-controls">
          <EnginePicker snapshot={snapshot} draft={draft} getDraft={()=>draft} newSession={false}
            quickEntry={verified?entry:undefined} defaultModel="gpt-5.4" onDraftChange={setDraft}
            preferencesDisabled={false} busy={true} onOpenSession={()=>{}} run={run}/>
        </div><ComposerStopButton run={run} onStop={()=>{}}/>
        <Button size="icon-xs" className="composer-voice-button" aria-label="Voice"><Mic/></Button>
        <Button size="icon" className="composer-send-button shrink-0" aria-label="Send"><ArrowUp/></Button>
        </div>
      </div></div>
      <output hidden>{JSON.stringify(draft)}</output>
    </div>;
  }
  document.documentElement.dataset.theme='classic';
  await uiI18n.changeLanguage('zh');
  createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={client}><TooltipProvider><Fixture/></TooltipProvider></QueryClientProvider>
  );
`;

test('Codex quick menus isolate draft settings from running work and preserve access and engine confirmation', async ({
  page,
  mountBundle,
}, testInfo) => {
  let creates = 0;
  await page.route('**/api/bootstrap**', (route) =>
    route.fulfill({ json: { csrfToken: 'fixture' } }),
  );
  await page.route('**/api/interop/engines?*', (route) => {
    const url = new URL(route.request().url());
    return route.fulfill({
      json: {
        engines: [
          entry,
          { ...entry, engine: 'pi', nativePolicy: 'read_only', models: ['pi/model'] },
        ],
        ...(url.searchParams.has('sessionId')
          ? {
              target: {
                sessionId: 'current',
                scope: { kind: 'workspace', projectId: 'p' },
                generation: 0,
                engine: 'codex',
              },
            }
          : {}),
      },
    });
  });
  await page.route('**/api/interop/sessions', (route) => {
    creates++;
    return route.fulfill({ status: 500, json: {} });
  });
  const css = process.env.ATELIER_SELECTOR_CSS
    ? readFileSync(process.env.ATELIER_SELECTOR_CSS, 'utf8')
    : ['styles.css', 'features/chat/chat.css']
        .map((file) => readResolvedCss(join(FRONTEND_ROOT, 'src', file)))
        .concat('.fixed{position:fixed}.inset-0{inset:0}')
        .join('\n');
  await page.setViewportSize({ width: 1280, height: 800 });
  await mountBundle({ entryCode, headHtml: '<style>' + css + '</style>' });
  const model = page.getByRole('button', { name: /^模型 · / });
  const effort = page.getByRole('button', { name: /^推理强度 · / });
  const access = page.getByRole('button', { name: /^Codex 权限 · / });
  const engine = page.getByRole('button', { name: '引擎 · Codex' });
  const draft = page.locator('output');
  await expect(model).toBeDisabled();
  await page.evaluate('window.ready()');
  await expect(model).toBeEnabled();
  await model.press('Enter');
  await expect(page.getByRole('menuitemradio', { name: 'gpt-5.4' })).toBeChecked();
  await expect(page.getByText('当前运行 · gpt-5.4 · 高 · 自动')).toBeVisible();
  await expect(page.getByText('下次提交', { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('classic-model.png') });
  await page.getByRole('menuitemradio', { name: 'gpt-alt' }).click();
  await expect(model).toBeFocused();
  await expect(effort).toHaveAccessibleName('推理强度 · 模型默认');
  await effort.click();
  await expect(page.getByRole('menuitemradio', { name: '高', exact: true })).toHaveCount(0);
  await page.getByRole('menuitemradio', { name: '极低' }).click();
  await expect(draft).toContainText('"codexEffort":"minimal"');
  await access.press('Enter');
  await page.getByRole('menuitemradio', { name: '完全访问' }).press('Enter');
  const confirm = page.getByRole('dialog', { name: /启用完全访问权限/ });
  await expect(confirm).toBeVisible();
  await expect(confirm.getByText(/关闭 Codex 沙箱和原生审批/)).toBeVisible();
  await confirm.getByRole('button', { name: '取消', exact: true }).click();
  await expect(access).toBeFocused();
  await expect(access).toHaveAccessibleName('Codex 权限 · 只读');
  await access.click();
  await page.getByRole('menuitemradio', { name: '自动', exact: true }).click();
  await page.getByRole('button', { name: '确认启用' }).click();
  await expect(draft).toContainText('"codexAccess":"auto"');
  await expect(draft).toContainText('"mode":"edit"');
  await engine.press('Enter');
  await expect(page.getByRole('menuitemradio', { name: 'Codex' })).toBeChecked();
  await page.getByRole('menuitemradio', { name: 'Pi', exact: true }).press('Enter');
  await expect(page.getByRole('tab', { name: '新建会话' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('radio', { name: 'Pi', exact: true })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(engine).toBeFocused();
  await expect(draft).toContainText('"text":"unsent draft"');
  expect(creates).toBe(0);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate('window.narrow()');
  const bar = page.locator('.composer-toolbar');
  const settings = [
    page.getByRole('button', { name: 'Engine · Codex' }),
    page.getByRole('button', { name: 'Model · gpt-alt' }),
    page.getByRole('button', { name: 'Reasoning effort · Minimal' }),
    page.getByRole('button', { name: 'Codex access · Auto' }),
    page.getByRole('button', { name: 'Session engine and collaboration · Codex' }),
  ] as const;
  for (const setting of settings) await expect(setting).toBeInViewport();
  await expect.poll(() => bar.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  await settings[2].press('Enter');
  await expect(page.getByText('Current run · gpt-5.4 · High · Auto')).toBeVisible();
  await expect(page.getByRole('menuitemradio', { name: 'Minimal' })).toBeChecked();
  await page.screenshot({ path: testInfo.outputPath('midnight-narrow.png') });
  await page.keyboard.press('Escape');
  await expect(settings[2]).toBeFocused();
  await settings[4].press('Enter');
  await expect(page.getByRole('tab', { name: 'Current session' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

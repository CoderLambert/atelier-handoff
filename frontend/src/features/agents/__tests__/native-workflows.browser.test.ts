/**
 * @file 在真实 Chromium 中验证原生角色创建、Diff 审查与片段草稿回填。
 * @implementation 真实组件和 QueryClient 配合本地 HTTP 夹具，检查双主题与中英文、确认前不提交、并发编辑及迟到结果。
 * @updated 2027-01-02T02:12:00+08:00
 */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT, readJsonBody, sendJsonResponse } from '#e2e/drivers/component-bundle.js';

function latch() {
  let release: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, resolve: release };
}

const entryCode = `
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@components/ui/tooltip';
import { NativeCatalog } from '@features/agents/native-catalog';
import { NativeDraftDialog } from '@features/agents/native-draft-dialog';
import { DiffReview } from '@features/git/files/diff-review';
import { SnippetGeneration } from '@features/snippet-studio/snippet-generation';
import { uiI18n } from '@/i18n';
const pack={languages:['typescript']};
const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
function App(){
  const [open,setOpen]=useState(true);
  const [diff,setDiff]=useState('diff --git a/a.ts b/a.ts\\n--- a/a.ts\\n+++ b/a.ts\\n@@ -1 +1 @@\\n-a\\n+b');
  const [snippet,setSnippet]=useState({prefix:'demo',body:['before']});
  return <main style={{maxWidth:720,margin:'40px auto'}}>
    {open && <NativeDraftDialog projectId="p" projectName="Demo" onClose={()=>setOpen(false)} onSaved={()=>{}}/>}
    <NativeCatalog projectId="p" onSaved={()=>{}} search="" query={{data:{complete:true,issues:[],items:[{
      id:'a'.repeat(64),version:'b'.repeat(64),source:'project_file',autoEligible:true,invocation:'manual',name:'reviewer',description:'Audit',location:'.claude/agents/reviewer.md',tools:['Read']
    }]}}}/>
    <DiffReview projectId="p" diff={diff} refreshing={false}/>
    <button type="button" onClick={()=>setDiff('changed')}>Change diff</button>
    <SnippetGeneration projectId="p" baseline="v1" pack={pack} snippet={snippet} onAccept={setSnippet}/>
    <button type="button" onClick={()=>setSnippet({...snippet,body:['manual edit']})}>Edit body</button>
    <output id="local-body">{snippet.body.join('\\n')}</output>
  </main>;
}
uiI18n.changeLanguage(document.documentElement.lang).then(()=>createRoot(document.getElementById('app')).render(<QueryClientProvider client={client}><TooltipProvider><App/></TooltipProvider></QueryClientProvider>));`;

function styles() {
  const assets = process.env.ATELIER_TEST_BUILT_CSS;
  const files = assets
    ? readdirSync(assets)
        .filter((file) => /^(index|agents)-.*\.css$/.test(file))
        .map((file) => resolve(assets, file))
    : ['styles/tokens.css', 'styles/themes.css', 'features/agents/agents.css'].map((file) =>
        resolve(FRONTEND_ROOT, 'src', file),
      );
  if (!files.length) throw new Error('Missing browser test CSS');
  return files.map((file) => readFileSync(file, 'utf8')).join('\n');
}
for (const [locale, theme, width, height] of [
  ['en', 'classic', 1280, 800],
  ['zh-CN', 'midnight', 1440, 900],
] as const) {
  test(`agent draft to business previews ${locale} ${theme}`, async ({
    page,
    mountBundle,
  }, info) => {
    await page.setViewportSize({ width, height });
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    const requests: string[] = [];
    let startedOnce = false;
    const started = latch();
    const release = latch();
    const returned = latch();
    const markdown =
      '---\nname: reviewer\ndescription: Audit\ntools: Read\n---\nCheck compatibility.\n';
    const managed: unknown[] = [];
    let saved = markdown;
    const target = '.claude/agents/reviewer.md';
    await mountBundle({
      entryCode,
      htmlLang: locale,
      format: 'iife',
      useSharedVendor: false,
      headHtml: `<link rel="icon" href="data:,"><style>${styles()}</style><script>document.documentElement.dataset.theme='${theme}'</script>`,
      async onRequest(req, res, url) {
        if (url.pathname === '/api/bootstrap')
          return sendJsonResponse(res, 200, { csrfToken: 'test', sessions: [] });
        if (!url.pathname.startsWith('/api/')) {
          res.writeHead(204);
          res.end();
          return;
        }
        const body = await readJsonBody(req);
        requests.push(url.pathname);
        if (url.pathname.endsWith('/auto')) {
          if (body.confirmed !== true || body.enabled !== true || body.version !== 'b'.repeat(64))
            return sendJsonResponse(res, 409, {});
          return sendJsonResponse(res, 200, { enabled: true });
        }
        if (url.pathname.endsWith('/manage')) {
          managed.push(body.action);
          if (body.action === 'read')
            return sendJsonResponse(res, 200, {
              markdown: saved,
              version: 'c'.repeat(64),
              withdrawal: saved !== markdown ? 'restore' : 'none',
            });
          if (body.confirmed !== true || body.version !== 'c'.repeat(64))
            return sendJsonResponse(res, 409, {});
          saved = typeof body.markdown === 'string' ? body.markdown : markdown;
          return sendJsonResponse(res, 200, { markdown: saved });
        }
        if (url.pathname.endsWith('/preview'))
          return sendJsonResponse(res, 200, {
            previewOnly: true,
            conflictsChecked: true,
            name: 'reviewer',
            target,
            tools: ['Read'],
            warnings: [],
            markdown,
            digest: 'a'.repeat(64),
            confirmationId: '0e418748-d0e8-4164-89f4-b7ce8fa45b57',
          });
        if (url.pathname.endsWith('/apply') && body.confirmed === true)
          return sendJsonResponse(res, 200, { saved: true, target, reloaded: true });
        if (body.operationId === 'generate-snippet' && !startedOnce) {
          startedOnce = true;
          started.resolve();
          await release.promise;
          if (!res.destroyed)
            sendJsonResponse(res, 200, {
              operationId: body.operationId,
              objectVersion: body.objectVersion,
              output: { code: 'stale' },
            });
          returned.resolve();
          return;
        }
        if (url.pathname.endsWith('/invoke'))
          return sendJsonResponse(res, 200, {
            operationId: body.operationId,
            objectVersion: body.objectVersion,
            output:
              body.operationId === 'review-diff'
                ? {
                    summary: 'Checked patch',
                    findings: [{ path: 'a.ts', line: 1, message: 'Inspect change', evidence: 'b' }],
                  }
                : { code: 'const result = 42;' },
          });
        return sendJsonResponse(res, 404, {});
      },
    });
    const button = (name: RegExp) => page.getByRole('button', { name });
    const dialog = page.getByRole('dialog');
    await page.locator('#native-name').fill('reviewer');
    await page.locator('#native-description').fill('Audit');
    await page.locator('#native-instructions').fill('Check compatibility.');
    await expect(page.locator('#native-instructions')).toBeFocused();
    await button(/^(Preview|预览)$/).click();
    await expect(dialog.locator('pre')).toContainText('Check compatibility.');
    expect(requests).toEqual(['/api/projects/p/subagents/preview']);
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath(`draft-${theme}.png`) });
    await button(/Confirm project save|确认保存到项目/).click();
    await expect(dialog).toHaveCount(0);
    expect(requests.filter((s) => s.endsWith('/apply'))).toHaveLength(1);
    await page.locator('summary').click();
    const autoName = /Allow automatic delegation|允许自动委派/;
    await button(autoName).click();
    await expect(dialog).toContainText('Read');
    expect(requests.filter((p) => p.endsWith('/auto'))).toHaveLength(0);
    await dialog.getByRole('button', { name: autoName }).click();
    await expect(dialog).toHaveCount(0);
    expect(requests.filter((p) => p.endsWith('/auto'))).toHaveLength(1);
    await button(/^(Edit description|编辑描述)$/).click();
    await dialog.getByRole('textbox').fill('Updated');
    expect(managed).toEqual(['read']);
    await button(/Confirm description change|确认修改描述/).click();
    await expect(dialog).toHaveCount(0);
    expect(saved).toBe(markdown.replace('Audit', 'Updated'));
    await button(/^(Withdraw|撤回)$/).click();
    await expect(dialog).toContainText(/restore the file|恢复本次编辑前的文件/);
    await button(/Confirm withdrawal|确认撤回/).click();
    await expect(dialog).toHaveCount(0);
    expect(saved).toBe(markdown);
    expect(managed).toEqual(['read', 'update', 'read', 'withdraw']);
    await button(/Review this diff|审查此 Diff/).click();
    await expect(page.getByText('a.ts:1')).toBeVisible();
    await button(/Change diff/).click();
    await expect(page.getByText('a.ts:1')).toHaveCount(0);
    await button(/AI snippet preview|AI 片段预览/).click();
    await page.getByRole('textbox').fill('Generate constant');
    await button(/Generate preview|生成预览/).click();
    const use = button(/Replace draft body|替换草稿正文/);
    await started.promise;
    try {
      await button(/Edit body/).click();
      await expect(
        page
          .locator('section')
          .filter({ has: page.getByRole('textbox') })
          .getByRole('alert'),
      ).toBeVisible();
    } finally {
      release.resolve();
    }
    await returned.promise;
    await expect(use).toHaveCount(0);
    await expect(page.locator('#local-body')).toHaveText('manual edit');
    await button(/Generate preview|生成预览/).click();
    await expect(use).toBeVisible();
    await expect(page.locator('#local-body')).toHaveText('manual edit');
    await use.click();
    await expect(page.locator('#local-body')).toHaveText('const result = 42;');
    expect(requests.filter((s) => s.endsWith('/invoke'))).toHaveLength(3);
    expect(errors).toEqual([]);
  });
}

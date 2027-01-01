/**
 * @file 验证 Codex 时间线的原生工具、审批关联与按需回执。
 * @implementation 使用双主题和双语对话夹具验证命令及多文件补丁，折叠卡片不得读取详情。
 * @updated 2027-01-01T20:20:25+08:00
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '#e2e/component-fixtures.js';
import { FRONTEND_ROOT, mountComponentBundle } from '#e2e/drivers/component-bundle.js';
import { readResolvedCss } from '@/test-utils/read-resolved-css';

const scope = {
  sessionId: 'session',
  projectId: 'project',
  instanceId: 'instance',
  generation: 'generation',
};
const entryCode = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
  import { TooltipProvider } from '@components/ui/tooltip';
  import { Conversation } from '@features/chat/conversation';
  import { bindTranscriptTool } from '@/use-query/sessions/transcript-receipt';
  import { uiI18n } from '@/i18n';
  const scope=${JSON.stringify(scope)};
  const at = new Date().toISOString();
  const base = {sessionId:scope.sessionId,runId:'run'};
  const tools=['commandExecution','fileChange','mcpToolCall','webSearch'].map((name,index)=>{
    const tool={...base,id:name,name,startedAt:at,endedAt:at,output:'',status:'succeeded',
      inputSummary:JSON.stringify({native:'codex',summary:''}),transcriptOrder:index+2};
    if(name==='mcpToolCall'){tool.status='awaiting_permission';tool.endedAt=null;}
    return bindTranscriptTool(tool,scope,{...tool,id:'entry-'+index,toolCallId:tool.id,kind:'tool',
      label:tool.inputSummary,position:index+1,revision:2,hasDetails:true,presentation:'standard'});
  });
  const snapshot={
    cursor:0,project:{id:'project',name:'fixture',path:'/fixture',available:true,createdAt:at,branch:''},
    session:{id:'session',projectId:'project',title:'Codex',engine:'codex',status:'active',sdkSessionId:null,
      createdAt:at,updatedAt:at,draft:{text:'',mode:'readonly',contextPaths:[],attachmentIds:[],extensionSelections:[]}},
    messages:[{...base,role:'user',id:'begin',text:'Review changes',createdAt:at,transcriptOrder:1}],
    runs:[{...base,id:'run',projectId:'project',prompt:'Review changes',status:'running',mode:'readonly',
      createdAt:at,startedAt:at,endedAt:null,reason:null,error:null,retryOf:null,contextPaths:[],attachmentIds:[],
      plan:[],usage:null,config:{gateway:'',model:'fixture',maxTurns:1,timeoutMs:1000},transcript:{version:1,notices:[]}}],
    tools,permissions:[{...base,id:'review',toolCallId:'mcpToolCall',kind:'mcp',path:null,command:'read_project',
      before:null,after:null,diff:'',baseFingerprint:null,version:'1',status:'pending',createdAt:at,
      expiresAt:'2099-01-01T00:00:00Z',reason:'Review MCP request'}],
    events:[],attachments:[],artifacts:[],subagents:[]
  };
  const client=new QueryClient();
  window.setLocale=(lang)=>uiI18n.changeLanguage(lang);
  createRoot(document.getElementById('app')).render(
    <QueryClientProvider client={client}><TooltipProvider>
      <Conversation snapshot={snapshot} submitting={false} onRetry={()=>{}} onTrace={()=>{}}/>
    </TooltipProvider></QueryClientProvider>
  );
`;

test('Codex transcript links only the matching approval and loads native tool receipts on demand', async ({
  page,
}) => {
  const requests: string[] = [];
  const query = 'sample '.repeat(120) + 'search end';
  const envelope = JSON.stringify({ native: 'codex', summary: query });
  await page.route('**/api/sessions/session/transcript/content/**', (route) =>
    route.fulfill({
      json: {
        version: 1,
        scope,
        contentId: 'input',
        revision: 2,
        utf16Length: envelope.length,
        offset: 0,
        text: envelope,
        nextOffset: null,
      },
    }),
  );
  await page.route('**/api/sessions/session/transcript/tool-calls/**', async (route) => {
    const toolCallId = new URL(route.request().url()).pathname.split('/').at(-1) ?? '';
    requests.push(toolCallId);
    const shell = toolCallId === 'commandExecution';
    const summary = shell ? 'printf hello' : 'src/main.ts, src/new.ts';
    const output = shell
      ? 'hello\nexit code 0'
      : '--- src/main.ts\n+++ src/main.ts\n@@ -1 +1 @@\n-oldValue\n+newValue\n--- /dev/null\n+++ src/new.ts\n@@ -0,0 +1 @@\n+helloWorld\n';
    await route.fulfill({
      json: {
        version: 1,
        scope,
        toolCallId,
        revision: 2,
        sections:
          toolCallId === 'webSearch'
            ? [
                {
                  kind: 'input',
                  content: {
                    format: 'reference',
                    contentId: 'input',
                    revision: 2,
                    utf16Length: envelope.length,
                    preview: envelope.slice(0, 128),
                  },
                },
              ]
            : [
                {
                  kind: 'input',
                  content: { format: 'inline', text: JSON.stringify({ native: 'codex', summary }) },
                },
                { kind: 'output', content: { format: 'inline', text: output } },
              ],
      },
    });
  });
  const css = process.env.ATELIER_TOOLS_CSS
    ? readFileSync(process.env.ATELIER_TOOLS_CSS, 'utf8')
    : ['styles.css', 'features/chat/chat.css']
        .map((file) => readResolvedCss(join(FRONTEND_ROOT, 'src', file)))
        .join('\n');
  await page.setViewportSize({ width: 1280, height: 1280 });
  const mounted = await mountComponentBundle(page, {
    entryCode,
    headHtml: '<style>' + css + '</style>',
    bodyHtml: '<div id="app" style="display:flex;flex-direction:column;height:100dvh"></div>',
  });
  try {
    const shell = page.locator('[data-tool-id="commandExecution"]');
    const changes = page.locator('[data-tool-id="fileChange"]');
    await expect(page.locator('.chat-approval')).toHaveCount(1);
    await expect(
      page.locator(
        '[data-transcript-kind="tool"]:has([data-tool-id="mcpToolCall"]) .chat-approval',
      ),
    ).toContainText('read_project');
    await expect(shell).not.toContainText('native');
    expect(requests).toEqual([]);
    await shell.locator('summary').click();
    await expect(shell).toContainText('printf hello');
    await expect(shell).toContainText('exit code 0');
    await changes.locator('summary').click();
    await expect(changes.locator('table')).toHaveCount(2);
    await expect(changes.locator('table').nth(1)).toContainText('helloWorld');
    for (const [theme, locale, label, split] of [
      ['classic', 'zh', 'Codex 文件变更', '分栏视图'],
      ['midnight', 'en', 'Codex file changes', 'Split'],
    ] as const) {
      await page.evaluate(
        ([theme, locale]) => {
          document.documentElement.dataset.theme = theme;
          return Reflect.get(window, 'setLocale')(locale);
        },
        [theme, locale],
      );
      await expect(changes.locator('.tool-detail__name')).toHaveText(label);
      const toggle = changes.getByRole('button', { name: split }).first();
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      if (process.env.ATELIER_TOOLS_EVIDENCE)
        await page.screenshot({ path: join(process.env.ATELIER_TOOLS_EVIDENCE, theme + '.png') });
    }
    await changes.locator('.tool-detail__raw summary').click();
    await expect(changes.locator('pre')).toContainText(['src/main.ts', '--- /dev/null']);
    const search = page.locator('[data-tool-id="webSearch"]');
    await search.locator('summary').click();
    await search.getByRole('button', { name: 'Read full content' }).click();
    await expect(search.locator('pre')).toHaveText(query);
    expect(requests).toEqual(['commandExecution', 'fileChange', 'webSearch']);
    expect(mounted.pageErrors).toEqual([]);
  } finally {
    await mounted.close();
  }
});

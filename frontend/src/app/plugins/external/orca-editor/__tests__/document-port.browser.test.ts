/**
 * @file Exercises the Orca document channel in a real opaque Chromium frame.
 * @implementation Checks asynchronous flush, revision replacement, read-only sessions and cleanup through the same injected runtime used by installed packages.
 * @updated 2027-01-01T13:00:00+08:00
 */
import { expect, test } from '#e2e/component-fixtures.js';
import { ORCA_EDITOR_FRAME_SCRIPT } from '@shared/plugins/orca-editor-frame';

test('flushes pending codec work and follows document replacement and access changes', async ({
  page,
  mountBundle,
}) => {
  await mountBundle({
    bodyHtml:
      '<iframe sandbox="allow-scripts"></iframe><button id="flush">Flush</button><button id="replace">Replace</button><button id="dispose">Dispose</button><output></output>',
    entryCode: `
      import {bindEditorDocument} from '@/app/plugins/external/orca-editor/document-port';
      const frame=document.querySelector('iframe'), output=document.querySelector('output');
      let base64Content=btoa('A');
      let readOnly=false;
      const port=bindEditorDocument({frame,token:'document-test',reportError:(message)=>output.textContent=message,current:()=>({
        base64Content,fileName:'a.png', filePath:'a.png',projectId:'test',rawUrl:null,
        replaceBinaryDraft:readOnly?undefined:(expected,next)=>{
          if(expected!==base64Content) return false;
          base64Content=next;
          return true;
        }
      })});
      frame.src='/document.html#document-test';
      document.querySelector('#flush').onclick=async()=>{output.textContent=String(await port.flush())+' '+atob(base64Content)};
      document.querySelector('#replace').onclick=()=>{readOnly=true;base64Content=btoa('C');port.syncDocument()};
      document.querySelector('#dispose').onclick=()=>port.dispose();
    `,
    onRequest: (_req, res, url) => {
      if (url.pathname !== '/document.html') {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html' }).end(
        '<script>' +
          ORCA_EDITOR_FRAME_SCRIPT +
          '</script>' +
          `<output></output><script>
        const show = value => document.querySelector('output').textContent=value;
        orca.document.session({decode:c=>new TextDecoder().decode(c.bytes),encode:v=>({kind:'bytes',bytes:new TextEncoder().encode(v).buffer})}).then(session=>{
          show(session.value);
          orca.on('editor.flush',async()=>{
            await new Promise(resolve=>setTimeout(resolve,15));
            if(!session.readOnly) session.change('B');
            await session.flush();
          });
          session.onReplace(value=>show(value+' '+session.readOnly));
        });
      </script>`,
      );
    },
  });
  const documentValue = page.frameLocator('iframe').locator('output');
  await expect(documentValue).toHaveText('A');
  await page.getByRole('button', { name: 'Flush' }).click();
  await expect(page.locator('output')).toHaveText('true B');
  await page.getByRole('button', { name: 'Replace' }).click();
  await expect(documentValue).toHaveText('C true');
  await page.getByRole('button', { name: 'Flush' }).click();
  await expect(page.locator('output')).toHaveText('true C');
  await page.getByRole('button', { name: 'Dispose' }).click();
  await page.getByRole('button', { name: 'Flush' }).click();
  await expect(page.locator('output')).toHaveText('false C');
});

/**
 * @file Emits a reproducible integrity and browser interaction test beside a generated Orca package.
 * @implementation Loads only the generated document in an opaque iframe, aborts networking and asserts the recorded UI changes.
 * @updated 2027-01-01T03:07:32+08:00
 */
export const verificationTest = `/**
 * @file Verify an Orca package from its generated report.
 * @implementation Tests package hashes, zero grants and isolated browser interactions.
 * @updated 2027-01-01T03:07:32+08:00
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(join(process.cwd(),'package.json'));
const {chromium}=require('playwright-core');
const root=import.meta.dirname;
const report=JSON.parse(await readFile(join(root,'report.json'),'utf8'));
test('reviewed generated files and isolated interaction',async()=>{
 assert.equal(report.status,'generated');
 for(const {path,sha256} of report.files){
  const bytes=await readFile(join(root,'package',path));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),sha256);
 }
 const manifest=JSON.parse(await readFile(join(root,'package','atelier-plugin.json'),'utf8'));
 assert.equal(manifest.trustLevel,'sandboxed');
 assert.deepEqual(manifest.permissions,[]);
 assert.equal(manifest.serverEntry,undefined);
 if(!report.actions.length)return;
 const browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext({serviceWorkers:'block'});
  const outbound=[];
  await context.route('**/*',route=>{outbound.push(route.request().url());return route.abort()});
  const page=await context.newPage();
  await page.setContent('<iframe sandbox="allow-scripts"></iframe>');
  const html=await readFile(join(root,'package',manifest.uiEntry),'utf8');
  await page.locator('iframe').evaluate((frame,doc)=>{frame.srcdoc=doc},html);
  const frame=page.frameLocator('iframe');
  for(const action of report.actions){
   assert.notEqual(await frame.locator('#'+action.target).textContent(),action.text);
   await frame.locator('#'+action.click).click({timeout:12000});
   assert.equal(await frame.locator('#'+action.target).textContent(),action.text);
  }
  assert.deepEqual(outbound,[]);
 }finally{await browser.close()}
});\n`;

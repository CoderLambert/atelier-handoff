/**
 * @file Validates explicit review recipes for a pinned offline interactive panel.
 * @implementation Recipes contain only identity, hashes and visibility checks. Structural checks reject external resources, host APIs and active embedding before isolated browser verification.
 * @updated 2027-01-01T03:07:32+08:00
 */
import { createHash } from 'node:crypto';
import { parse, serialize, type DefaultTreeAdapterMap } from 'parse5';
import { parse as parseScript } from '@babel/parser';
import * as t from '@babel/types';
import { z } from 'zod';
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,80}$/u);
export const reviewedRecipeSchema = z.strictObject({
  version: z.literal(1),
  mode: z.literal('reviewed-offline-html'),
  source: z.string().max(2048),
  pluginId: z.string().min(1).max(128),
  pluginVersion: z.string().min(1).max(80),
  entry: z.string().max(200),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  actions: z
    .array(z.strictObject({ click: id, target: id, text: z.string().min(1).max(1024) }))
    .min(1)
    .max(24),
});
export type ReviewedRecipe = z.infer<typeof reviewedRecipeSchema>;
const allowedTags = new Set(
  'html body head title meta style script main header footer section p div h1 h2 h3 h4 details summary label input output textarea button strong span ul ol li pre code table thead tbody tr td th noscript svg path rect'.split(
    ' ',
  ),
);
const safeAttrs = new Set(
  'lang dir id class role type for hidden readonly tabindex rows maxlength inputmode placeholder autocomplete autocapitalize spellcheck charset name content http-equiv viewBox viewbox d rx height width fill stroke stroke-width stroke-linecap'.split(
    ' ',
  ),
);
const blockedNames = new Set(
  'atelier atelierDesktop postMessage addEventPort MessageChannel MessagePort fetch XMLHttpRequest WebSocket EventSource WebTransport Worker SharedWorker ServiceWorker navigator sendBeacon location history parent top frames opener frameElement globalThis self process require importScripts eval Function Reflect Proxy constructor __proto__ prototype localStorage indexedDB caches cookie innerHTML outerHTML insertAdjacentHTML documentURI URL createObjectURL openWindow createElementNS WebAssembly'.split(
    ' ',
  ),
);
function inspectScript(value: string) {
  const syntax = parseScript(value, { sourceType: 'script' });
  const probes = new Set<t.Node>();
  t.traverseFast(syntax, (node) => {
    if (
      t.isUnaryExpression(node, { operator: '!' }) &&
      t.isMemberExpression(node.argument) &&
      !node.argument.computed &&
      t.isIdentifier(node.argument.object, { name: 'window' }) &&
      t.isIdentifier(node.argument.property, { name: 'orca' })
    )
      probes.add(node.argument);
  });
  t.traverseFast(syntax, (node) => {
    if (
      t.isImportExpression(node) ||
      t.isWithStatement(node) ||
      t.isThisExpression(node) ||
      t.isMetaProperty(node) ||
      (t.isNewExpression(node) && !t.isIdentifier(node.callee))
    )
      throw new Error('custom_javascript');
    if (t.isIdentifier(node) && blockedNames.has(node.name))
      throw new Error('restricted_browser_api');
    if (
      t.isMemberExpression(node) &&
      t.isIdentifier(node.object, { name: 'window' }) &&
      !probes.has(node)
    )
      throw new Error('restricted_browser_api');
    if (
      t.isMemberExpression(node) &&
      t.isIdentifier(node.object, { name: 'document' }) &&
      (node.computed ||
        !t.isIdentifier(node.property) ||
        !['getElementById', 'createElement', 'documentElement', 'querySelector'].includes(
          node.property.name,
        ))
    )
      throw new Error('restricted_browser_api');
    if (t.isStringLiteral(node) && blockedNames.has(node.value))
      throw new Error('restricted_browser_api');
  });
}
export function reviewedPanel(
  recipe: ReviewedRecipe,
  source: { url: string; pluginId: string; pluginVersion: string; entry: string; html: string },
) {
  const { html } = source;
  if (
    recipe.source !== source.url ||
    recipe.pluginId !== source.pluginId ||
    recipe.pluginVersion !== source.pluginVersion ||
    recipe.entry !== source.entry ||
    recipe.sha256 !== createHash('sha256').update(html).digest('hex')
  )
    throw new Error('review_mismatch');
  const doc = parse(html),
    stack: DefaultTreeAdapterMap['node'][] = [doc],
    ids = new Set<string>();
  let scriptCount = 0;
  while (stack.length) {
    const node = stack.pop();
    if (!node) continue;
    if ('tagName' in node) {
      if (!allowedTags.has(node.tagName)) throw new Error('custom_markup');
      if (
        node.tagName === 'meta' &&
        node.attrs.some(
          (a) => a.name === 'http-equiv' && a.value.toLowerCase() !== 'content-security-policy',
        )
      )
        throw new Error('custom_markup');
      for (const a of node.attrs) {
        if (
          a.namespace ||
          !(safeAttrs.has(a.name) || /^aria-[a-z-]+$/u.test(a.name)) ||
          /url\(|javascript:/iu.test(a.value)
        )
          throw new Error('custom_markup');
        if (a.name === 'id') {
          if (ids.has(a.value)) throw new Error('ambiguous_control');
          ids.add(a.value);
        }
      }
      const content = node.childNodes.map((n) => ('value' in n ? n.value : '')).join('');
      if (node.tagName === 'script') {
        if (node.attrs.length || ++scriptCount !== 1) throw new Error('external_script');
        inspectScript(content);
      }
      if (node.tagName === 'style' && /@import|url\s*\(|image-set\s*\(/iu.test(content))
        throw new Error('external_style');
    }
    if ('childNodes' in node) stack.push(...node.childNodes);
  }
  if (scriptCount !== 1 || !recipe.actions.every((a) => ids.has(a.click) && ids.has(a.target)))
    throw new Error('unresolved_control');
  return { html: serialize(doc), actions: recipe.actions };
}

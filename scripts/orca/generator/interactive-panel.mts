/**
 * @file Projects reviewed offline panels and simple DOM interactions into isolated Atelier pages.
 * @implementation Validates explicit review recipes and compiles a small literal event grammar without executing upstream JavaScript.
 * @updated 2027-01-01T03:07:32+08:00
 */
import { createHash } from 'node:crypto';
import {
  parse,
  serialize,
  defaultTreeAdapter,
  html as htmlNamespace,
  type DefaultTreeAdapterMap,
} from 'parse5';
import { parse as parseScript } from '@babel/parser';
import * as t from '@babel/types';
import { z } from 'zod';
import { spec, readJson, readText } from '#server/modules/plugins/orca/conversion/input.js';
import { reviewedPanel, type ReviewedRecipe } from './reviewed-recipe.mjs';
import { externalPluginManifestSchema } from '#shared/plugins/external-manifest.js';

const controls = z.array(z.object({ entry: z.string(), ui: z.literal('html') })).length(1);
const digest = (html: string) => createHash('sha256').update(html).digest('hex');
const tags = new Set(
  'html head body title main section div p h1 h2 h3 span button strong output label script'.split(
    ' ',
  ),
);
const idPattern = /^[A-Za-z][A-Za-z0-9_-]{0,80}$/u;
function byId(node: t.Node | undefined | null) {
  if (
    !t.isCallExpression(node) ||
    !t.isMemberExpression(node.callee) ||
    node.callee.computed ||
    !t.isIdentifier(node.callee.object, { name: 'document' }) ||
    !t.isIdentifier(node.callee.property, { name: 'getElementById' })
  )
    return;
  const [id] = node.arguments;
  if (node.arguments.length === 1 && t.isStringLiteral(id) && idPattern.test(id.value))
    return id.value;
}
function compileClicks(script: string, ids: Set<string>) {
  const program = parseScript(script, { sourceType: 'script' }).program;
  return program.body.map((stmt) => {
    if (!t.isExpressionStatement(stmt) || !t.isCallExpression(stmt.expression))
      throw new Error('custom_javascript');
    const { callee, arguments: args } = stmt.expression;
    if (
      !t.isMemberExpression(callee) ||
      callee.computed ||
      !t.isIdentifier(callee.property, { name: 'addEventListener' })
    )
      throw new Error('custom_javascript');
    const click = byId(callee.object);
    const [event, fn] = args;
    if (
      args.length !== 2 ||
      !t.isStringLiteral(event, { value: 'click' }) ||
      !t.isArrowFunctionExpression(fn) ||
      fn.params.length ||
      fn.async
    )
      throw new Error('custom_javascript');
    const first =
      t.isBlockStatement(fn.body) && fn.body.body.length === 1 ? fn.body.body[0] : fn.body;
    const assignment = t.isExpressionStatement(first) ? first.expression : first;
    if (
      !t.isAssignmentExpression(assignment, { operator: '=' }) ||
      !t.isMemberExpression(assignment.left) ||
      assignment.left.computed ||
      !t.isIdentifier(assignment.left.property, { name: 'textContent' }) ||
      !t.isStringLiteral(assignment.right)
    )
      throw new Error('custom_javascript');
    const target = byId(assignment.left.object);
    if (
      !click ||
      !target ||
      !ids.has(click) ||
      !ids.has(target) ||
      assignment.right.value.length > 1024
    )
      throw new Error('unresolved_control');
    return { click, target, text: assignment.right.value };
  });
}
function literalPanel(html: string) {
  const doc = parse(html);
  const todo: DefaultTreeAdapterMap['node'][] = [doc];
  const ids = new Set<string>(),
    scripts: string[] = [];
  while (todo.length) {
    const node = todo.pop();
    if (!node) continue;
    if ('tagName' in node) {
      if (node.namespaceURI !== 'http://www.w3.org/1999/xhtml' || !tags.has(node.tagName))
        throw new Error('custom_markup');
      if (node.tagName === 'script') {
        if (node.attrs.length) throw new Error('external_script');
        scripts.push(node.childNodes.map((n) => ('value' in n ? n.value : '')).join(''));
        const parent = node.parentNode;
        if (parent) parent.childNodes = parent.childNodes.filter((n) => n !== node);
        continue;
      }
      for (const { name, value } of node.attrs) {
        if (!['lang', 'class', 'id', 'role', 'aria-label', 'type'].includes(name))
          throw new Error('custom_markup');
        if (name === 'id') {
          if (!idPattern.test(value) || ids.has(value)) throw new Error('invalid_id');
          ids.add(value);
        }
      }
    }
    if ('childNodes' in node) todo.push(...node.childNodes);
  }
  if (scripts.length !== 1 || !scripts[0]) throw new Error('missing_interaction');
  const actions = compileClicks(scripts[0], ids);
  if (!actions.length || actions.length > 64) throw new Error('missing_interaction');
  const code =
    'const actions=' +
    JSON.stringify(actions).replaceAll('<', '\\u003c') +
    ';for(const a of actions)document.getElementById(a.click).addEventListener("click",()=>{document.getElementById(a.target).textContent=a.text});';
  return {
    html: serialize(doc).replace('</body>', '<script>' + code + '</script></body>'),
    actions,
  };
}
export function interactivePanel(
  files: ReadonlyMap<string, Buffer>,
  url: string,
  recipe?: ReviewedRecipe,
) {
  const m = spec.parse(readJson(files, 'orca-plugin.json', 131072));
  if (m.execution !== 'sandboxed-ui' || Object.keys(m.contributes).join(',') !== 'panels')
    throw new Error('requires_custom_adapter');
  const panel = controls.parse(m.contributes.panels)[0];
  if (!panel) throw new Error('missing_panel');
  const upstream = readText(files, panel.entry, 1024 * 1024);
  const converted = recipe
    ? reviewedPanel(recipe, {
        url,
        pluginId: m.id,
        pluginVersion: m.version,
        entry: panel.entry,
        html: upstream,
      })
    : literalPanel(upstream);
  const parsed = parse(converted.html);
  const root = parsed.childNodes.find((n) => 'tagName' in n && n.tagName === 'html');
  const head =
    root && 'childNodes' in root
      ? root.childNodes.find((n) => 'tagName' in n && n.tagName === 'head')
      : undefined;
  if (!head || !('tagName' in head)) throw new Error('missing_document_head');
  const nodes: DefaultTreeAdapterMap['node'][] = [parsed];
  const scripts: string[] = [];
  while (nodes.length) {
    const node = nodes.pop();
    if (!node) continue;
    if ('tagName' in node && node.tagName === 'script')
      scripts.push(node.childNodes.map((c) => ('value' in c ? c.value : '')).join(''));
    if ('childNodes' in node) nodes.push(...node.childNodes);
  }
  if (scripts.length !== 1 || !scripts[0]) throw new Error('missing_interaction');
  const scriptHash = createHash('sha256').update(scripts[0]).digest('base64');
  const policy =
    "default-src 'none'; script-src 'sha256-" +
    scriptHash +
    "'; style-src 'unsafe-inline'; connect-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'";
  const meta = defaultTreeAdapter.createElement('meta', htmlNamespace.NS.HTML, [
    { name: 'http-equiv', value: 'Content-Security-Policy' },
    { name: 'content', value: policy },
  ]);
  const first = head.childNodes[0];
  if (first) defaultTreeAdapter.insertBefore(head, meta, first);
  else defaultTreeAdapter.appendChild(head, meta);
  const html = serialize(parsed);
  const id =
    'orca-generated.' +
    m.id
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, '-')
      .slice(0, 48)
      .replace(/^-+|-+$/gu, '') +
    '-' +
    digest(url).slice(0, 16);
  const manifest = externalPluginManifestSchema.parse({
    id,
    name: m.name,
    version: m.version,
    description: m.description?.slice(0, 400) || m.name,
    apiVersion: 1,
    trustLevel: 'sandboxed',
    permissions: [],
    contributes: { rail: { group: 'tools' }, panel: { scope: 'workspace' } },
  });
  return {
    manifest,
    actions: converted.actions,
    contents: [
      { path: 'atelier-plugin.json', bytes: Buffer.from(JSON.stringify(manifest, null, 2)) },
      { path: manifest.uiEntry, bytes: Buffer.from(html) },
    ],
    recipe: recipe ? 'reviewed-offline-html' : 'literal-dom-actions',
  };
}

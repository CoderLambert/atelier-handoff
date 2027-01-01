/**
 * @file Follows package-local runtime entry points and HTML scripts without loading modules.
 * @implementation Parses HTML locations and traverses reachable static imports using bounded file, byte and syntax-node budgets.
 * @updated 2027-01-01T03:05:03+08:00
 */
import { isBuiltin } from 'node:module';
import { posix } from 'node:path';
import { parse, type DefaultTreeAdapterTypes } from 'parse5';
import { Evidence } from './evidence.js';
import { inspectSource } from './source-ast.js';
type HtmlNode = DefaultTreeAdapterTypes.Node;
const extensions = ['', '.js', '.ts', '.tsx', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.json'];
const sourceMax = 2 * 1024 * 1024;
export function scanSources(
  files: ReadonlyMap<string, Buffer>,
  entries: string[],
  evidence: Evidence,
) {
  const queue: string[] = [],
    scheduled = new Set<string>();
  const budget = { nodes: 550_000, bytes: 8 * 1024 * 1024 };
  function queuePath(raw: string, base: string, line: number, entry: boolean) {
    const path = raw.split(/[?#]/u, 1)[0] ?? '';
    const normalized = posix.normalize(posix.join(posix.dirname(base), path));
    if (
      !path ||
      path.includes('\\') ||
      /^[a-z]+:|^\//iu.test(path) ||
      normalized === '..' ||
      normalized.startsWith('../')
    ) {
      evidence.uncertain('unresolved_import', base, line, 'resource:external');
      return;
    }
    const candidates = [
      normalized,
      ...extensions.slice(1).map((ext) => normalized + ext),
      ...extensions.slice(1).map((ext) => normalized + '/index' + ext),
    ];
    if (/\.[cm]?js$/iu.test(normalized))
      candidates.push(normalized.replace(/\.([cm]?)js$/iu, '.$1ts'));
    const found = candidates.find((p) => files.has(p));
    if (!found) {
      evidence.uncertain(
        entry ? 'missing_entry' : 'unresolved_import',
        base,
        line,
        'source:' + normalized.slice(0, 240),
      );
      return;
    }
    if (scheduled.has(found)) return;
    if (scheduled.size >= 192) {
      evidence.uncertain('scan_limit', base, line, 'source:scan-limit');
      return;
    }
    scheduled.add(found);
    queue.push(found);
  }
  function inspect(file: string, source: string, line: number) {
    if (budget.nodes <= 0) return;
    try {
      inspectSource({
        file,
        source,
        line,
        evidence,
        budget,
        dependency: (spec, at) => {
          if (spec.startsWith('.')) {
            queuePath(spec, file, at, false);
            return;
          }
          if (spec === 'orca' || spec.startsWith('orca/')) {
            if (spec === 'orca/components') evidence.add('sdk:components', 'missing', file, at);
            else if (!['orca', 'orca/worker', 'orca/host'].includes(spec))
              evidence.uncertain('external_dependency', file, at, 'package:' + spec);
            return;
          }
          if (isBuiltin(spec) || spec.startsWith('node:')) {
            evidence.add('node:' + spec.replace(/^node:/u, ''), 'missing', file, at);
            return;
          }
          evidence.uncertain('external_dependency', file, at, 'package:' + spec.slice(0, 180));
        },
      });
    } catch {
      evidence.uncertain('parse_failed', file, line, 'source:parse');
    }
  }
  function html(file: string, source: string) {
    const nodes: HtmlNode[] = [parse(source, { sourceCodeLocationInfo: true })];
    while (nodes.length) {
      const n = nodes.pop();
      if (!n) break;
      if (--budget.nodes < 0) {
        evidence.uncertain('scan_limit', file, 1, 'source:scan-limit');
        return;
      }
      if ('childNodes' in n)
        for (let i = n.childNodes.length - 1; i >= 0; i--) {
          const child = n.childNodes[i];
          if (child) nodes.push(child);
        }
      if (!('tagName' in n)) continue;
      const at = n.sourceCodeLocation?.startLine ?? 1;
      for (const attr of n.attrs) {
        if (attr.name.startsWith('on') && attr.value.trim())
          evidence.uncertain('dynamic_method', file, at, 'html:inline-event');
        if (
          ['href', 'src', 'action'].includes(attr.name) &&
          /^(?:https?:|\/\/|javascript:)/iu.test(attr.value)
        ) {
          evidence.add('browser:external-resource', 'missing', file, at);
          evidence.warnings.add('unsupported_browser_api');
        }
      }
      if (n.tagName !== 'script') continue;
      const type = n.attrs.find((a) => a.name === 'type')?.value.toLowerCase();
      if (type && !['module', 'application/javascript', 'text/javascript'].includes(type)) {
        if (type === 'importmap')
          evidence.uncertain('unresolved_import', file, at, 'html:importmap');
        continue;
      }
      const src = n.attrs.find((a) => a.name === 'src')?.value;
      if (src) {
        queuePath(src, file, at, false);
        continue;
      }
      for (const child of n.childNodes)
        if ('value' in child) inspect(file, child.value, child.sourceCodeLocation?.startLine ?? at);
    }
  }
  for (const entry of entries) queuePath(entry, 'orca-plugin.json', 1, true);
  for (let i = 0; i < queue.length; i++) {
    const file = queue[i];
    if (!file) continue;
    const bytes = files.get(file);
    if (!bytes) continue;
    if (/\.(?:json|css|woff2?|svg|png|webp|gif|jpe?g)$/iu.test(file)) continue;
    if (bytes.length > sourceMax || bytes.length > budget.bytes || budget.nodes <= 0) {
      evidence.uncertain('scan_limit', file, 1, 'source:scan-limit');
      continue;
    }
    budget.bytes -= bytes.length;
    const text = bytes.toString('utf8');
    if (/\.html?$/iu.test(file)) {
      try {
        html(file, text);
      } catch {
        evidence.uncertain('parse_failed', file, 1, 'source:parse');
      }
    } else if (/\.[cm]?[jt]sx?$/iu.test(file)) inspect(file, text, 1);
    else evidence.uncertain('unresolved_import', file, 1, 'source:unsupported-format');
  }
}

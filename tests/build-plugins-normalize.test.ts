/**
 * @file 验证插件 bundle 产物模块路径注释的跨环境规范化行为。
 * @覆盖 docs/decisions/2026-12-23-plugin-bundle-path-canonicalization.md：基准外依赖注释截断到
 *  首个 node_modules/ 段，仓库内路径与代码内容逐字保留。
 * @updated 2026-12-23T00:00:00+08:00
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalizeBundleModuleComments } from '../scripts/build-plugins-normalize.mjs';

test('traversal node_modules comments are truncated to the first node_modules segment', () => {
  assert.equal(
    canonicalizeBundleModuleComments(
      '// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/createLucideIcon.mjs\n',
    ),
    '// node_modules/lucide-react/dist/esm/createLucideIcon.mjs\n',
  );
  assert.equal(
    canonicalizeBundleModuleComments('// ../repo-copy/node_modules/ws/lib/buffer-util.js\n'),
    '// node_modules/ws/lib/buffer-util.js\n',
  );
  assert.equal(
    canonicalizeBundleModuleComments(
      '// ../../node_modules/.pnpm/ws@8.0.0/node_modules/ws/lib/constants.js\n',
    ),
    '// node_modules/.pnpm/ws@8.0.0/node_modules/ws/lib/constants.js\n',
  );
});

test('in-repo comments and banners are preserved verbatim', () => {
  const text = [
    '// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.',
    '// node_modules/lucide-react/dist/esm/x.mjs',
    '// examples/plugins/code-explorer-ide/src/client/index.tsx',
    '// ../examples/plugins/code-explorer-ide/src/client/styles.css',
    'var toKebabCase = (string) => string?.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();',
  ].join('\n');
  assert.equal(canonicalizeBundleModuleComments(text), text);
});

test('code lines with inline path-like strings are never rewritten', () => {
  const text = 'const p = "// ../node_modules/should-not-change.mjs";';
  assert.equal(canonicalizeBundleModuleComments(text), text);
});

test('multiple external dep comments in one bundle are all normalized', () => {
  const input = [
    'var a = 1;',
    '// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/a.mjs',
    'var b = 2;',
    '// ../../vendor/node_modules/react-dom/client.mjs',
    'var c = 3;',
  ].join('\n');
  assert.equal(
    canonicalizeBundleModuleComments(input),
    [
      'var a = 1;',
      '// node_modules/lucide-react/dist/esm/a.mjs',
      'var b = 2;',
      '// node_modules/react-dom/client.mjs',
      'var c = 3;',
    ].join('\n'),
  );
});

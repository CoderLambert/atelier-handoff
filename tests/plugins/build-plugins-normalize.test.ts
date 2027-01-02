/**
 * @file 验证插件 bundle 产物模块路径注释、esbuild __commonJS 路径键与换行符的跨环境规范化行为。
 * @implementation 覆盖 docs/decisions/2026-12-23-plugin-bundle-path-canonicalization.md 与 Wave 2 T05：基准外依赖注释与 __commonJS/__esm 路径属性键截断到首个 node_modules/ 段，CRLF 统一为 LF，仓库内路径与代码字符串逐字保留。
 * @updated 2026-12-27T04:26:00-06:00
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalizeBundleModuleComments } from '../../scripts/build-plugins-normalize.mjs';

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

test('esbuild __commonJS and __esm traversal node_modules property keys are canonicalized', () => {
  const input = [
    'var require_identity = __commonJS({',
    '  "../../../tmp/atelier-deps/node_modules/yaml/dist/nodes/identity.js"(exports) {',
    '    "use strict";',
    '  }',
    '});',
    'var require_ws = __commonJS({',
    '  "../../vendor/node_modules/ws/lib/constants.js"(exports, module) {',
    '    module.exports = {};',
    '  }',
    '});',
    'var init_esm = __esm({',
    '  "../../node_modules/.pnpm/yaml@2.8.3/node_modules/yaml/dist/index.js"() {',
    '    return;',
    '  }',
    '});',
  ].join('\n');

  const expected = [
    'var require_identity = __commonJS({',
    '  "node_modules/yaml/dist/nodes/identity.js"(exports) {',
    '    "use strict";',
    '  }',
    '});',
    'var require_ws = __commonJS({',
    '  "node_modules/ws/lib/constants.js"(exports, module) {',
    '    module.exports = {};',
    '  }',
    '});',
    'var init_esm = __esm({',
    '  "node_modules/.pnpm/yaml@2.8.3/node_modules/yaml/dist/index.js"() {',
    '    return;',
    '  }',
    '});',
  ].join('\n');

  assert.equal(canonicalizeBundleModuleComments(input), expected);
});

test('CRLF line endings are normalized to LF across comments, __commonJS keys, and code', () => {
  const input = [
    '// ../../../tmp/atelier-deps/node_modules/yaml/dist/nodes/identity.js',
    'var require_identity = __commonJS({',
    '  "../../../tmp/atelier-deps/node_modules/yaml/dist/nodes/identity.js"(exports) {',
    '    "use strict";',
    '  }',
    '});',
  ].join('\r\n');

  const expected = [
    '// node_modules/yaml/dist/nodes/identity.js',
    'var require_identity = __commonJS({',
    '  "node_modules/yaml/dist/nodes/identity.js"(exports) {',
    '    "use strict";',
    '  }',
    '});',
  ].join('\n');

  assert.equal(canonicalizeBundleModuleComments(input), expected);
});

test('in-repo comments, banners, and non-traversal __commonJS keys are preserved verbatim', () => {
  const text = [
    '// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.',
    '// node_modules/lucide-react/dist/esm/x.mjs',
    '// examples/plugins/code-explorer-ide/src/client/index.tsx',
    '// ../examples/plugins/code-explorer-ide/src/client/styles.css',
    '  "node_modules/yaml/dist/nodes/identity.js"(exports) {',
    '  "examples/plugins/api-studio/src/worker/index.ts"(exports) {',
    'var toKebabCase = (string) => string?.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();',
  ].join('\n');
  assert.equal(canonicalizeBundleModuleComments(text), text);
});

test('code lines with inline path-like strings are never rewritten', () => {
  const text = [
    'const p = "// ../node_modules/should-not-change.mjs";',
    'const k = \'"../../../tmp/node_modules/yaml/index.js"(exports) {\';',
  ].join('\n');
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

test('minified single-line __commonJS and __esm wrapper keys are canonicalized', () => {
  const input =
    'var require_identity=__commonJS({"../../../tmp/atelier-deps/node_modules/yaml/dist/nodes/identity.js"(exports){"use strict"}}),' +
    'require_ws=__commonJS({"../../vendor/node_modules/ws/lib/constants.js"(exports,module){module.exports={}}}),' +
    'init_esm=__esm({"../../node_modules/.pnpm/yaml@2.8.3/node_modules/yaml/dist/index.js"(){return}});';
  const expected =
    'var require_identity=__commonJS({"node_modules/yaml/dist/nodes/identity.js"(exports){"use strict"}}),' +
    'require_ws=__commonJS({"node_modules/ws/lib/constants.js"(exports,module){module.exports={}}}),' +
    'init_esm=__esm({"node_modules/.pnpm/yaml@2.8.3/node_modules/yaml/dist/index.js"(){return}});';
  assert.equal(canonicalizeBundleModuleComments(input), expected);
});

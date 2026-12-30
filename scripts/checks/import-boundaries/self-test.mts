/**
 * @file 提供导入边界检查器的自测套件。
 * @implementation 断言行数分级棘轮、死正则清理、SRP 复合命名、插件导入隔离（含模板字面量动态 import 回归）、feature 自穿透及基于 Babel AST 的大小写不敏感 shared Schema 重复定义守卫。
 * @updated 2026-12-30T14:25:00+08:00
 */
import assert from 'node:assert/strict';
import { parse } from '@babel/parser';
import {
  analyzeSource,
  evaluateFeatureSelfImport,
  evaluateLineLimit,
  evaluatePluginImportSpecifier,
  evaluateServerLayerImport,
  evaluateSharedSchemaInterfaceDuplicate,
  evaluateSrpFileName,
} from './evaluators.mjs';
import {
  DECLARATIVE_LINE_LIMIT_EXEMPTIONS,
  RATCHET_LINE_LIMIT,
  SCRIPTS_LINE_RATCHET,
  SCRIPTS_RATCHET_LIMIT,
  SOFT_LINE_RATCHET,
  isTest,
} from './rules.mjs';

function parseTs(source: string, filename = 'shared/demo.ts') {
  return parse(source, {
    sourceFilename: filename,
    sourceType: 'unambiguous',
    createImportExpressions: true,
    plugins: filename.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript'],
  });
}

export function runImportBoundariesSelfTest(): void {
  assert.equal(
    DECLARATIVE_LINE_LIMIT_EXEMPTIONS.some((r) => r.test('server/db/schema.ts')),
    false,
    'dead regex server/db/schema.ts must be removed',
  );
  assert.equal(
    DECLARATIVE_LINE_LIMIT_EXEMPTIONS.some((r) => r.test('shared/types.ts')),
    false,
    'dead regex shared/types.ts must be removed',
  );
  // Every SOFT_LINE_RATCHET ceiling must stay <= RATCHET_LINE_LIMIT (600)
  for (const [file, ceiling] of Object.entries(SOFT_LINE_RATCHET)) {
    assert.ok(
      ceiling <= RATCHET_LINE_LIMIT,
      `SOFT_LINE_RATCHET[${file}] (${ceiling}) must not exceed RATCHET_LINE_LIMIT (${RATCHET_LINE_LIMIT})`,
    );
  }

  // FILE_LINE_LIMITS governed file should skip soft warnings when within its limit
  const governedOk = evaluateLineLimit('server/modules/git/development-worktrees.ts', 500);
  assert.equal(governedOk.error, undefined);
  assert.equal(governedOk.softWarning, undefined);
  assert.equal(governedOk.tier, 'governed');

  // Tier 1 (>550 info; 450 should have no soft warning)
  const belowSoftEval = evaluateLineLimit('server/modules/demo/service.ts', 450);
  assert.equal(belowSoftEval.error, undefined);
  assert.equal(belowSoftEval.softWarning, undefined);
  assert.equal(belowSoftEval.tier, undefined);

  // Unbaselined >550 lines is rejected by the 550-line soft ratchet
  const softRatchetEval = evaluateLineLimit('server/modules/demo/service.ts', 575);
  assert.ok(softRatchetEval.error?.includes('550-line soft ratchet'));
  assert.equal(softRatchetEval.tier, 'ratchet');

  // Baselined SOFT_LINE_RATCHET file stays info at/below ceiling and errors above ceiling
  const baselinedOk = evaluateLineLimit('server/modules/git/git-reader.ts', 582);
  assert.equal(baselinedOk.error, undefined);
  assert.ok(baselinedOk.softWarning?.includes('582'));
  assert.equal(baselinedOk.tier, 'info');

  const baselinedOver = evaluateLineLimit('server/modules/git/git-reader.ts', 583);
  assert.ok(baselinedOver.error?.includes('soft ratchet ceiling (582)'));
  assert.equal(baselinedOver.tier, 'ratchet');

  // scripts/checks/*.mts (>800 soft warning only, never fails CI)
  const checkScriptSoft = evaluateLineLimit('scripts/checks/demo.mts', 850);
  assert.equal(checkScriptSoft.error, undefined);
  assert.ok(checkScriptSoft.softWarning?.includes('850'));
  assert.equal(checkScriptSoft.tier, 'info');

  // Every SCRIPTS_LINE_RATCHET entry must be under scripts/ and > SCRIPTS_RATCHET_LIMIT
  for (const [file, ceiling] of Object.entries(SCRIPTS_LINE_RATCHET)) {
    assert.ok(
      file.startsWith('scripts/'),
      `SCRIPTS_LINE_RATCHET[${file}] must live under scripts/`,
    );
    assert.ok(
      ceiling > SCRIPTS_RATCHET_LIMIT,
      `SCRIPTS_LINE_RATCHET[${file}] (${ceiling}) should be removed once <= ${SCRIPTS_RATCHET_LIMIT}`,
    );
  }

  // New >800-line scripts under scripts/ are blocked by SCRIPTS_RATCHET_LIMIT
  const newScriptOver = evaluateLineLimit('scripts/smoke/new-giant.mts', 801);
  assert.ok(newScriptOver.error?.includes('800-line scripts ratchet'));
  assert.equal(newScriptOver.tier, 'ratchet');

  // All legacy >800-line scripts have been split; ratchet baseline is now empty
  assert.equal(Object.keys(SCRIPTS_LINE_RATCHET).length, 0);
  const scriptAtLimit = evaluateLineLimit('scripts/smoke/new-giant.mts', SCRIPTS_RATCHET_LIMIT);
  assert.equal(scriptAtLimit.error, undefined);
  assert.equal(scriptAtLimit.tier, undefined);

  // Tier 2 (>600 unbaselined error)
  const ratchetEval = evaluateLineLimit('server/modules/demo/service.ts', 650);
  assert.ok(ratchetEval.error?.includes('600-line baseline ratchet'));
  assert.equal(ratchetEval.tier, 'ratchet');

  // Tier 3 (>1200 unbaselined hard cap error)
  const hardEval = evaluateLineLimit('server/modules/demo/service.ts', 1250);
  assert.ok(hardEval.error?.includes('1200-line hard limit'));
  assert.equal(hardEval.tier, 'hard');

  // SRP compound "-and-" filename guardrail
  assert.ok(
    evaluateSrpFileName('frontend/src/components/code/monaco/use-vim-and-nav.ts')?.includes(
      'Single Responsibility Principle',
    ),
  );
  assert.ok(
    evaluateSrpFileName('shared/i18n/catalogs/en/foo-and-bar.ts')?.includes(
      'Single Responsibility Principle',
    ),
  );
  assert.ok(
    evaluateSrpFileName('examples/plugins/api-studio/src/client/store/a-and-b.ts')?.includes(
      'Single Responsibility Principle',
    ),
  );
  assert.equal(
    evaluateSrpFileName('frontend/src/components/code/monaco/use-vim-mode.ts'),
    undefined,
  );
  assert.equal(
    evaluateSrpFileName('frontend/src/components/code/monaco/use-vim-and-nav.test.ts'),
    undefined,
  );

  // Plugin import isolation guardrail
  assert.ok(
    evaluatePluginImportSpecifier(
      '/repo/examples/plugins/demo',
      '/repo/examples/plugins/demo/src/client/modal.tsx',
      'examples/plugins/demo/src/client/modal.tsx',
      '../../../../../shared/editor-extensions/vim-cheatsheet',
      13,
    )?.includes('escapes plugin root'),
  );
  assert.ok(
    evaluatePluginImportSpecifier(
      '/repo/examples/plugins/demo',
      '/repo/examples/plugins/demo/src/client/modal.tsx',
      'examples/plugins/demo/src/client/modal.tsx',
      '@shared/editor-extensions/vim-cheatsheet',
      14,
    )?.includes('host internal alias'),
  );
  assert.equal(
    evaluatePluginImportSpecifier(
      '/repo/examples/plugins/demo',
      '/repo/examples/plugins/demo/src/client/modal.tsx',
      'examples/plugins/demo/src/client/modal.tsx',
      '@atelier/plugin-sdk',
      8,
    ),
    undefined,
  );
  assert.equal(
    evaluatePluginImportSpecifier(
      '/repo/examples/plugins/demo',
      '/repo/examples/plugins/demo/src/client/modal.tsx',
      'examples/plugins/demo/src/client/modal.tsx',
      '../shared/types',
      9,
    ),
    undefined,
  );

  // Template-literal dynamic import(`../other/${id}`) regression guard
  const dynamicIntra = analyzeSource(
    'const load = (id: string) => import(`../other/${id}`);',
    'examples/plugins/demo/src/client/modal.tsx',
  );
  assert.deepEqual(
    dynamicIntra.references.map((r) => r.specifier),
    ['../other/'],
  );
  assert.equal(
    evaluatePluginImportSpecifier(
      '/repo/examples/plugins/demo',
      '/repo/examples/plugins/demo/src/client/modal.tsx',
      'examples/plugins/demo/src/client/modal.tsx',
      dynamicIntra.references[0]?.specifier ?? '',
      1,
    ),
    undefined,
  );

  const dynamicEscape = analyzeSource(
    'const load = (id: string) => import(`../../../other/${id}`);',
    'examples/plugins/demo/src/client/modal.tsx',
  );
  assert.deepEqual(
    dynamicEscape.references.map((r) => r.specifier),
    ['../../../other/'],
  );
  assert.ok(
    evaluatePluginImportSpecifier(
      '/repo/examples/plugins/demo',
      '/repo/examples/plugins/demo/src/client/modal.tsx',
      'examples/plugins/demo/src/client/modal.tsx',
      dynamicEscape.references[0]?.specifier ?? '',
      1,
    )?.includes('escapes plugin root'),
  );

  const dynamicOpaquePrefix = analyzeSource(
    'const load = (base: string) => import(`${base}/other`);',
    'examples/plugins/demo/src/client/modal.tsx',
  );
  assert.deepEqual(dynamicOpaquePrefix.references, []);

  const dynamicInterior = analyzeSource(
    'const load = (pkg: string) => import(`../${pkg}/index.js`);',
    'frontend/src/features/beta/hooks/use-beta.ts',
  );
  assert.deepEqual(
    dynamicInterior.references.map((r) => r.specifier),
    ['../'],
  );

  // Self-penetration @features/<self>/* guardrail
  assert.ok(
    evaluateFeatureSelfImport(
      'frontend/src/features/inspector/settings/voice/stt/stt-draft.ts',
      '@features/inspector/voice-stt-options',
      7,
    )?.includes('self-penetration'),
  );
  assert.equal(
    evaluateFeatureSelfImport(
      'frontend/src/features/inspector/settings/voice/tts/use-voice-tts-settings.ts',
      '@features/voice-tts',
      10,
    ),
    undefined,
  );
  assert.equal(
    evaluateFeatureSelfImport(
      'frontend/src/features/inspector/settings/voice/stt/stt-draft.test.ts',
      '@features/inspector/voice-stt-options',
      7,
    ),
    undefined,
  );

  // Shared FooSchema / fooSchema + handwritten export interface Foo duplicate guardrail (Babel AST)
  assert.equal(
    evaluateSharedSchemaInterfaceDuplicate(
      'shared/demo.ts',
      parseTs(
        'export const widgetSchema = z.object({});\nexport const WidgetSchema = z.object({});\nexport interface Widget { id: string; }',
      ),
    ).length,
    1,
  );
  assert.equal(
    evaluateSharedSchemaInterfaceDuplicate(
      'shared/demo.ts',
      parseTs(
        'export const externalPluginPreviewResponseSchema = z.looseObject({});\nexport interface ExternalPluginPreviewResponse { ok: boolean; }',
      ),
    ).length,
    1,
  );
  assert.equal(
    evaluateSharedSchemaInterfaceDuplicate(
      'shared/demo.ts',
      parseTs(
        'export const WidgetSchema = z.object({});\nexport type Widget = z.infer<typeof WidgetSchema>;',
      ),
    ).length,
    0,
  );
  assert.equal(
    evaluateSharedSchemaInterfaceDuplicate(
      'shared/demo.ts',
      parseTs(
        'export const WidgetSchema = z.object({});\n// export interface Widget { id: string; }\nexport const note = "export interface Widget { id: string; }";',
      ),
    ).length,
    0,
  );
  assert.equal(
    evaluateSharedSchemaInterfaceDuplicate(
      'shared/demo.ts',
      parseTs(
        'export interface Widget { id: string; }\nexport const widgetSchema: z.ZodType<Widget> = z.object({ id: z.string() });',
      ),
    ).length,
    0,
  );

  // server/runtime -> server/modules barrel & server/infra -> server/modules prohibition
  assert.equal(
    evaluateServerLayerImport(
      'server/runtime/compose.ts',
      'server/modules/git/index.ts',
      'server/runtime/compose.ts:1: "#server/modules/git/index.js"',
    ),
    undefined,
  );
  assert.ok(
    evaluateServerLayerImport(
      'server/runtime/compose.ts',
      'server/modules/git/internal.ts',
      'server/runtime/compose.ts:1: "#server/modules/git/internal.js"',
    )?.includes(
      'runtime composition modules must import server/modules/git/ through its root index.ts',
    ),
  );
  assert.equal(
    evaluateServerLayerImport(
      'server/runtime/compose.test.ts',
      'server/modules/git/internal.ts',
      'server/runtime/compose.test.ts:1: "#server/modules/git/internal.js"',
    ),
    undefined,
  );
  assert.ok(
    evaluateServerLayerImport(
      'server/infra/storage.ts',
      'server/modules/git/index.ts',
      'server/infra/storage.ts:1: "#server/modules/git/index.js"',
    )?.includes('server/infra modules cannot import server/modules'),
  );
  assert.ok(
    evaluateServerLayerImport(
      'server/infra/storage.test.ts',
      'server/modules/git/index.ts',
      'server/infra/storage.test.ts:1: "#server/modules/git/index.js"',
    )?.includes('server/infra modules cannot import server/modules'),
  );

  // isTest recognizes .test., .spec., and .e2e. suites while keeping helper modules governed
  assert.equal(isTest('tests/e2e/specs/host/workspace-theme-persistence.e2e.ts'), true);
  assert.equal(isTest('tests/e2e/specs/plugins/sample.e2e.tsx'), true);
  assert.equal(isTest('tests/e2e/drivers/web-runtime.ts'), false);

  console.log('Import boundaries self-test passed.');
}

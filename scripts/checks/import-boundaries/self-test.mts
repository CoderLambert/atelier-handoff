/**
 * @file 提供导入边界检查器的自测套件。
 * @implementation 断言行数分级棘轮、死正则清理、SRP 复合命名、插件导入隔离、feature 自穿透、宿主 localStorage 禁用及大小写不敏感的 shared Schema 重复定义守卫。
 * @updated 2026-12-27T06:15:00-06:00
 */
import assert from 'node:assert/strict';
import {
  evaluateAppDirectLocalStorage,
  evaluateFeatureSelfImport,
  evaluateLineLimit,
  evaluatePluginImportSpecifier,
  evaluateSharedSchemaInterfaceDuplicate,
  evaluateSrpFileName,
} from './evaluators.mjs';
import { DECLARATIVE_LINE_LIMIT_EXEMPTIONS, LEGACY_LARGE_FILE_LIMITS } from './rules.mjs';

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

  const infoEval = evaluateLineLimit('server/modules/demo/service.ts', 600);
  assert.equal(infoEval.error, undefined);
  assert.ok(infoEval.softWarning?.includes('600'));
  assert.equal(infoEval.tier, 'info');

  // scripts/checks/*.mts (>800 soft warning only, never fails CI)
  const checkScriptSoft = evaluateLineLimit('scripts/checks/demo.mts', 850);
  assert.equal(checkScriptSoft.error, undefined);
  assert.ok(checkScriptSoft.softWarning?.includes('850'));
  assert.equal(checkScriptSoft.tier, 'info');

  // Tier 2 (>800 unbaselined error)
  const ratchetEval = evaluateLineLimit('server/modules/demo/service.ts', 850);
  assert.ok(ratchetEval.error?.includes('800-line baseline ratchet'));
  assert.equal(ratchetEval.tier, 'ratchet');

  // Tier 3 (>1200 unbaselined hard cap error)
  const hardEval = evaluateLineLimit('server/modules/demo/service.ts', 1250);
  assert.ok(hardEval.error?.includes('1200-line hard limit'));
  assert.equal(hardEval.tier, 'hard');

  // All Wave 1 & Wave 2 legacy large files have been split; ratchet baseline is now empty.
  assert.equal(Object.keys(LEGACY_LARGE_FILE_LIMITS).length, 0);

  // Exercise legacy ratchet branch with a synthetic baseline map
  const syntheticLegacyLimits = { 'server/modules/demo/legacy.ts': 950 };
  const legacyWithinBaseline = evaluateLineLimit(
    'server/modules/demo/legacy.ts',
    950,
    syntheticLegacyLimits,
  );
  assert.equal(legacyWithinBaseline.error, undefined);
  assert.equal(legacyWithinBaseline.tier, 'ratchet');

  const legacyOverBaseline = evaluateLineLimit(
    'server/modules/demo/legacy.ts',
    951,
    syntheticLegacyLimits,
  );
  assert.ok(legacyOverBaseline.error?.includes('950-line legacy ratchet baseline'));
  assert.equal(legacyOverBaseline.tier, 'ratchet');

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

  // Direct window/globalThis.localStorage guardrail in frontend/src/app/**
  assert.equal(
    evaluateAppDirectLocalStorage(
      'frontend/src/app/browser/home-url.ts',
      'const v = window.localStorage.getItem("k");',
    ).length,
    1,
  );
  assert.equal(
    evaluateAppDirectLocalStorage(
      'frontend/src/app/browser/home-url.ts',
      'const v = globalThis.localStorage.getItem("k");',
    ).length,
    1,
  );
  assert.equal(
    evaluateAppDirectLocalStorage(
      'frontend/src/app/storage-keys.ts',
      'return window.localStorage.getItem(key);',
    ).length,
    0,
  );
  assert.equal(
    evaluateAppDirectLocalStorage(
      'frontend/src/app/drafts.test.ts',
      'const prev = globalThis.localStorage;',
    ).length,
    0,
  );

  // Shared FooSchema / fooSchema + handwritten export interface Foo duplicate guardrail
  assert.equal(
    evaluateSharedSchemaInterfaceDuplicate(
      'shared/demo.ts',
      'export const widgetSchema = z.object({});\nexport const WidgetSchema = z.object({});\nexport interface Widget { id: string; }',
    ).length,
    1,
  );
  assert.equal(
    evaluateSharedSchemaInterfaceDuplicate(
      'shared/demo.ts',
      'export const externalPluginPreviewResponseSchema = z.looseObject({});\nexport interface ExternalPluginPreviewResponse { ok: boolean; }',
    ).length,
    1,
  );
  assert.equal(
    evaluateSharedSchemaInterfaceDuplicate(
      'shared/demo.ts',
      'export const WidgetSchema = z.object({});\nexport type Widget = z.infer<typeof WidgetSchema>;',
    ).length,
    0,
  );

  console.log('Import boundaries self-test passed.');
}

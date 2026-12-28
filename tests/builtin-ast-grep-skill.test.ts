/**
 * @file 验证随包专业工具环境变量注册表、应用内置 ast-grep Skill 继承开关与零依赖辅助脚本的增删改查全链路。
 * @implementation 覆盖 bundled-tool-env fail-open/覆写策略、SkillInheritance 默认启用/单独关闭/同名覆盖，以及 ast-grep.mjs 实机 search/replace/delete/cst/scan。
 * @updated 2026-12-28T03:36:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  resolveBundledToolEnv,
  type BundledToolEnvEntry,
} from '#server/modules/runs/tools/bundled-tool-env.js';
import { discoverBuiltinSkills } from '#server/infra/skills/local-catalog.js';
import { SkillInheritance } from '#server/infra/skills/inheritance.js';
import type {
  SkillInheritanceMode,
  SkillInheritanceOverride,
} from '#shared/extensions/skill-inheritance.js';
import type { Store } from '#server/store.js';

function createMemoryPolicy(): Store['skillInheritance'] {
  let globalEnabled = false;
  const projectModes = new Map<string, 'follow' | 'block'>();
  const hostModes = new Map<string, SkillInheritanceMode>();
  const sessionModes = new Map<string, Map<string, SkillInheritanceOverride>>();

  return {
    readGlobal: () => globalEnabled,
    setGlobal: (enabled: boolean) => {
      globalEnabled = enabled;
    },
    projectMode: (projectId: string) => projectModes.get(projectId) ?? 'follow',
    setProjectMode: (projectId: string, mode: 'follow' | 'block') => {
      projectModes.set(projectId, mode);
    },
    hostMode: (id: string) => hostModes.get(id) ?? 'off',
    hostModes: () => new Map(hostModes),
    setHostMode: (id: string, mode: SkillInheritanceMode) => {
      hostModes.set(id, mode);
    },
    sessionMode: (sessionId: string, id: string) =>
      sessionModes.get(sessionId)?.get(id) ?? 'follow',
    sessionModes: (sessionId: string) => new Map(sessionModes.get(sessionId) ?? []),
    setSessionMode: (sessionId: string, id: string, mode: SkillInheritanceOverride) => {
      const map = sessionModes.get(sessionId) ?? new Map<string, SkillInheritanceOverride>();
      if (mode === 'follow') map.delete(id);
      else map.set(id, mode);
      sessionModes.set(sessionId, map);
    },
  };
}

describe('resolveBundledToolEnv', () => {
  it('resolves AST_GREP_PATH and AST_GREP_HELPER, preserves overrides, and fails open on errors', () => {
    const resolved = resolveBundledToolEnv({});
    assert.ok(resolved.AST_GREP_PATH, 'AST_GREP_PATH should resolve to bundled binary');
    assert.ok(resolved.AST_GREP_HELPER?.endsWith('scripts/ast-grep.mjs'));

    const preserved = resolveBundledToolEnv({ AST_GREP_PATH: '/custom/ast-grep' });
    assert.equal(preserved.AST_GREP_PATH, undefined);
    assert.ok(preserved.AST_GREP_HELPER);

    const customRegistry: BundledToolEnvEntry[] = [
      {
        envVar: 'BROKEN_TOOL_PATH',
        resolveValue: () => {
          throw new Error('simulated missing binary');
        },
      },
      {
        envVar: 'OK_TOOL_PATH',
        resolveValue: () => '/usr/local/bin/ok',
      },
    ];
    const partial = resolveBundledToolEnv({}, customRegistry);
    assert.deepEqual(partial, { OK_TOOL_PATH: '/usr/local/bin/ok' });
  });
});

describe('builtin ast-grep skill discovery and SkillInheritance', () => {
  it('discovers builtin ast-grep skill enabled by default and supports global & session toggles', () => {
    const builtins = discoverBuiltinSkills();
    const astSkill = builtins.find((s) => s.slug === 'ast-grep');
    assert.ok(astSkill, 'ast-grep builtin skill should be discovered');
    assert.equal(astSkill.source, 'builtin');
    assert.equal(astSkill.auto, true);
    assert.equal(astSkill.manual, true);

    const policy = createMemoryPolicy();
    const emptyHome = mkdtempSync(join(tmpdir(), 'atelier-empty-home-'));
    try {
      const inheritance = new SkillInheritance(policy, emptyHome);

      // Even with global host inheritance off and native=false, builtin skill defaults to auto.
      const initial = inheritance.snapshot({ native: false });
      const item = initial.view.items.find((i) => i.name === 'ast-grep');
      assert.ok(item);
      assert.equal(item.source, 'builtin');
      assert.equal(item.mode, 'auto');
      assert.equal(item.effective, 'auto');

      // Can disable globally via host-scoped policy update.
      const disabledView = inheritance.update(
        { native: false },
        { type: 'host', id: item.id, mode: 'off' },
      );
      const disabledItem = disabledView.items.find((i) => i.id === item.id);
      assert.equal(disabledItem?.effective, 'off');

      // Re-enable globally, then override off/manual per-session.
      inheritance.update({ native: false }, { type: 'host', id: item.id, mode: 'auto' });
      const sessionOff = inheritance.update(
        { projectId: 'proj-1', sessionId: 'sess-1', native: true },
        { type: 'session', id: item.id, mode: 'off' },
      );
      assert.equal(sessionOff.items.find((i) => i.id === item.id)?.effective, 'off');

      const sessionManual = inheritance.update(
        { projectId: 'proj-1', sessionId: 'sess-1', native: true },
        { type: 'session', id: item.id, mode: 'manual' },
      );
      assert.equal(sessionManual.items.find((i) => i.id === item.id)?.effective, 'manual');
    } finally {
      rmSync(emptyHome, { recursive: true, force: true });
    }
  });

  it('allows workspace skill with same slug to override builtin skill', () => {
    const tmpWorkspace = mkdtempSync(join(tmpdir(), 'atelier-ws-override-'));
    const emptyHome = mkdtempSync(join(tmpdir(), 'atelier-empty-home-'));
    try {
      const wsSkillDir = join(tmpWorkspace, '.claude', 'skills', 'ast-grep');
      mkdirSync(wsSkillDir, { recursive: true });
      writeFileSync(
        join(wsSkillDir, 'SKILL.md'),
        '---\nname: ast-grep\ndescription: Custom workspace override\n---\n\nCustom instructions.\n',
        'utf8',
      );
      const inheritance = new SkillInheritance(createMemoryPolicy(), emptyHome);
      const snap = inheritance.snapshot({
        projectId: 'p1',
        projectPath: tmpWorkspace,
        native: true,
      });
      const matching = snap.view.items.filter((i) => i.name === 'ast-grep');
      assert.equal(matching.length, 1);
      assert.equal(matching[0]?.source, 'workspace');
      assert.equal(matching[0]?.description, 'Custom workspace override');
    } finally {
      rmSync(tmpWorkspace, { recursive: true, force: true });
      rmSync(emptyHome, { recursive: true, force: true });
    }
  });
});

describe('ast-grep.mjs helper end-to-end CRUD', () => {
  it('supports search, regex guard, two-pass replace & delete, cst, and inline-rules scan', () => {
    const env = { ...process.env, ...resolveBundledToolEnv({}) };
    const helper = env.AST_GREP_HELPER;
    assert.ok(helper);

    const workspace = mkdtempSync(join(tmpdir(), 'atelier-ast-helper-'));
    try {
      const sampleFile = join(workspace, 'demo.ts');
      const initialCode = [
        'export function run(x: number) {',
        '  console.debug("boot", x);',
        '  return legacyAdd(x, 1);',
        '}',
        '',
      ].join('\n');
      writeFileSync(sampleFile, initialCode, 'utf8');

      // 1. Offline regex misuse guard rejects \w+ without touching files.
      assert.throws(
        () =>
          execFileSync(
            process.execPath,
            [helper, 'search', '--lang', 'ts', '--pattern', '\\w+()', workspace],
            { env, encoding: 'utf8', stdio: 'pipe' },
          ),
        /Pattern looks like regex/u,
      );

      // 2. Search returns compact match output.
      const searchOut = execFileSync(
        process.execPath,
        [helper, 'search', '--lang', 'ts', '--pattern', 'legacyAdd($A, $B)', workspace],
        { env, encoding: 'utf8' },
      );
      assert.match(searchOut, /search: 1 match\(es\) across 1 file\(s\)/u);
      assert.match(searchOut, /legacyAdd\(x, 1\)/u);

      // 3. Replace dry-run does NOT mutate disk.
      const dryReplaceOut = execFileSync(
        process.execPath,
        [
          helper,
          'replace',
          '--lang',
          'ts',
          '--pattern',
          'legacyAdd($A, $B)',
          '--rewrite',
          'modernAdd($B, $A)',
          workspace,
        ],
        { env, encoding: 'utf8' },
      );
      assert.match(dryReplaceOut, /replace \(dry-run\): 1 match\(es\)/u);
      assert.match(dryReplaceOut, /-> modernAdd\(1, x\)/u);
      assert.equal(readFileSync(sampleFile, 'utf8'), initialCode);

      // 4. Replace --apply mutates disk accurately.
      execFileSync(
        process.execPath,
        [
          helper,
          'replace',
          '--lang',
          'ts',
          '--pattern',
          'legacyAdd($A, $B)',
          '--rewrite',
          'modernAdd($B, $A)',
          '--apply',
          workspace,
        ],
        { env, encoding: 'utf8' },
      );
      assert.match(readFileSync(sampleFile, 'utf8'), /return modernAdd\(1, x\);/u);

      // 5. Delete dry-run leaves file intact; delete --apply removes matched statement.
      execFileSync(
        process.execPath,
        [helper, 'delete', '--lang', 'ts', '--pattern', 'console.debug($$$ARGS);', workspace],
        { env, encoding: 'utf8' },
      );
      assert.match(readFileSync(sampleFile, 'utf8'), /console\.debug/u);

      execFileSync(
        process.execPath,
        [
          helper,
          'delete',
          '--lang',
          'ts',
          '--pattern',
          'console.debug($$$ARGS);',
          '--apply',
          workspace,
        ],
        { env, encoding: 'utf8' },
      );
      assert.doesNotMatch(readFileSync(sampleFile, 'utf8'), /console\.debug/u);

      // 6. CST inspection outputs node kinds.
      const cstOut = execFileSync(
        process.execPath,
        [helper, 'cst', '--lang', 'ts', '--pattern', 'modernAdd($A, $B)'],
        { env, encoding: 'utf8' },
      );
      assert.match(cstOut, /call_expression/u);

      // 7. Scan with --inline-rules finds relational match.
      const scanOut = execFileSync(
        process.execPath,
        [
          helper,
          'scan',
          '--inline-rules',
          'id: find-modern\nlanguage: typescript\nrule:\n  pattern: modernAdd($$$)\n  inside:\n    kind: function_declaration\n    stopBy: end',
          workspace,
        ],
        { env, encoding: 'utf8' },
      );
      assert.match(scanOut, /scan: 1 match\(es\) across 1 file\(s\)/u);
      assert.match(scanOut, /\[find-modern\]/u);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });
});

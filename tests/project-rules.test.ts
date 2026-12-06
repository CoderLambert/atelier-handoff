import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  createProjectRuleInjector,
  formatUnconditionalRuleBlocks,
  loadProjectRuleCatalog,
  MAX_RULE_FILE_BYTES,
  MAX_SCOPED_ACTOR_BYTES,
} from '../server/infra/agent/project-rules.js';
import { projectInstructionContext } from '../server/infra/agent/native-harness.js';

async function withTempDir(run: (root: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-project-rules-'));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('loadProjectRuleCatalog returns empty catalog when .claude/rules does not exist', async () => {
  await withTempDir(async (root) => {
    const catalog = loadProjectRuleCatalog(root);
    assert.deepEqual(catalog, { unconditional: [], scoped: [], diagnostics: [] });
  });
});

test('loadProjectRuleCatalog separates unconditional and path-scoped rules recursively, rejects symlinks, and isolates malformed frontmatter', async () => {
  await withTempDir(async (root) => {
    const rulesDir = join(root, '.claude', 'rules');
    const nestedDir = join(rulesDir, 'backend');
    await mkdir(nestedDir, { recursive: true });
    await writeFile(join(rulesDir, '01-global.md'), '# Global\nAlways follow this.');
    await writeFile(
      join(rulesDir, '02-empty-paths.md'),
      '---\npaths: []\n---\nAlso unconditional.',
    );
    await writeFile(
      join(rulesDir, '03-frontend.md'),
      '---\npaths:\n  - "frontend/src/**/*.{ts,tsx}"\n---\nFrontend rule body.',
    );
    await writeFile(
      join(nestedDir, '04-db.md'),
      '---\nglobs: "server/db/**/*.ts"\n---\nDatabase rule body.',
    );
    await writeFile(
      join(rulesDir, '05-malformed.md'),
      '---\npaths: [unterminated\n---\nShould never be promoted to unconditional.',
    );
    await writeFile(
      join(rulesDir, '06-bad-type.md'),
      '---\npaths: 12345\n---\nInvalid paths type.',
    );
    await writeFile(join(root, 'secret.md'), 'OUTSIDE_SECRET');
    await symlink(join(root, 'secret.md'), join(rulesDir, '07-link.md'));

    const catalog = loadProjectRuleCatalog(root);
    assert.deepEqual(
      catalog.unconditional.map((r) => r.id),
      ['.claude/rules/01-global.md', '.claude/rules/02-empty-paths.md'],
    );
    assert.deepEqual(
      catalog.scoped.map((r) => r.id),
      ['.claude/rules/03-frontend.md', '.claude/rules/backend/04-db.md'],
    );
    assert.deepEqual(
      catalog.diagnostics.map((d) => d.id),
      ['.claude/rules/05-malformed.md', '.claude/rules/06-bad-type.md'],
    );

    const startup = projectInstructionContext(root);
    assert.ok(startup.includes('Always follow this.'));
    assert.ok(startup.includes('Also unconditional.'));
    assert.ok(!startup.includes('Frontend rule body.'));
    assert.ok(!startup.includes('Database rule body.'));
    assert.ok(!startup.includes('Should never be promoted'));
    assert.ok(!startup.includes('OUTSIDE_SECRET'));
  });
});

test('project rules enforce single-file 16 KiB, global 32 KiB, and per-actor scoped 48 KiB budgets', async () => {
  await withTempDir(async (root) => {
    const rulesDir = join(root, '.claude', 'rules');
    await mkdir(rulesDir, { recursive: true });
    await writeFile(join(rulesDir, 'huge-global.md'), 'G'.repeat(MAX_RULE_FILE_BYTES + 2048));
    for (let i = 1; i <= 4; i += 1) {
      await writeFile(
        join(rulesDir, `scoped-${i}.md`),
        `---\npaths: ["src/**"]\n---\n${String(i).repeat(MAX_RULE_FILE_BYTES - 100)}`,
      );
    }

    const catalog = loadProjectRuleCatalog(root);
    assert.equal(catalog.unconditional.length, 1);
    assert.equal(catalog.unconditional[0]!.truncated, true);
    const blocks = formatUnconditionalRuleBlocks(catalog);
    assert.ok(blocks[0]!.includes('节选，完整规则可用 Read 读取'));

    const injector = createProjectRuleInjector(root, catalog);
    const matched = injector.matchToolInput('Read', { file_path: join(root, 'src', 'index.ts') });
    assert.ok(matched);
    // 4 rules * ~16 KiB > 48 KiB cap, so at most 4 snippets and total bytes bounded by MAX_SCOPED_ACTOR_BYTES.
    assert.ok(Buffer.byteLength(matched, 'utf8') <= MAX_SCOPED_ACTOR_BYTES + 1024);
    // Subsequent hit on same actor is deduplicated / budget exhausted.
    assert.equal(
      injector.matchToolInput('Read', { file_path: join(root, 'src', 'other.ts') }),
      undefined,
    );
  });
});

test('createProjectRuleInjector isolates deduplication per actor, pre-warms on directory tools, and auto-loads subdirectory CLAUDE.md', async () => {
  await withTempDir(async (root) => {
    const rulesDir = join(root, '.claude', 'rules');
    await mkdir(rulesDir, { recursive: true });
    await mkdir(join(root, 'frontend', 'src', 'app'), { recursive: true });
    await writeFile(join(root, 'CLAUDE.md'), 'Root instructions.');
    await writeFile(join(root, 'frontend', 'CLAUDE.md'), 'Frontend subdir CLAUDE rule.');
    await writeFile(join(rulesDir, 'always.md'), 'Always global rule.');
    await writeFile(
      join(rulesDir, 'frontend.md'),
      '---\npaths:\n  - "frontend/src/**/*.{ts,tsx}"\n  - "frontend/src/**/*"\n---\nScoped frontend rule.',
    );

    const injector = createProjectRuleInjector(root);
    assert.ok(injector.subagentStartupContext().includes('Always global rule.'));
    assert.ok(!injector.subagentStartupContext().includes('Scoped frontend rule.'));

    // Main actor pre-warms via controlled MCP list_files on directory path
    const mainDirHit = injector.matchToolInput('mcp__atelier__list_files', {
      path: 'frontend/src',
    });
    assert.ok(mainDirHit?.includes('Scoped frontend rule.'));
    assert.ok(mainDirHit?.includes('Frontend subdir CLAUDE rule.'));
    assert.ok(!mainDirHit?.includes('Root instructions.'));

    // Main actor reading a file in the same area does not duplicate already-injected rules
    assert.equal(
      injector.matchToolInput('Read', {
        file_path: join(root, 'frontend', 'src', 'app', 'store.ts'),
      }),
      undefined,
    );

    // Subagent actor independently receives scoped rule & subdir CLAUDE.md on first hit
    const subHit = injector.matchToolInput(
      'mcp__atelier__write_file',
      { path: 'frontend/src/main.tsx' },
      'subagent-1',
    );
    assert.ok(subHit?.includes('Scoped frontend rule.'));
    assert.ok(subHit?.includes('Frontend subdir CLAUDE rule.'));
    // Second hit on same subagent is deduplicated
    assert.equal(
      injector.matchToolInput('Edit', { file_path: 'frontend/src/app/store.ts' }, 'subagent-1'),
      undefined,
    );
  });
});

test('real repository .claude/rules catalog loads cleanly with zero diagnostics and matches real project paths', () => {
  const repoRoot = process.cwd();
  const catalog = loadProjectRuleCatalog(repoRoot);
  assert.deepEqual(catalog.diagnostics, []);
  const unconditionalIds = catalog.unconditional.map((r) => r.id);
  assert.ok(unconditionalIds.includes('.claude/rules/repo-structure.md'));
  assert.ok(unconditionalIds.includes('.claude/rules/technical-decisions.md'));

  const injector = createProjectRuleInjector(repoRoot, catalog);
  const tsxHit = injector.matchToolInput('Read', { file_path: 'frontend/src/main.tsx' });
  assert.ok(tsxHit?.includes('.claude/rules/frontend.md'));
  assert.ok(tsxHit?.includes('.claude/rules/api.md'));
  assert.ok(tsxHit?.includes('.claude/rules/component-ui.md'));
  assert.ok(!tsxHit?.includes('.claude/rules/desktop.md'));

  const desktopHit = injector.matchToolInput('Read', { file_path: 'desktop/main.mts' }, 'agent-d');
  assert.ok(desktopHit?.includes('.claude/rules/desktop.md'));
  assert.ok(desktopHit?.includes('.claude/rules/database.md'));
});

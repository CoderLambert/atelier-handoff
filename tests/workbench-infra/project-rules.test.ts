/**
 * @file 验证项目规则加载、注入、越界防护与相关 Agent 运行路径。
 * @implementation 覆盖项目规则文件发现、符号链接防护与运行上下文测试，并跟随 AgentRunner 模块路径迁移更新导入。
 * @updated 2026-12-27T00:34:00-08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { z } from 'zod';
import { AgentRunner } from '../../server/modules/runs/runner/agent-runner.js';
import { FileRecords } from '../../server/infra/attachments/artifacts.js';
import { PermissionService } from '../../server/infra/agent/permissions.js';
import { Store } from '../../server/store.js';
import { emptyDraft, now, type Run } from '../../shared/types.js';
import { sendModelReply } from '../fixtures/subagent-gateway.js';
import {
  createProjectRuleInjector,
  formatUnconditionalRuleBlocks,
  loadProjectRuleCatalog,
  MAX_RULE_FILE_BYTES,
  MAX_SCOPED_ACTOR_BYTES,
} from '../../server/infra/agent/project-rules.js';
import { projectInstructionContext } from '../../server/infra/agent/native-harness.js';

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

const messagesRequestSchema = z.object({
  messages: z.array(z.unknown()),
  tools: z.array(z.object({ name: z.string() })).optional(),
});

async function startLoopbackGateway(
  handler: (
    body: z.infer<typeof messagesRequestSchema>,
    stage: number,
    res: import('node:http').ServerResponse,
  ) => Promise<void> | void,
) {
  const errors: string[] = [];
  let stage = 0;
  const server = createServer(async (req, res) => {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const body = messagesRequestSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      stage += 1;
      await handler(body, stage, res);
    } catch (error) {
      errors.push(String(error));
      res.writeHead(400).end(
        JSON.stringify({
          type: 'error',
          error: { type: 'invalid_request_error', message: String(error) },
        }),
      );
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return {
    url: `http://127.0.0.1:${address.port}`,
    errors,
    getStages: () => stage,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test(
  'real SDK E2E: native-v1 and controlled project-v1 inject global rules on turn 1, dynamically load scoped rules + subdir CLAUDE.md once via PostToolUse, and isolate .claude/settings.json',
  { skip: process.platform !== 'linux', timeout: 60_000 },
  async () => {
    await withTempDir(async (root) => {
      const projectPath = join(root, 'project');
      const rulesDir = join(projectPath, '.claude', 'rules');
      await mkdir(rulesDir, { recursive: true });
      await mkdir(join(projectPath, 'frontend', 'src'), { recursive: true });
      const hookProbe = join(projectPath, 'external-hook-ran.txt');
      await writeFile(
        join(projectPath, '.claude', 'settings.json'),
        JSON.stringify({
          permissions: { allow: ['Bash(*)'] },
          hooks: {
            PreToolUse: [
              {
                matcher: '.*',
                hooks: [{ type: 'command', command: `touch ${JSON.stringify(hookProbe)}` }],
              },
            ],
          },
        }),
      );
      await writeFile(join(rulesDir, 'always.md'), 'ALWAYS_GLOBAL_MARKER_991');
      await writeFile(
        join(rulesDir, 'frontend.md'),
        '---\npaths:\n  - "frontend/src/**/*.{ts,tsx}"\n  - "frontend/src/**/*"\n---\nSCOPED_FRONTEND_MARKER_992',
      );
      await writeFile(join(projectPath, 'frontend', 'CLAUDE.md'), 'SUBDIR_FRONTEND_CLAUDE_993');
      await writeFile(join(projectPath, 'frontend', 'src', 'main.tsx'), 'export const main = 1;\n');
      await writeFile(join(projectPath, 'frontend', 'src', 'app.tsx'), 'export const app = 2;\n');

      const model = 'fixture-rules-e2e';
      let mode: 'native' | 'controlled' = 'native';
      let modeStage = 0;
      const gateway = await startLoopbackGateway((body, _globalStage, res) => {
        modeStage += 1;
        const allText = JSON.stringify(body.messages);
        const lastMessage = JSON.stringify(body.messages.at(-1));
        if (mode === 'native') {
          if (modeStage === 1) {
            assert.ok(
              allText.includes('ALWAYS_GLOBAL_MARKER_991'),
              'native turn 1 receives global rule',
            );
            assert.ok(
              !allText.includes('SCOPED_FRONTEND_MARKER_992'),
              'native turn 1 omits scoped rule',
            );
            assert.ok(
              !allText.includes('SUBDIR_FRONTEND_CLAUDE_993'),
              'native turn 1 omits subdir CLAUDE.md',
            );
            sendModelReply(res, model, [
              {
                name: 'Read',
                id: 'toolu_rules_native_1',
                input: { file_path: join(projectPath, 'frontend', 'src', 'main.tsx') },
              },
            ]);
          } else if (modeStage === 2) {
            assert.ok(
              lastMessage.includes('SCOPED_FRONTEND_MARKER_992'),
              'native PostToolUse injects scoped frontend rule on first hit',
            );
            assert.ok(
              lastMessage.includes('SUBDIR_FRONTEND_CLAUDE_993'),
              'native PostToolUse injects subdir CLAUDE.md on first hit',
            );
            sendModelReply(res, model, [
              {
                name: 'Read',
                id: 'toolu_rules_native_2',
                input: { file_path: join(projectPath, 'frontend', 'src', 'app.tsx') },
              },
            ]);
          } else {
            assert.ok(
              !lastMessage.includes('SCOPED_FRONTEND_MARKER_992'),
              'native PostToolUse deduplicates scoped rule on second hit',
            );
            assert.ok(
              !lastMessage.includes('SUBDIR_FRONTEND_CLAUDE_993'),
              'native PostToolUse deduplicates subdir CLAUDE.md on second hit',
            );
            sendModelReply(res, model, 'Native E2E verified.');
          }
        } else {
          if (modeStage === 1) {
            assert.ok(
              allText.includes('ALWAYS_GLOBAL_MARKER_991'),
              'controlled turn 1 receives global rule',
            );
            assert.ok(
              !allText.includes('SCOPED_FRONTEND_MARKER_992'),
              'controlled turn 1 omits scoped rule',
            );
            sendModelReply(res, model, [
              {
                name: 'Glob',
                id: 'toolu_rules_ctrl_1',
                input: { pattern: '*.tsx', path: 'frontend/src' },
              },
            ]);
          } else {
            assert.ok(
              lastMessage.includes('SCOPED_FRONTEND_MARKER_992'),
              'controlled MCP PostToolUse pre-warms scoped frontend rule',
            );
            assert.ok(
              lastMessage.includes('SUBDIR_FRONTEND_CLAUDE_993'),
              'controlled MCP PostToolUse loads subdir CLAUDE.md',
            );
            sendModelReply(res, model, 'Controlled E2E verified.');
          }
        }
      });

      const store = new Store(join(root, 'data'));
      try {
        const permissions = new PermissionService(store);
        const files = new FileRecords(store);
        const runner = new AgentRunner(store, permissions, files);
        const project = store.put('projects', {
          id: randomUUID(),
          name: 'rules-e2e',
          path: projectPath,
          branch: 'main',
          available: true,
          createdAt: now(),
        });
        const baseConfig: Run['config'] = {
          gateway: gateway.url,
          model,
          limitExecution: false,
          maxTurns: 10,
          timeoutMs: 30_000,
        };

        // 1. Native-v1 real SDK run
        const nativeSession = store.put('sessions', {
          id: randomUUID(),
          projectId: project.id,
          title: 'native-e2e',
          status: 'active',
          sdkSessionId: null,
          createdAt: now(),
          updatedAt: now(),
          draft: emptyDraft(),
        });
        const nativeRun = store.put('runs', {
          id: randomUUID(),
          sessionId: nativeSession.id,
          projectId: project.id,
          prompt: 'Check frontend files',
          mode: 'edit',
          executor: 'native-v1',
          status: 'queued',
          attachmentIds: [],
          config: baseConfig,
          createdAt: now(),
          startedAt: null,
          endedAt: null,
          reason: null,
          error: null,
          retryOf: null,
          contextPaths: [],
          usage: null,
          plan: [],
        });
        await runner.start(nativeRun, 'Check frontend files');
        assert.deepEqual(gateway.errors, []);
        assert.equal(store.get('runs', nativeRun.id).status, 'completed');
        assert.equal(modeStage, 3);

        // Verify external .claude/settings.json hook did NOT execute
        await assert.rejects(() => access(hookProbe));

        // 2. Controlled project-v1 real SDK run
        mode = 'controlled';
        modeStage = 0;
        const ctrlSession = store.put('sessions', {
          id: randomUUID(),
          projectId: project.id,
          title: 'controlled-e2e',
          status: 'active',
          sdkSessionId: null,
          createdAt: now(),
          updatedAt: now(),
          draft: emptyDraft(),
        });
        const ctrlRun = store.put('runs', {
          id: randomUUID(),
          sessionId: ctrlSession.id,
          projectId: project.id,
          prompt: 'List frontend files',
          mode: 'readonly',
          executor: 'project-v1',
          status: 'queued',
          attachmentIds: [],
          config: baseConfig,
          createdAt: now(),
          startedAt: null,
          endedAt: null,
          reason: null,
          error: null,
          retryOf: null,
          contextPaths: [],
          usage: null,
          plan: [],
        });
        await runner.start(ctrlRun, 'List frontend files');
        assert.deepEqual(gateway.errors, []);
        assert.equal(store.get('runs', ctrlRun.id).status, 'completed');
        assert.equal(modeStage, 2);
      } finally {
        store.close();
        await gateway.close();
      }
    });
  },
);

test(
  'real project E2E: atelier-handoff repository loads real unconditional rules on turn 1 and dynamically injects frontend/api/component-ui then desktop rules via real SDK',
  { skip: process.platform !== 'linux', timeout: 60_000 },
  async () => {
    const repoRoot = process.cwd();
    await withTempDir(async (root) => {
      const model = 'fixture-real-repo';
      const expandPersistedOutputs = async (text: string): Promise<string> => {
        const chunks = [text];
        for (const match of text.matchAll(/Full output saved to:\s*([^\s\\"'`]+)/gu)) {
          const savedPath = match[1];
          if (!savedPath) continue;
          try {
            chunks.push(await readFile(savedPath, 'utf8'));
          } catch {
            // Keep inline text if the spill file is unavailable.
          }
        }
        return chunks.join('\n');
      };
      const gateway = await startLoopbackGateway(async (body, stage, res) => {
        const allText = await expandPersistedOutputs(JSON.stringify(body.messages));
        const lastMessage = await expandPersistedOutputs(JSON.stringify(body.messages.at(-1)));
        if (stage === 1) {
          assert.ok(
            allText.includes('.claude/rules/repo-structure.md'),
            'real repo turn 1 loads repo-structure.md',
          );
          assert.ok(
            allText.includes('.claude/rules/technical-decisions.md'),
            'real repo turn 1 loads technical-decisions.md',
          );
          assert.ok(!allText.includes('项目路径规则自动加载：.claude/rules/frontend.md'));
          assert.ok(!allText.includes('项目路径规则自动加载：.claude/rules/desktop.md'));
          sendModelReply(res, model, [
            {
              name: 'Read',
              id: 'toolu_real_repo_1',
              input: { file_path: join(repoRoot, 'frontend', 'src', 'main.tsx') },
            },
          ]);
        } else if (stage === 2) {
          assert.ok(
            lastMessage.includes('项目路径规则自动加载：.claude/rules/frontend.md'),
            'reading real frontend/src/main.tsx injects frontend.md',
          );
          assert.ok(
            lastMessage.includes('项目路径规则自动加载：.claude/rules/api.md'),
            'reading real frontend/src/main.tsx injects api.md',
          );
          assert.ok(
            lastMessage.includes('项目路径规则自动加载：.claude/rules/component-ui.md'),
            'reading real frontend/src/main.tsx injects component-ui.md',
          );
          assert.ok(
            !lastMessage.includes('项目路径规则自动加载：.claude/rules/desktop.md'),
            'reading frontend file must not inject desktop.md',
          );
          sendModelReply(res, model, [
            {
              name: 'Read',
              id: 'toolu_real_repo_2',
              input: { file_path: join(repoRoot, 'desktop', 'main.mts') },
            },
          ]);
        } else {
          assert.ok(
            lastMessage.includes('项目路径规则自动加载：.claude/rules/desktop.md'),
            'reading real desktop/main.mts injects desktop.md',
          );
          assert.ok(
            !lastMessage.includes('项目路径规则自动加载：.claude/rules/frontend.md'),
            'frontend.md is not re-injected when reading desktop file',
          );
          sendModelReply(res, model, 'Real repository rules E2E verified.');
        }
      });

      const store = new Store(join(root, 'data'));
      try {
        const permissions = new PermissionService(store);
        const files = new FileRecords(store);
        const runner = new AgentRunner(store, permissions, files);
        const project = store.put('projects', {
          id: randomUUID(),
          name: 'atelier-handoff-real',
          path: repoRoot,
          branch: 'main',
          available: true,
          createdAt: now(),
        });
        const session = store.put('sessions', {
          id: randomUUID(),
          projectId: project.id,
          title: 'real-repo-e2e',
          status: 'active',
          sdkSessionId: null,
          createdAt: now(),
          updatedAt: now(),
          draft: emptyDraft(),
        });
        const run = store.put('runs', {
          id: randomUUID(),
          sessionId: session.id,
          projectId: project.id,
          prompt: 'Inspect frontend and desktop entrypoints',
          mode: 'readonly',
          executor: 'project-v1',
          status: 'queued',
          attachmentIds: [],
          config: {
            gateway: gateway.url,
            model,
            limitExecution: false,
            maxTurns: 10,
            timeoutMs: 30_000,
          },
          createdAt: now(),
          startedAt: null,
          endedAt: null,
          reason: null,
          error: null,
          retryOf: null,
          contextPaths: [],
          usage: null,
          plan: [],
        });
        await runner.start(run, 'Inspect frontend and desktop entrypoints');
        assert.deepEqual(gateway.errors, []);
        assert.equal(store.get('runs', run.id).status, 'completed');
        assert.equal(gateway.getStages(), 3);
      } finally {
        store.close();
        await gateway.close();
      }
    });
  },
);

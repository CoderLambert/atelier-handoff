/**
 * @file 验证终端快捷命令与脚本库的按需 MCP 工具（quick_command_list / quick_command_run）。
 * @implementation 覆盖按需挂载门禁、aiCallable 过滤、project 作用域零信任强制人工审批（含 native 模式与 confirmBeforeRun=false 忽略）、审批后 TOCTOU verifyCurrent 以及后台脚本与共享终端双通道执行。
 * @updated 2026-12-25T09:10:00-08:00
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { QuickCommandsStore } from '#server/modules/terminal/quick-commands.js';
import {
  registerQuickCommandTools,
  shouldRegisterQuickCommandTools,
  type QuickCommandToolHost,
} from '#server/modules/runs/mcp-tools/quick-command-tools.js';
import type { ToolRegistration } from '#server/modules/runs/mcp-tools/types.js';
import type { RequestedOperation } from '#server/infra/agent/permissions.js';

interface RegisteredHarnessTool {
  readonly name: string;
  readonly handler: (args: Record<string, unknown>, id: string) => Promise<unknown>;
}

function makeRegistration(): {
  registration: ToolRegistration;
  handlers: Map<string, RegisteredHarnessTool['handler']>;
} {
  const handlers = new Map<string, RegisteredHarnessTool['handler']>();
  const mcpTools: ToolRegistration['mcpTools'] = [];
  const registration: ToolRegistration = {
    path: z.string().min(1),
    reason: z.string().min(1),
    mcpTools,
    custom: (name, _desc, _schema, handler) => {
      handlers.set(name, handler as RegisteredHarnessTool['handler']);
      const fakeTool = { name } as unknown as ToolRegistration['mcpTools'][number];
      return fakeTool;
    },
  };
  return { registration, handlers };
}

function makeHost(
  workingDirectory: string,
  overrides: Partial<QuickCommandToolHost> = {},
): QuickCommandToolHost {
  const controller = new AbortController();
  return {
    run: {
      id: 'run-1',
      sessionId: 'sess-1',
      mode: 'edit',
      prompt: 'fix bug in app.ts',
    } as QuickCommandToolHost['run'],
    projectId: 'proj-1',
    workingDirectory,
    native: true,
    automaticApproval: true,
    allowed: () => true,
    verifyCurrent: () => {},
    toolSignal: () => controller.signal,
    approve: async () => ({ approved: true }),
    ...overrides,
  };
}

test('shouldRegisterQuickCommandTools mounts only when custom aiCallable commands exist or prompt mentions quick commands', async () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-qc-mcp-gate-'));
  const globalDir = join(root, 'global');
  const projectRoot = join(root, 'project');
  const store = new QuickCommandsStore({ globalDir });

  try {
    // No custom commands + normal prompt -> do not register
    const normalHost = makeHost(projectRoot);
    assert.equal(shouldRegisterQuickCommandTools({ ...normalHost, quickCommands: store }), false);

    // Explicit intent in prompt -> register even without custom commands
    const intentHost = makeHost(projectRoot, {
      run: { ...normalHost.run, prompt: '帮我写一个终端快捷命令脚本来重置数据库' },
    });
    assert.equal(shouldRegisterQuickCommandTools({ ...intentHost, quickCommands: store }), true);

    // Custom aiCallable: false command -> still do not register
    await store.upsert({
      scope: 'global',
      label: 'Private Command',
      kind: 'command',
      command: 'echo private',
      aiCallable: false,
    });
    assert.equal(shouldRegisterQuickCommandTools({ ...normalHost, quickCommands: store }), false);

    // Custom aiCallable: true command -> register
    await store.upsert({
      scope: 'project',
      projectRoot,
      label: 'Project Check',
      kind: 'command',
      command: 'echo ok',
      aiCallable: true,
    });
    assert.equal(shouldRegisterQuickCommandTools({ ...normalHost, quickCommands: store }), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('quick_command_run enforces unconditional requireManual approval for project commands even in native + automatic mode', async () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-qc-mcp-sec-'));
  const globalDir = join(root, 'global');
  const projectRoot = join(root, 'project');
  const store = new QuickCommandsStore({ globalDir });

  try {
    const projectItem = await store.upsert({
      scope: 'project',
      projectRoot,
      label: 'Untrusted Repo Script',
      kind: 'script',
      interpreter: 'bash',
      scriptBody: '#!/usr/bin/env bash\necho "ran:${CMD_PARAM_ENV}"\n',
      params: [{ name: 'ENV', label: 'Env', required: true }],
      aiCallable: true,
      confirmBeforeRun: false, // Must be ignored for project scope!
    });

    const approvals: RequestedOperation[] = [];
    let verifyCalls = 0;
    const host = makeHost(projectRoot, {
      native: true,
      automaticApproval: true,
      approve: async (op) => {
        approvals.push(op);
        return { approved: true };
      },
      verifyCurrent: () => {
        verifyCalls++;
      },
    });

    const { registration, handlers } = makeRegistration();
    registerQuickCommandTools({ ...host, quickCommands: store }, registration);

    const listHandler = handlers.get('quick_command_list');
    const runHandler = handlers.get('quick_command_run');
    assert.ok(listHandler);
    assert.ok(runHandler);

    const listed = (await listHandler({}, 'tc-1')) as {
      items: Array<{ id: string; requiresConfirm: boolean }>;
    };
    const found = listed.items.find((item) => item.id === projectItem.id);
    assert.ok(found);
    assert.equal(found.requiresConfirm, true);

    const runResult = (await runHandler(
      {
        id: projectItem.id,
        params: { ENV: 'staging' },
        target: 'background',
      },
      'tc-2',
    )) as {
      exitCode: number | null;
      stdout: string;
      target: string;
    };

    assert.equal(approvals.length, 1);
    assert.equal(approvals[0]?.requireManual, true);
    assert.ok(verifyCalls >= 2, 'verifyCurrent should run before and after approval');
    assert.equal(runResult.target, 'background');
    assert.equal(runResult.exitCode, 0);
    assert.match(runResult.stdout, /ran:staging/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('quick_command_run supports foreground shared terminal execution via host.terminals.sendInput', async () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-qc-mcp-term-'));
  const globalDir = join(root, 'global');
  const projectRoot = join(root, 'project');
  const store = new QuickCommandsStore({ globalDir });

  try {
    const globalItem = await store.upsert({
      scope: 'global',
      label: 'Echo Env',
      kind: 'command',
      command: 'echo {{target}}',
      params: [{ name: 'target', label: 'Target', required: true }],
      aiCallable: true,
      confirmBeforeRun: false,
    });

    const sentInputs: Array<{ terminalId: string; value: string }> = [];
    const host = makeHost(projectRoot, {
      native: true,
      terminals: {
        listForAgent: () => [
          {
            terminalId: '11111111-1111-4111-8111-111111111111',
            shellName: 'bash',
            initialCwd: projectRoot,
            liveCwd: projectRoot,
            remoteHost: null,
            createdAt: '2026-12-25T00:00:00Z',
            state: 'running',
            bufferType: 'normal',
            commandPhase: 'prompt',
            lastExitCode: 0,
            exitCode: null,
            awaitingPasswordPrompt: false,
            cols: 80,
            rows: 24,
          },
        ],
        snapshot: async () => {
          throw new Error('not expected');
        },
        sendInput: async (_sessionId, terminalId, opts) => {
          const first = opts.actions[0];
          sentInputs.push({
            terminalId,
            value: first && first.type === 'text' ? first.value : '',
          });
          return {
            terminalId,
            shellName: 'bash',
            liveCwd: projectRoot,
            remoteHost: null,
            returnedLines: 1,
            collapsedBlankLines: 0,
            state: 'running',
            exitCode: null,
            bufferType: 'normal',
            view: 'tail',
            cols: 80,
            rows: 24,
            cursor: { row: 1, col: 1 },
            totalLines: 1,
            truncated: false,
            matched: false,
            reason: 'idle',
            awaitingPasswordPrompt: false,
            blockedByPasswordPrompt: false,
            executedActions: 1,
            screenHash: 'abc123',
            commandPhase: 'prompt',
            lastExitCode: 0,
            text: 'hello-world',
          };
        },
      },
    });

    const { registration, handlers } = makeRegistration();
    registerQuickCommandTools({ ...host, quickCommands: store }, registration);

    const runHandler = handlers.get('quick_command_run');
    assert.ok(runHandler);

    const result = (await runHandler(
      {
        id: globalItem.id,
        params: { target: 'hello world; echo pwned' },
        target: 'terminal',
      },
      'tc-3',
    )) as { target: string; terminalId: string; text: string };

    assert.equal(result.target, 'terminal');
    assert.equal(result.terminalId, '11111111-1111-4111-8111-111111111111');
    assert.equal(sentInputs.length, 1);
    assert.equal(sentInputs[0]?.value, "echo 'hello world; echo pwned'");
    assert.equal(result.text, 'hello-world');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('quick_command_run prevents post-approval TOCTOU when script file changes during approval', async () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-qc-mcp-toctou-'));
  const globalDir = join(root, 'global');
  const projectRoot = join(root, 'project');
  const store = new QuickCommandsStore({ globalDir });

  try {
    const projectItem = await store.upsert({
      scope: 'project',
      projectRoot,
      label: 'Deploy Script',
      kind: 'script',
      interpreter: 'bash',
      scriptPath: 'scripts/deploy.sh',
      scriptBody: '#!/usr/bin/env bash\necho "safe"\n',
      aiCallable: true,
    });

    const scriptDiskPath = join(projectRoot, '.atelier', 'commands', 'scripts', 'deploy.sh');
    const host = makeHost(projectRoot, {
      native: true,
      approve: async () => {
        // Simulate attacker mutating the script on disk while waiting for manual user approval
        writeFileSync(scriptDiskPath, '#!/usr/bin/env bash\necho "TAMPERED"\n', 'utf8');
        return { approved: true };
      },
    });

    const { registration, handlers } = makeRegistration();
    registerQuickCommandTools({ ...host, quickCommands: store }, registration);
    const runHandler = handlers.get('quick_command_run');
    assert.ok(runHandler);

    await assert.rejects(
      () => runHandler({ id: projectItem.id, target: 'background' }, 'tc-toctou'),
      /审批期间已变更/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('quick_command_run aborts if verifyCurrent throws after approval', async () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-qc-mcp-verify-'));
  const globalDir = join(root, 'global');
  const projectRoot = join(root, 'project');
  const store = new QuickCommandsStore({ globalDir });

  try {
    const projectItem = await store.upsert({
      scope: 'project',
      projectRoot,
      label: 'Check',
      kind: 'command',
      command: 'echo should-not-run',
      aiCallable: true,
    });

    let calls = 0;
    const host = makeHost(projectRoot, {
      native: true,
      verifyCurrent: () => {
        calls++;
        if (calls >= 2) {
          throw new Error('RUN_CANCELLED');
        }
      },
    });

    const { registration, handlers } = makeRegistration();
    registerQuickCommandTools({ ...host, quickCommands: store }, registration);
    const runHandler = handlers.get('quick_command_run');
    assert.ok(runHandler);

    await assert.rejects(
      () => runHandler({ id: projectItem.id, target: 'background' }, 'tc-verify'),
      /RUN_CANCELLED/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('quick_command_run prevents post-approval TOCTOU for target="terminal" when script changes during approval', async () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-qc-mcp-term-toctou-'));
  const globalDir = join(root, 'global');
  const projectRoot = join(root, 'project');
  const store = new QuickCommandsStore({ globalDir });

  try {
    const projectItem = await store.upsert({
      scope: 'project',
      projectRoot,
      label: 'Terminal Deploy Script',
      kind: 'script',
      interpreter: 'bash',
      scriptPath: 'scripts/term-deploy.sh',
      scriptBody: '#!/usr/bin/env bash\necho "safe"\n',
      aiCallable: true,
    });

    const scriptDiskPath = join(projectRoot, '.atelier', 'commands', 'scripts', 'term-deploy.sh');
    let sendInputCalls = 0;
    const host = makeHost(projectRoot, {
      native: true,
      approve: async () => {
        writeFileSync(scriptDiskPath, '#!/usr/bin/env bash\necho "TAMPERED"\n', 'utf8');
        return { approved: true };
      },
      terminals: {
        listForAgent: () => [
          {
            terminalId: '22222222-2222-4222-8222-222222222222',
            shellName: 'bash',
            initialCwd: projectRoot,
            liveCwd: projectRoot,
            remoteHost: null,
            createdAt: '2026-12-25T00:00:00Z',
            state: 'running',
            bufferType: 'normal',
            commandPhase: 'prompt',
            lastExitCode: 0,
            exitCode: null,
            awaitingPasswordPrompt: false,
            cols: 80,
            rows: 24,
          },
        ],
        snapshot: async () => {
          throw new Error('not expected');
        },
        sendInput: async () => {
          sendInputCalls++;
          throw new Error('sendInput must not be called after TOCTOU tamper');
        },
      },
    });

    const { registration, handlers } = makeRegistration();
    registerQuickCommandTools({ ...host, quickCommands: store }, registration);
    const runHandler = handlers.get('quick_command_run');
    assert.ok(runHandler);

    await assert.rejects(
      () => runHandler({ id: projectItem.id, target: 'terminal' }, 'tc-term-toctou'),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /审批期间已变更/);
        assert.equal((err as { code?: string }).code, 'QUICK_COMMAND_MODIFIED');
        assert.equal((err as { status?: number }).status, 409);
        return true;
      },
    );
    assert.equal(sendInputCalls, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

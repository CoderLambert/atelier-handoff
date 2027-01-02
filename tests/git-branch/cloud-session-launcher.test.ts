/**
 * @file 验证云端会话启动器（以 Gemini Web 为例）与多标签浏览器协议的底层能力。
 * @implementation 覆盖多标签协议校验、精确任务开关匹配（防侧栏污染）、标题回退核验与诊断输出、跨标签草稿清理防串扰及错峰批量调度。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, test } from 'node:test';
import { createCloudSessionRoutes } from '../../server/http/cloud-sessions/routes.js';
import {
  desktopBrowserCallSchema,
  desktopBrowserProtocolVersion,
} from '../../shared/desktop/browser.js';
import {
  claudeWebProvider,
  cloudSessionProviders,
  geminiWebProvider,
  launchCloudSession,
  launchCloudSessionBatch,
  parseOpenTabResult,
  parseSnapshotFirstRef,
  type CloudSessionBrowserDriver,
  type CloudSessionDriverCall,
} from '../../server/modules/cloud-sessions/index.js';

describe('desktop browser multi-tab & long-prompt protocol', () => {
  test('accepts browser_open_tab call with url and activate option', () => {
    const parsed = desktopBrowserCallSchema.safeParse({
      type: 'desktop-browser-call',
      protocolVersion: desktopBrowserProtocolVersion,
      id: randomUUID(),
      projectId: randomUUID(),
      runId: randomUUID(),
      name: 'browser_open_tab',
      args: {
        url: 'https://gemini.google.com/app',
        waitUntil: 'domcontentloaded',
        activate: true,
      },
    });
    assert.equal(parsed.success, true);
  });

  test('accepts optional tabId on browser_type and prompts longer than 4000 chars', () => {
    const tabId = randomUUID();
    const longPrompt = 'Task context line.\n'.repeat(400); // ~7600 chars
    const parsed = desktopBrowserCallSchema.safeParse({
      type: 'desktop-browser-call',
      protocolVersion: desktopBrowserProtocolVersion,
      id: randomUUID(),
      projectId: randomUUID(),
      runId: randomUUID(),
      tabId,
      name: 'browser_type',
      args: {
        target: 'r1-1',
        text: longPrompt,
        submit: false,
      },
    });
    assert.equal(parsed.success, true);
    if (parsed.success) {
      assert.equal(parsed.data.tabId, tabId);
    }
  });
});

describe('gemini-web provider URL classification and parsers', () => {
  test('distinguishes entry URL, conversation session URL, and Google sign-in wall', () => {
    assert.equal(
      geminiWebProvider.isAuthWallUrl('https://accounts.google.com/v3/signin/identifier'),
      true,
    );
    assert.equal(geminiWebProvider.isAuthWallUrl('https://gemini.google.com/app'), false);

    assert.equal(geminiWebProvider.extractSessionUrl('https://gemini.google.com/app'), undefined);
    assert.equal(
      geminiWebProvider.extractSessionUrl('https://gemini.google.com/app/8f3a92c1b4d0e712'),
      'https://gemini.google.com/app/8f3a92c1b4d0e712',
    );
    assert.equal(
      geminiWebProvider.extractSessionUrl('https://gemini.google.com/gem/coding-partner/99ab12cd'),
      'https://gemini.google.com/gem/coding-partner/99ab12cd',
    );
  });

  test('parses tabId and url from browser_open_tab output and ref from snapshot output', () => {
    const tabId = randomUUID();
    const openParsed = parseOpenTabResult(
      `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
    );
    assert.deepEqual(openParsed, {
      tabId,
      url: 'https://gemini.google.com/app',
      title: 'Gemini',
    });

    const snapText = [
      'url: https://gemini.google.com/app',
      'title: Gemini',
      'matches: 1',
      '- textbox "Enter a prompt here" [ref=r2-1] [editable]',
    ].join('\n');
    assert.equal(parseSnapshotFirstRef(snapText), 'r2-1');
    assert.equal(
      parseSnapshotFirstRef(
        'url: https://gemini.google.com/app\ntitle: Gemini\n(no matching elements)',
      ),
      undefined,
    );
  });
});

describe('launchCloudSession', () => {
  test('prefill mode opens a dedicated tab, locates textbox semantically, and injects prompt without submitting', async () => {
    const tabId = randomUUID();
    const calls: CloudSessionDriverCall[] = [];
    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        calls.push(call);
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          return {
            text: [
              'url: https://gemini.google.com/app',
              'title: Gemini',
              'matches: 1',
              '- textbox "Ask Gemini" [ref=r1-1] [editable]',
            ].join('\n'),
          };
        }
        if (call.name === 'browser_type') {
          return {
            text: '已输入文本。\n当前地址：https://gemini.google.com/app\n页面标题：Gemini',
          };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const result = await launchCloudSession(
      {
        branchName: 'feat/ide-media-preview',
        promptText: 'Implement media preview panel for images and videos.',
        provider: geminiWebProvider,
        mode: 'prefill',
        pollIntervalMs: 1,
      },
      driver,
    );

    assert.equal(result.status, 'prefilled');
    assert.equal(result.tabId, tabId);
    assert.equal(result.branchName, 'feat/ide-media-preview');
    assert.equal(result.currentUrl, 'https://gemini.google.com/app');
    assert.equal(calls.length, 4);
    assert.equal(calls[0]?.name, 'browser_open_tab');
    assert.equal(calls[1]?.tabId, tabId);
    assert.equal(calls[2]?.name, 'browser_snapshot');
    assert.equal(calls[2]?.args.rootRef, 'r1-1');
    assert.equal(calls[3]?.name, 'browser_type');
    assert.equal(calls[3]?.tabId, tabId);
    assert.equal(calls[3]?.args.submit, false);
  });

  test('auto-send mode clicks Send button and captures newly generated Gemini session URL', async () => {
    const tabId = randomUUID();
    let snapshotCount = 0;
    const calls: CloudSessionDriverCall[] = [];
    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        calls.push(call);
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          if (call.args.rootRef) {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\n- textbox "Ask Gemini" [ref=r1-1] [editable]',
            };
          }
          snapshotCount += 1;
          if (snapshotCount === 1) {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "Ask Gemini" [ref=r1-1] [editable]',
            };
          }
          if (snapshotCount === 2) {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- button "Send message" [ref=r2-1]',
            };
          }
          return {
            text: 'url: https://gemini.google.com/app/77aabbcc1122\ntitle: Media Preview Task\n(no matching elements)',
          };
        }
        if (call.name === 'browser_type') {
          return {
            text: '已输入文本。\n当前地址：https://gemini.google.com/app\n页面标题：Gemini',
          };
        }
        if (call.name === 'browser_click') {
          return {
            text: '已点击目标元素。\n当前地址：https://gemini.google.com/app\n页面标题：Gemini',
          };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const result = await launchCloudSession(
      {
        branchName: 'feat/ide-unknown-languages',
        promptText: 'Add unknown language fallback for .conf and Dockerfile.',
        provider: geminiWebProvider,
        mode: 'auto-send',
        pollIntervalMs: 1,
      },
      driver,
    );

    assert.equal(result.status, 'sent');
    assert.equal(result.tabId, tabId);
    assert.equal(result.sessionUrl, 'https://gemini.google.com/app/77aabbcc1122');
    assert.ok(calls.some((c) => c.name === 'browser_click' && c.tabId === tabId));
  });

  test('detects Google login redirect and stops with needs_human_auth', async () => {
    const tabId = randomUUID();
    const calls: CloudSessionDriverCall[] = [];
    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        calls.push(call);
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://accounts.google.com/v3/signin/identifier\n页面标题：Sign in`,
          };
        }
        throw new Error(`Should not invoke ${call.name} after auth wall`);
      },
    };

    const result = await launchCloudSession(
      {
        branchName: 'feat/ide-terminal-auto-create',
        promptText: 'Auto-create bottom terminal when none exists.',
        provider: geminiWebProvider,
        mode: 'prefill',
        pollIntervalMs: 1,
      },
      driver,
    );

    assert.equal(result.status, 'needs_human_auth');
    assert.equal(result.tabId, tabId);
    assert.equal(calls.length, 1);
  });

  test('falls back to clipboard status when editable textbox cannot be found', async () => {
    const tabId = randomUUID();
    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          return {
            text: 'url: https://gemini.google.com/app\ntitle: Gemini\n(no matching elements)',
          };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const result = await launchCloudSession(
      {
        branchName: 'feat/dom-changed',
        promptText: 'Prompt that must be preserved for clipboard fallback.',
        provider: geminiWebProvider,
        mode: 'prefill',
        maxInputAttempts: 2,
        pollIntervalMs: 1,
      },
      driver,
    );

    assert.equal(result.status, 'fallback_clipboard');
    assert.equal(result.tabId, tabId);
    assert.equal(result.promptText, 'Prompt that must be preserved for clipboard fallback.');
  });
  test('uses refreshed ref from rootRef snapshot when CDP clears prior revision refs before browser_type', async () => {
    const tabId = randomUUID();
    let revision = 0;
    const activeRefs = new Set<string>();
    const typedTargets: string[] = [];

    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          const rootRef = typeof call.args.rootRef === 'string' ? call.args.rootRef : undefined;
          if (rootRef) {
            if (!activeRefs.has(rootRef)) {
              throw new Error('该页面引用已失效，请重新读取页面。');
            }
            // Mirror desktop/browser/cdp-snapshot.mts:430 (refs.clear() + new revision ref).
            revision += 1;
            activeRefs.clear();
            const refreshed = `r${revision}-1`;
            activeRefs.add(refreshed);
            return {
              text: [
                'url: https://gemini.google.com/app',
                'title: Gemini',
                `- textbox "Enter a prompt here" [ref=${refreshed}] [editable]`,
              ].join('\n'),
            };
          }
          revision += 1;
          activeRefs.clear();
          const foundRef = `r${revision}-1`;
          activeRefs.add(foundRef);
          return {
            text: [
              'url: https://gemini.google.com/app',
              'title: Gemini',
              'matches: 1',
              `- textbox "Enter a prompt here" [ref=${foundRef}] [editable]`,
            ].join('\n'),
          };
        }
        if (call.name === 'browser_type') {
          const target = String(call.args.target ?? call.args.ref ?? '');
          typedTargets.push(target);
          if (!activeRefs.has(target)) {
            throw new Error('该页面引用已失效，请重新读取页面。');
          }
          return { text: 'url: https://gemini.google.com/app\n已输入文本。' };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const res = await launchCloudSession(
      {
        branchName: 'fix/arch-w1/t01-terminal-query-api',
        promptText: 'Implement T01 with TDD.',
        provider: geminiWebProvider,
        mode: 'prefill',
        pollIntervalMs: 1,
      },
      driver,
    );

    assert.equal(res.status, 'prefilled');
    assert.deepEqual(typedTargets, ['r2-1']);
  });
});

describe('launchCloudSessionBatch', () => {
  test('launches multiple branch sessions serially with stagger and isolates per-task issues', async () => {
    const sleepCalls: number[] = [];
    const createdTabIds: string[] = [];
    let openIndex = 0;

    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          openIndex += 1;
          const tabId = randomUUID();
          createdTabIds.push(tabId);
          if (openIndex === 2) {
            return {
              text: `tabId: ${tabId}\n已打开 https://accounts.google.com/v3/signin\n页面标题：Sign in`,
            };
          }
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          return {
            text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "Ask Gemini" [ref=r1-1] [editable]',
          };
        }
        if (call.name === 'browser_type') {
          return {
            text: '已输入文本。\n当前地址：https://gemini.google.com/app\n页面标题：Gemini',
          };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const results = await launchCloudSessionBatch(
      [
        {
          branchName: 'feat/task-1',
          promptText: 'Prompt 1',
          provider: geminiWebProvider,
          mode: 'prefill',
          pollIntervalMs: 1,
        },
        {
          branchName: 'feat/task-2',
          promptText: 'Prompt 2',
          provider: geminiWebProvider,
          mode: 'prefill',
          pollIntervalMs: 1,
        },
        {
          branchName: 'feat/task-3',
          promptText: 'Prompt 3',
          provider: geminiWebProvider,
          mode: 'prefill',
          pollIntervalMs: 1,
        },
      ],
      driver,
      {
        staggerMs: 1500,
        sleep: async (ms) => {
          sleepCalls.push(ms);
        },
      },
    );

    assert.equal(results.length, 3);
    assert.equal(results[0]?.status, 'prefilled');
    assert.equal(results[1]?.status, 'needs_human_auth');
    assert.equal(results[2]?.status, 'prefilled');
    assert.equal(new Set(results.map((r) => r.tabId)).size, 3);
    assert.deepEqual(sleepCalls, [1500, 1500]);
  });
});

describe('POST /api/cloud-sessions/launch route', () => {
  test('validates payload and dispatches batch launch via injected driver', async () => {
    const tabId = randomUUID();
    const projectId = randomUUID();
    const handler = createCloudSessionRoutes({
      createDriver: () => ({
        async invoke(call) {
          if (call.name === 'browser_open_tab') {
            return {
              text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
            };
          }
          if (call.name === 'browser_snapshot') {
            const find = call.args.find as { name?: string; editable?: boolean } | undefined;
            if (find?.name === '任务') {
              return {
                text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- tab "任务" [ref=r1-1] [selected]',
              };
            }
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "需要我为你做些什么？" [ref=r2-1] [editable]',
            };
          }
          if (call.name === 'browser_click') {
            return {
              text: '已点击目标元素。\n当前地址：https://gemini.google.com/app\n页面标题：Gemini',
            };
          }
          if (call.name === 'browser_type') {
            return {
              text: '已输入文本。\n当前地址：https://gemini.google.com/app\n页面标题：Gemini',
            };
          }
          throw new Error(`Unexpected call: ${call.name}`);
        },
      }),
    });

    const payload = JSON.stringify({
      projectId,
      providerId: 'gemini-web',
      mode: 'prefill',
      staggerMs: 0,
      tasks: [{ branchName: 'feat/route-smoke', promptText: 'Hello Gemini Web' }],
    });
    const req = Object.assign(Readable.from([Buffer.from(payload)]), {
      headers: { 'content-type': 'application/json' },
    }) as unknown as IncomingMessage;
    let statusCode = 0;
    let bodyText = '';
    const mockRes = {
      writableEnded: false,
      on() {
        return mockRes;
      },
      once() {
        return mockRes;
      },
      off() {
        return mockRes;
      },
      removeListener() {
        return mockRes;
      },
      writeHead(code: number) {
        statusCode = code;
        return mockRes;
      },
      end(chunk?: string | Buffer) {
        if (chunk) bodyText += chunk.toString();
        mockRes.writableEnded = true;
      },
    };
    const res = mockRes as unknown as ServerResponse;

    const handled = await handler({
      req,
      res,
      method: 'POST',
      parts: ['api', 'cloud-sessions', 'launch'],
      url: new URL('http://localhost/api/cloud-sessions/launch'),
    });

    assert.equal(handled, true);
    assert.equal(statusCode, 200);
    const parsed = JSON.parse(bodyText) as { results: Array<{ status: string; tabId?: string }> };
    assert.equal(parsed.results.length, 1);
    assert.equal(parsed.results[0]?.status, 'prefilled');
    assert.equal(parsed.results[0]?.tabId, tabId);
  });
});

describe('send button matching & disabled-button filtering', () => {
  test('parseSnapshotFirstRef skips disabled elements and picks the first enabled ref', () => {
    const snapText = [
      'url: https://gemini.google.com/app',
      'title: Gemini',
      'matches: 2; showing 2.',
      '- button "提交" [ref=r3-1] [disabled]',
      '- button "提交" [ref=r3-2]',
    ].join('\n');
    assert.equal(parseSnapshotFirstRef(snapText), 'r3-2');
  });

  test('geminiWebProvider includes Chinese 提交 query for send button', () => {
    assert.ok(
      geminiWebProvider.sendButtonFindQueries.some((q) => q.role === 'button' && q.name === '提交'),
    );
  });
});

describe('task mode switching (对话 / 任务)', () => {
  test('clicks 任务 mode toggle before injecting prompt when sessionKind is task', async () => {
    const tabId = randomUUID();
    const callOrder: string[] = [];
    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          callOrder.push('open_tab');
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          const find = call.args.find as { name?: string; editable?: boolean } | undefined;
          if (find?.name === '任务') {
            callOrder.push('find_task_mode');
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- button "任务" [ref=r1-1]',
            };
          }
          if (find?.editable) {
            callOrder.push('find_textbox');
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "需要我为你做些什么？" [ref=r2-1] [editable]',
            };
          }
          return {
            text: 'url: https://gemini.google.com/app\ntitle: Gemini\n(no matching elements)',
          };
        }
        if (call.name === 'browser_click') {
          callOrder.push(`click:${String(call.args.target)}`);
          return {
            text: '已点击目标元素。\n当前地址：https://gemini.google.com/app\n页面标题：Gemini',
          };
        }
        if (call.name === 'browser_type') {
          callOrder.push(`type:${String(call.args.target)}`);
          return {
            text: '已输入文本。\n当前地址：https://gemini.google.com/app\n页面标题：Gemini',
          };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const result = await launchCloudSession(
      {
        branchName: 'feat/task-mode-test',
        promptText: 'Run in task mode',
        provider: geminiWebProvider,
        sessionKind: 'task',
        mode: 'prefill',
        pollIntervalMs: 1,
      },
      driver,
    );

    assert.equal(result.status, 'prefilled');
    assert.deepEqual(callOrder, [
      'open_tab',
      'find_task_mode',
      'click:r1-1',
      'find_task_mode',
      'find_textbox',
      'type:r2-1',
    ]);
  });

  test('waits beyond 3 attempts for slow SPA hydration of 任务 toggle and fails closed in auto-send if toggle never appears', async () => {
    const tabId = randomUUID();
    let taskFindRound = 0;
    let clickedTask = false;
    const slowDriver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          const find = call.args.find as
            | { role?: string; name?: string; editable?: boolean }
            | undefined;
          if (find?.role === 'tab' && find?.name === '任务') {
            taskFindRound += 1;
            if (taskFindRound >= 4) {
              return {
                text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- tab "任务" [ref=r4-1]',
              };
            }
          }
          if (find?.editable) {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "需要我为你做些什么？" [ref=r5-1] [editable]',
            };
          }
          return {
            text: 'url: https://gemini.google.com/app\ntitle: Gemini\n(no matching elements)',
          };
        }
        if (call.name === 'browser_click') {
          if (call.args.target === 'r4-1') clickedTask = true;
          return { text: '已点击目标元素。\n当前地址：https://gemini.google.com/app' };
        }
        if (call.name === 'browser_type') {
          return { text: '已输入文本。\n当前地址：https://gemini.google.com/app' };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const okRes = await launchCloudSession(
      {
        branchName: 'fix/w1/t01-slow-hydrate',
        promptText: 'Run task',
        provider: geminiWebProvider,
        sessionKind: 'task',
        mode: 'prefill',
        pollIntervalMs: 1,
      },
      slowDriver,
    );
    assert.equal(okRes.status, 'prefilled');
    assert.equal(clickedTask, true);

    // Fail-closed: if 任务 toggle never appears, must NOT type or submit into plain chat mode.
    let typedInPlainChat = false;
    let submittedInPlainChat = false;
    const missingToggleDriver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          const find = call.args.find as { editable?: boolean } | undefined;
          if (find?.editable) {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "问问 Gemini" [ref=r2-1] [editable]',
            };
          }
          return {
            text: 'url: https://gemini.google.com/app\ntitle: Gemini\n(no matching elements)',
          };
        }
        if (call.name === 'browser_type') {
          typedInPlainChat = true;
          return { text: '已输入文本。\n当前地址：https://gemini.google.com/app' };
        }
        if (call.name === 'browser_click' || call.name === 'browser_press_key') {
          submittedInPlainChat = true;
          return { text: 'url: https://gemini.google.com/app' };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const blockedRes = await launchCloudSession(
      {
        branchName: 'fix/w1/t02-missing-toggle',
        promptText: 'Run task',
        provider: geminiWebProvider,
        sessionKind: 'task',
        mode: 'auto-send',
        maxInputAttempts: 2,
        pollIntervalMs: 1,
      },
      missingToggleDriver,
    );
    assert.equal(blockedRes.status, 'fallback_clipboard');
    assert.equal(typedInPlainChat, false);
    assert.equal(submittedInPlainChat, false);
    assert.match(blockedRes.message, /任务/);
  });
});

import { cloudSessionLaunchResponseSchema } from '../../shared/desktop/cloud-sessions.js';

describe('T0 Guardrails: UT-02 (origin allowlists), UT-03 (task mode toggle), UT-04 (rootRef dedup)', () => {
  test('UT-02: rejects non-writeOrigin entryUrl and declares split writeOrigins/navigationOrigins', async () => {
    assert.deepEqual(geminiWebProvider.writeOrigins, ['https://gemini.google.com']);
    assert.ok(geminiWebProvider.navigationOrigins.includes('https://gemini.google.com'));
    assert.ok(geminiWebProvider.navigationOrigins.includes('https://accounts.google.com'));
    assert.ok(geminiWebProvider.navigationOrigins.includes('https://myaccount.google.com'));

    let invoked = false;
    const driver: CloudSessionBrowserDriver = {
      async invoke() {
        invoked = true;
        return { text: '' };
      },
    };
    const res = await launchCloudSession(
      {
        branchName: 'feat/evil',
        promptText: 'secret prompt',
        provider: geminiWebProvider,
        entryUrl: 'https://evil.example.com/phish',
      },
      driver,
    );
    assert.equal(res.status, 'failed');
    assert.equal(invoked, false);
  });

  test('UT-03: skips clicking task mode toggle when already [selected] or [pressed]', async () => {
    const tabId = randomUUID();
    const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        calls.push({ name: call.name, args: call.args });
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          const find = call.args.find as { name?: string; editable?: boolean } | undefined;
          if (find?.name === '任务') {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- tab "任务" [ref=r1-1] [selected]',
            };
          }
          if (find?.editable) {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "需要我为你做些什么？" [ref=r2-1] [editable]',
            };
          }
          return {
            text: 'url: https://gemini.google.com/app\ntitle: Gemini\n- textbox "需要我为你做些什么？" [ref=r2-1] [editable]',
          };
        }
        if (call.name === 'browser_type') {
          return {
            text: '已输入文本。\n当前地址：https://gemini.google.com/app\n页面标题：Gemini',
          };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const res = await launchCloudSession(
      {
        branchName: 'feat/already-task',
        promptText: 'Build feature X',
        provider: geminiWebProvider,
        sessionKind: 'task',
        mode: 'prefill',
        pollIntervalMs: 1,
      },
      driver,
    );
    assert.equal(res.status, 'prefilled');
    assert.equal(calls.filter((c) => c.name === 'browser_click').length, 0);
  });

  test('UT-04: rootRef prompt state skips already_present, uses clear:false on empty, clear:true on other draft', async () => {
    const prompt =
      'Implement the branch wave scheduler with adaptive backoff and actionable event gating.';
    const makeDriver = (rootSnapText: string) => {
      const tabId = randomUUID();
      const typeCalls: Array<Record<string, unknown>> = [];
      const driver: CloudSessionBrowserDriver = {
        async invoke(call) {
          if (call.name === 'browser_open_tab') {
            return {
              text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
            };
          }
          if (call.name === 'browser_snapshot') {
            if (call.args.rootRef) {
              return { text: rootSnapText };
            }
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "Ask Gemini" [ref=r1-1] [editable]',
            };
          }
          if (call.name === 'browser_type') {
            typeCalls.push(call.args);
            return {
              text: '已输入文本。\n当前地址：https://gemini.google.com/app\n页面标题：Gemini',
            };
          }
          throw new Error(`Unexpected call: ${call.name}`);
        },
      };
      return { driver, typeCalls };
    };

    // Case 1: already_present -> skip browser_type
    const c1 = makeDriver(
      `url: https://gemini.google.com/app\ntitle: Gemini\n- textbox "Ask Gemini" [ref=r1-1] [editable]\n  - text "${prompt}"`,
    );
    const r1 = await launchCloudSession(
      {
        branchName: 'feat/dedup-1',
        promptText: prompt,
        provider: geminiWebProvider,
        mode: 'prefill',
        pollIntervalMs: 1,
      },
      c1.driver,
    );
    assert.equal(r1.status, 'prefilled');
    assert.equal(c1.typeCalls.length, 0);

    // Case 2: empty -> clear: false
    const c2 = makeDriver(
      'url: https://gemini.google.com/app\ntitle: Gemini\n- textbox "Ask Gemini" [ref=r1-1] [editable]',
    );
    const r2 = await launchCloudSession(
      {
        branchName: 'feat/dedup-2',
        promptText: prompt,
        provider: geminiWebProvider,
        mode: 'prefill',
        pollIntervalMs: 1,
      },
      c2.driver,
    );
    assert.equal(r2.status, 'prefilled');
    assert.equal(c2.typeCalls.length, 1);
    assert.equal(c2.typeCalls[0]?.clear, false);

    // Case 3: has_other_text -> clear: true
    const c3 = makeDriver(
      'url: https://gemini.google.com/app\ntitle: Gemini\n- textbox "Ask Gemini" [ref=r1-1] [editable]\n  - text "stale unrelated draft"',
    );
    const r3 = await launchCloudSession(
      {
        branchName: 'feat/dedup-3',
        promptText: prompt,
        provider: geminiWebProvider,
        mode: 'prefill',
        pollIntervalMs: 1,
      },
      c3.driver,
    );
    assert.equal(r3.status, 'prefilled');
    assert.equal(c3.typeCalls.length, 1);
    assert.equal(c3.typeCalls[0]?.clear, true);
  });

  test('response schema uses looseObject and accepts non-uuid tabId & extra forward-compatible fields', () => {
    const parsed = cloudSessionLaunchResponseSchema.parse({
      results: [
        {
          branchName: 'feat/a',
          providerId: 'gemini-web',
          status: 'prefilled',
          tabId: 'tab-non-uuid-1',
          promptText: 'hello',
          message: 'ok',
          extraField: true,
        },
      ],
      serverVersion: 2,
    });
    assert.equal(parsed.results[0]?.tabId, 'tab-non-uuid-1');
  });
});

describe('task mode post-click verification (strict verify-before-operate)', () => {
  test('geminiWebProvider.taskModeFindQueries always specifies an explicit interactive role', () => {
    const queries = geminiWebProvider.taskModeFindQueries ?? [];
    assert.ok(queries.length > 0);
    for (const query of queries) {
      assert.equal(
        typeof query.role,
        'string',
        `taskModeFindQueries entry without role can match sidebar titles: ${JSON.stringify(query)}`,
      );
      assert.ok(
        ['tab', 'button', 'radio', 'switch'].includes(String(query.role)),
        `unexpected role in taskModeFindQueries: ${String(query.role)}`,
      );
    }
  });

  test('retries clicking 任务 toggle when first click is swallowed during SPA hydration and injects only after task mode is confirmed', async () => {
    const tabId = randomUUID();
    let clickCount = 0;
    let typedBeforeConfirmed = false;
    let confirmed = false;

    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          const find = call.args.find as
            | { role?: string; name?: string; editable?: boolean }
            | undefined;
          if (find?.name === '任务' && find.role === 'button') {
            return {
              text: confirmed
                ? 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- button "任务" [ref=r1-1] [selected]'
                : 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- button "任务" [ref=r1-1]',
            };
          }
          if (find?.editable) {
            return {
              text: confirmed
                ? 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "需要我为你做些什么？" [ref=r2-1] [editable]'
                : 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "问问 Gemini" [ref=r2-1] [editable]',
            };
          }
          return { text: 'url: https://gemini.google.com/app\n(no matching elements)' };
        }
        if (call.name === 'browser_click') {
          clickCount += 1;
          // First click is swallowed by cold-start hydration; second click activates task mode.
          if (clickCount >= 2) confirmed = true;
          return { text: '已点击目标元素。\n当前地址：https://gemini.google.com/app' };
        }
        if (call.name === 'browser_type') {
          if (!confirmed) typedBeforeConfirmed = true;
          return { text: '已输入文本。\n当前地址：https://gemini.google.com/app' };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const res = await launchCloudSession(
      {
        branchName: 'fix/arch-w2/t06-hydration-retry',
        promptText: 'Run T06 in task mode',
        provider: geminiWebProvider,
        sessionKind: 'task',
        mode: 'prefill',
        pollIntervalMs: 1,
      },
      driver,
    );

    assert.equal(res.status, 'prefilled');
    assert.equal(
      clickCount,
      2,
      'must retry clicking 任务 when first click did not activate task mode',
    );
    assert.equal(typedBeforeConfirmed, false, 'must never type before task mode is verified');
  });

  test('fails closed with fallback_clipboard without typing in prefill mode when page remains in Chat mode (问问 Gemini)', async () => {
    const tabId = randomUUID();
    let typed = false;
    let submitted = false;

    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          const find = call.args.find as
            | { role?: string; name?: string; editable?: boolean }
            | undefined;
          if (find?.name === '任务' && find.role === 'button') {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- button "任务" [ref=r1-1]',
            };
          }
          if (find?.editable) {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "问问 Gemini" [ref=r2-1] [editable]',
            };
          }
          return { text: 'url: https://gemini.google.com/app\n(no matching elements)' };
        }
        if (call.name === 'browser_click') {
          if (call.args.target !== 'r1-1') submitted = true;
          return { text: '已点击目标元素。\n当前地址：https://gemini.google.com/app' };
        }
        if (call.name === 'browser_type') {
          typed = true;
          return { text: '已输入文本。\n当前地址：https://gemini.google.com/app' };
        }
        if (call.name === 'browser_press_key') {
          submitted = true;
          return { text: 'url: https://gemini.google.com/app' };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const res = await launchCloudSession(
      {
        branchName: 'fix/arch-w2/t06-stuck-chat-mode',
        promptText: 'Must not inject into plain chat',
        provider: geminiWebProvider,
        sessionKind: 'task',
        mode: 'prefill',
        maxInputAttempts: 2,
        pollIntervalMs: 1,
      },
      driver,
    );

    assert.equal(res.status, 'fallback_clipboard');
    assert.equal(typed, false, 'must NOT inject prompt into plain chat textbox');
    assert.equal(submitted, false, 'must NOT submit in plain chat mode');
    assert.match(res.message, /任务/);
  });

  test('fails closed if toggle claims [selected] but located textbox is still plain chat (问问 Gemini)', async () => {
    const tabId = randomUUID();
    let typed = false;

    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          const find = call.args.find as
            | { role?: string; name?: string; editable?: boolean }
            | undefined;
          if (find?.name === '任务' && find.role === 'tab') {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- tab "任务" [ref=r1-1] [selected]',
            };
          }
          if (find?.editable) {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "问问 Gemini" [ref=r2-1] [editable]',
            };
          }
          return { text: 'url: https://gemini.google.com/app\n(no matching elements)' };
        }
        if (call.name === 'browser_type') {
          typed = true;
          return { text: '已输入文本。' };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const res = await launchCloudSession(
      {
        branchName: 'fix/arch-w2/t06-chat-textbox-guard',
        promptText: 'Must not inject into chat textbox',
        provider: geminiWebProvider,
        sessionKind: 'task',
        mode: 'auto-send',
        maxInputAttempts: 2,
        pollIntervalMs: 1,
      },
      driver,
    );

    assert.equal(res.status, 'fallback_clipboard');
    assert.equal(typed, false);
  });

  test('short-circuits immediately with needs_human_auth when redirected to login wall mid-retry', async () => {
    const tabId = randomUUID();
    let clickCount = 0;
    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          assert.equal(call.args.geminiTask, true);
          return {
            text: JSON.stringify({
              url: clickCount
                ? 'https://accounts.google.com/v3/signin/identifier'
                : 'https://gemini.google.com/app',
              mode: clickCount ? 'unknown' : 'chat',
              inputReady: false,
              inputText: '',
              generating: false,
              userCount: 0,
              lastUserText: '',
              replyCount: 0,
              lastReplyText: '',
              blocked: clickCount ? 'auth' : 'none',
              taskRef: clickCount ? undefined : 'r1-1',
            }),
          };
        }
        if (call.name === 'browser_click') {
          clickCount += 1;
          return {
            text: '已点击目标元素。\n当前地址：https://accounts.google.com/v3/signin/identifier',
          };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const res = await launchCloudSession(
      {
        branchName: 'fix/auth-mid-retry',
        promptText: 'Run task',
        provider: geminiWebProvider,
        sessionKind: 'task',
        mode: 'auto-send',
        maxInputAttempts: 2,
        pollIntervalMs: 1,
      },
      driver,
    );
    assert.equal(res.status, 'needs_human_auth');
    assert.equal(clickCount, 1);
  });

  test('recovers from stale page ref error on 任务 click during SPA re-render', async () => {
    const tabId = randomUUID();
    let clickAttempts = 0;
    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          const find = call.args.find as { name?: string; editable?: boolean } | undefined;
          if (find?.name === '任务') {
            return {
              text:
                clickAttempts >= 2
                  ? 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- tab "任务" [ref=r2-1] [selected]'
                  : 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- tab "任务" [ref=r1-1]',
            };
          }
          if (find?.editable) {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "需要我为你做些什么？" [ref=r3-1] [editable]',
            };
          }
          return {
            text: 'url: https://gemini.google.com/app\ntitle: Gemini\n(no matching elements)',
          };
        }
        if (call.name === 'browser_click') {
          clickAttempts += 1;
          if (clickAttempts === 1) {
            throw new Error('该页面引用已失效（DOM 已刷新）');
          }
          return { text: '已点击目标元素。\n当前地址：https://gemini.google.com/app' };
        }
        if (call.name === 'browser_type') {
          return { text: '已输入文本。\n当前地址：https://gemini.google.com/app' };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const res = await launchCloudSession(
      {
        branchName: 'fix/stale-ref-click',
        promptText: 'Run task after stale ref',
        provider: geminiWebProvider,
        sessionKind: 'task',
        mode: 'prefill',
        pollIntervalMs: 1,
      },
      driver,
    );
    assert.equal(res.status, 'prefilled');
    assert.equal(clickAttempts, 2);
  });

  test('confirms task mode when toggle is absent but textbox explicitly matches taskModeInputPatterns', async () => {
    const tabId = randomUUID();
    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          const find = call.args.find as { editable?: boolean } | undefined;
          if (find?.editable) {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "需要我为你做些什么？" [ref=r2-1] [editable]',
            };
          }
          return {
            text: 'url: https://gemini.google.com/app\ntitle: Gemini\n(no matching elements)',
          };
        }
        if (call.name === 'browser_type') {
          return { text: '已输入文本。\n当前地址：https://gemini.google.com/app' };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const res = await launchCloudSession(
      {
        branchName: 'fix/toggle-absent-task-composer',
        promptText: 'Run task',
        provider: geminiWebProvider,
        sessionKind: 'task',
        mode: 'prefill',
        maxInputAttempts: 1,
        pollIntervalMs: 1,
      },
      driver,
    );
    assert.equal(res.status, 'prefilled');
  });

  test('ignores chat-mode phrases inside textbox value="..." when label is already Task mode', async () => {
    const tabId = randomUUID();
    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          const find = call.args.find as { name?: string; editable?: boolean } | undefined;
          if (find?.name === '任务') {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- tab "任务" [ref=r1-1] [selected]',
            };
          }
          if (find?.editable) {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "需要我为你做些什么？" value="请修复落入 问问 Gemini 的问题" [ref=r2-1] [editable]',
            };
          }
          return {
            text: 'url: https://gemini.google.com/app\ntitle: Gemini\n- textbox "需要我为你做些什么？" [ref=r2-1] [editable]',
          };
        }
        if (call.name === 'browser_type') {
          return { text: '已输入文本。\n当前地址：https://gemini.google.com/app' };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const res = await launchCloudSession(
      {
        branchName: 'fix/value-quote-no-false-positive',
        promptText: '请修复落入 问问 Gemini 的问题',
        provider: geminiWebProvider,
        sessionKind: 'task',
        mode: 'prefill',
        pollIntervalMs: 1,
      },
      driver,
    );
    assert.equal(res.status, 'prefilled');
  });

  test('recognizes Gemini Chinese task-mode prompt "来把手头的事情一清吧" when toggle is absent', async () => {
    const tabId = randomUUID();
    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          const find = call.args.find as { name?: string; editable?: boolean } | undefined;
          if (find?.name) {
            return { text: 'url: https://gemini.google.com/app\n(no matching elements)' };
          }
          if (call.args.rootRef) {
            return {
              text: 'url: https://gemini.google.com/app\n- textbox "来把手头的事情一清吧" [ref=r2-1] [editable]',
            };
          }
          return {
            text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "来把手头的事情一清吧" [ref=r2-1] [editable]',
          };
        }
        if (call.name === 'browser_type') {
          return { text: '已输入文本。\n当前地址：https://gemini.google.com/app' };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const res = await launchCloudSession(
      {
        branchName: 'feat/zh-task-headline',
        promptText: 'Run task T02',
        provider: geminiWebProvider,
        sessionKind: 'task',
        mode: 'prefill',
        pollIntervalMs: 1,
      },
      driver,
    );
    assert.equal(res.status, 'prefilled');
  });

  test('falls back to clear:true when rootRef draft inspection throws to prevent appending onto cross-tab restored drafts', async () => {
    const tabId = randomUUID();
    const typeCalls: Array<Record<string, unknown>> = [];
    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          if (call.args.rootRef) {
            throw new Error('AXTree subtree unavailable');
          }
          return {
            text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "Ask Gemini" [ref=r1-1] [editable]',
          };
        }
        if (call.name === 'browser_type') {
          typeCalls.push(call.args);
          return { text: '已输入文本。\n当前地址：https://gemini.google.com/app' };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const res = await launchCloudSession(
      {
        branchName: 'feat/rootref-error-safe-clear',
        promptText: 'Unique T02 prompt',
        provider: geminiWebProvider,
        sessionKind: 'chat',
        mode: 'prefill',
        pollIntervalMs: 1,
      },
      driver,
    );
    assert.equal(res.status, 'prefilled');
    assert.equal(typeCalls.length, 1);
    assert.equal(typeCalls[0]?.clear, true);
  });

  test('exact taskModeFindQueries skips sidebar history buttons containing "任务" and clicks exact "任务" toggle', async () => {
    const tabId = randomUUID();
    const clickedRefs: string[] = [];
    let taskModeActive = false;
    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          const find = call.args.find as
            | { role?: string; name?: string; exact?: boolean; editable?: boolean }
            | undefined;
          if (find?.role === 'button' && find.name === '任务') {
            assert.equal(find.exact, true, 'taskModeFindQueries must request exact name match');
            // Even if a driver returned multiple matches including sidebar items, parser must pick exact "任务"
            return {
              text: [
                'url: https://gemini.google.com/app',
                'title: Gemini',
                'matches: 2; showing 2.',
                '- button "分支任务 feat/ast-guardrail-w1/t01" [ref=r1-1]',
                `- button "任务" [ref=r1-2]${taskModeActive ? ' [selected]' : ''}`,
              ].join('\n'),
            };
          }
          if (find?.editable) {
            return {
              text: taskModeActive
                ? 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "在这里输入提示" [ref=r2-1] [editable]'
                : 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "问问 Gemini" [ref=r2-1] [editable]',
            };
          }
          if (call.args.rootRef) {
            return {
              text: 'url: https://gemini.google.com/app\n- textbox "在这里输入提示" [ref=r3-1] [editable]',
            };
          }
          return { text: 'url: https://gemini.google.com/app\n(no matching elements)' };
        }
        if (call.name === 'browser_click') {
          const target = String(call.args.target);
          clickedRefs.push(target);
          if (target === 'r1-2') taskModeActive = true;
          return { text: '已点击目标元素。\n当前地址：https://gemini.google.com/app' };
        }
        if (call.name === 'browser_type') {
          return { text: '已输入文本。\n当前地址：https://gemini.google.com/app' };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const res = await launchCloudSession(
      {
        branchName: 'feat/exact-toggle-match',
        promptText: 'Run task T02 cleanly',
        provider: geminiWebProvider,
        sessionKind: 'task',
        mode: 'prefill',
        pollIntervalMs: 1,
      },
      driver,
    );
    assert.equal(res.status, 'prefilled');
    assert.deepEqual(clickedRefs, ['r1-2']);
  });

  test('confirms task mode via heading "让我来！接下来怎么做？" when custom button lacks ARIA state and emits diagnostics on failure', async () => {
    const tabId = randomUUID();
    let clicked = false;
    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          const find = call.args.find as
            | { role?: string; name?: string; editable?: boolean }
            | undefined;
          if (find?.role === 'button' && find.name === '任务') {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- button "任务" [ref=r1-1]',
            };
          }
          if (find?.role === 'heading') {
            return {
              text: clicked
                ? 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- heading "让我来！接下来怎么做？" [ref=r9-1]'
                : 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- heading "需要我为你做些什么？" [ref=r9-1]',
            };
          }
          if (find?.editable || call.args.rootRef) {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "在这里输入提示" [ref=r2-1] [editable]',
            };
          }
          return { text: 'url: https://gemini.google.com/app\n(no matching elements)' };
        }
        if (call.name === 'browser_click') {
          clicked = true;
          return { text: '已点击目标元素。\n当前地址：https://gemini.google.com/app' };
        }
        if (call.name === 'browser_type') {
          return { text: '已输入文本。\n当前地址：https://gemini.google.com/app' };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const ok = await launchCloudSession(
      {
        branchName: 'feat/heading-confirm',
        promptText: 'Execute task',
        provider: geminiWebProvider,
        sessionKind: 'task',
        mode: 'prefill',
        pollIntervalMs: 1,
      },
      driver,
    );
    assert.equal(ok.status, 'prefilled');
    assert.equal(clicked, true);

    // When heading remains Chat-mode "需要我为你做些什么？" and toggle has no active state, fails closed with diagnostic
    const stuckDriver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          const find = call.args.find as
            | { role?: string; name?: string; editable?: boolean }
            | undefined;
          if (find?.role === 'button' && find.name === '任务') {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- button "任务" [ref=r1-1]',
            };
          }
          if (find?.role === 'heading') {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- heading "需要我为你做些什么？" [ref=r9-1]',
            };
          }
          if (find?.editable) {
            return {
              text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "在这里输入提示" [ref=r2-1] [editable]',
            };
          }
          return { text: 'url: https://gemini.google.com/app\n(no matching elements)' };
        }
        if (call.name === 'browser_click') {
          return { text: '已点击目标元素。\n当前地址：https://gemini.google.com/app' };
        }
        throw new Error(`Unexpected call on stuck chat mode: ${call.name}`);
      },
    };
    const failed = await launchCloudSession(
      {
        branchName: 'feat/stuck-chat-heading',
        promptText: 'Must not inject',
        provider: geminiWebProvider,
        sessionKind: 'task',
        mode: 'prefill',
        pollIntervalMs: 1,
      },
      stuckDriver,
    );
    assert.equal(failed.status, 'fallback_clipboard');
    assert.match(failed.message, /诊断：toggle=- button "任务"/);
  });

  test('treats prepended cross-tab draft (<T01> + <T02>) as has_other_text so clear:true overwrites it, and parses /u/<idx>/app/<id> URLs', async () => {
    assert.equal(
      geminiWebProvider.extractSessionUrl('https://gemini.google.com/u/0/app/8f3a92c1b4d0e712'),
      'https://gemini.google.com/u/0/app/8f3a92c1b4d0e712',
    );
    assert.equal(
      geminiWebProvider.extractSessionUrl('https://gemini.google.com/u/1/app'),
      undefined,
    );

    const tabId = randomUUID();
    const typeCalls: Array<Record<string, unknown>> = [];
    const t02Prompt = '目标分支：feat/w1/t02-bundle';
    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_open_tab') {
          return {
            text: `tabId: ${tabId}\n已打开 https://gemini.google.com/app\n页面标题：Gemini`,
          };
        }
        if (call.name === 'browser_snapshot') {
          if (call.args.rootRef) {
            return {
              text: [
                'url: https://gemini.google.com/app',
                '- textbox "在这里输入提示" [ref=r2-1] [editable]',
                '  - text "目标分支：feat/w1/t01-split"',
                `  - text "${t02Prompt}"`,
              ].join('\n'),
            };
          }
          return {
            text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "在这里输入提示" [ref=r1-1] [editable]',
          };
        }
        if (call.name === 'browser_type') {
          typeCalls.push(call.args);
          return { text: '已输入文本。\n当前地址：https://gemini.google.com/app' };
        }
        throw new Error(`Unexpected call: ${call.name}`);
      },
    };

    const res = await launchCloudSession(
      {
        branchName: 'feat/w1/t02-bundle',
        promptText: t02Prompt,
        provider: geminiWebProvider,
        sessionKind: 'chat',
        mode: 'prefill',
        pollIntervalMs: 1,
      },
      driver,
    );
    assert.equal(res.status, 'prefilled');
    assert.equal(typeCalls.length, 1);
    assert.equal(typeCalls[0]?.clear, true);
  });
});

describe('claude-web provider URL classification and registry', () => {
  test('registers claude-web alongside gemini-web and classifies auth walls vs session URLs', () => {
    assert.equal(cloudSessionProviders.get('claude-web'), claudeWebProvider);
    assert.equal(claudeWebProvider.entryUrl, 'https://claude.ai/new');
    assert.deepEqual(claudeWebProvider.writeOrigins, ['https://claude.ai']);
    assert.equal(claudeWebProvider.isAuthWallUrl('https://claude.ai/login'), true);
    assert.equal(
      claudeWebProvider.isAuthWallUrl('https://accounts.google.com/o/oauth2/auth'),
      true,
    );
    assert.equal(claudeWebProvider.isAuthWallUrl('https://claude.ai/new'), false);
    assert.equal(claudeWebProvider.extractSessionUrl('https://claude.ai/new'), undefined);
    assert.equal(
      claudeWebProvider.extractSessionUrl(
        'https://claude.ai/chat/7c9e6679-7425-40de-944b-e07fc1f90ae7',
      ),
      'https://claude.ai/chat/7c9e6679-7425-40de-944b-e07fc1f90ae7',
    );
  });
});

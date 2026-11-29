/**
 * @file 验证桌面命令路由与方案批准事务。
 * @implementation 在临时 SQLite 和替身运行器下检查原子批准、作用域与输入隔离。
 * @updated 2026-11-29T17:18:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { z } from 'zod';
import { desktopPairingHeader } from '../shared/desktop-host.js';
import { parseSessionCommand } from '../shared/session-commands.js';
import { emptyDraft, now } from '../shared/types.js';
import { createApp } from '../server/app.js';

test('recognizes only exact known top-level commands', () => {
  assert.deepEqual(parseSessionCommand(' /btw what came back? '), {
    name: 'btw',
    argument: 'what came back?',
  });
  assert.deepEqual(parseSessionCommand('/plan'), { name: 'plan', argument: '' });
  for (const text of ['/plan.md', '/btw-unrelated', 'please /btw', '> /btw', '```\n/plan'])
    assert.equal(parseSessionCommand(text), null);
});

test(
  'paired desktop starts a read-only plan and approves exactly one controlled run',
  { skip: process.platform !== 'linux' },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'atelier-plan-route-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const directory = join(root, 'project');
    await mkdir(directory);
    const desktopPairing = randomUUID();
    const started: string[] = [];
    const app = await createApp({
      root: process.cwd(),
      data: join(root, 'data'),
      desktopPairing,
      runnerFactory: (store) => ({
        start(run) {
          started.push(run.id);
          store.update('runs', run.id, {
            status: 'completed',
            endedAt: now(),
            ...(run.purpose === 'plan-proposal'
              ? {
                  proposal: {
                    state: 'review',
                    revision: randomUUID(),
                    text: 'Verify the input, then update the fixture.',
                  },
                }
              : {}),
          });
        },
        stop() {},
        async shutdown() {},
      }),
    });
    t.after(() => app.close());
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    const address = app.server.address();
    assert.ok(address && typeof address !== 'string');
    const origin = `http://127.0.0.1:${address.port}`;
    const desktop = { [desktopPairingHeader]: desktopPairing };
    const bootstrap = await fetch(`${origin}/api/bootstrap`, { headers: desktop });
    const { csrfToken } = z.object({ csrfToken: z.string() }).parse(await bootstrap.json());
    const headers = {
      ...desktop,
      'X-Atelier-Token': csrfToken,
      'Content-Type': 'application/json',
    };
    const project = app.store.put('projects', {
      id: randomUUID(),
      name: 'Fixture',
      path: directory,
      branch: '',
      available: true,
      createdAt: now(),
    });
    const session = app.store.put('sessions', {
      id: randomUUID(),
      projectId: project.id,
      title: 'Fixture session',
      status: 'active',
      sdkSessionId: null,
      createdAt: now(),
      updatedAt: now(),
      draft: { ...emptyDraft(), text: 'unsent draft' },
    });
    const path = `/api/sessions/${session.id}`;
    const post = (suffix: string, data: unknown, paired = true) =>
      fetch(`${origin}${path}/${suffix}`, {
        method: 'POST',
        headers: paired
          ? headers
          : { 'X-Atelier-Token': csrfToken, 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
    const planBody = { text: 'Plan the change', idempotencyKey: randomUUID() };
    assert.equal((await post('commands/plan', planBody, false)).status, 403);
    assert.equal((await post('messages', { ...planBody, purpose: 'plan-proposal' })).status, 400);
    const planning = await post('commands/plan', planBody);
    assert.equal(planning.status, 202);
    const receipt = z.object({ run: z.object({ id: z.uuid() }) });
    const {
      run: { id },
    } = receipt.parse(await planning.json());
    const proposal = app.store.get('runs', id);
    assert.equal(proposal.mode, 'readonly');
    assert.equal(proposal.purpose, 'plan-proposal');
    assert.equal(app.store.get('sessions', session.id).draft.text, 'unsent draft');
    assert.ok(proposal.proposal);
    const endpoint = `commands/plan/${id}`;
    const approved = { action: 'approve', revision: proposal.proposal.revision };
    assert.equal((await post(endpoint, { ...approved, revision: randomUUID() })).status, 409);
    const replies = await Promise.all([post(endpoint, approved), post(endpoint, approved)]);
    const accepted = [];
    for (const reply of replies) {
      assert.equal(reply.status, 202);
      accepted.push(receipt.parse(await reply.json()).run.id);
    }
    assert.deepEqual(accepted, [accepted[0], accepted[0]]);
    const executionId = accepted[0];
    assert.ok(executionId);
    const execution = app.store.get('runs', executionId);
    assert.equal(execution.mode, 'edit');
    assert.equal(execution.approvalMode, undefined);
    assert.match(execution.prompt, /Verify the input/);
    assert.equal(app.store.get('runs', id).proposal?.state, 'approved');
    assert.deepEqual(started, [id, executionId]);
  },
);

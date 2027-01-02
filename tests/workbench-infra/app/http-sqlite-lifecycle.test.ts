/**
 * @file 验证真实 HTTP 与 SQLite 全链路生命周期、用量统计与重复停止收口。
 * @implementation 覆盖默认长任务配置与旧限制兼容、项目/会话/草稿/上传/幂等运行/分页输出/不可变交付物/SSE 游标重置/脱敏诊断导出、失败占位用量与重复 stop/shutdown 单次终结。
 * @updated 2027-01-01T22:50:00-08:00
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createApp } from '#server/app.js';
import { Store } from '#server/store.js';
import { AgentRunner } from '#server/modules/runs/runner/agent-runner.js';
import { readRunUsage } from '#server/modules/runs/usage.js';
import { FileRecords } from '#server/infra/attachments/artifacts.js';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { emptyDraft, now } from '#shared/types.js';
import { fixture, runData, source } from './helpers.js';

test('long tasks are the default and legacy custom limits are preserved', async () =>
  fixture(async (base) => {
    const store = new Store(join(base, 'data'));
    try {
      const { limitExecution, ...legacy } = store.config();
      assert.equal(limitExecution, false);
      assert.equal(legacy.maxTurns, 16);
      assert.equal(legacy.timeoutMs, 300_000);
      store.setConfig(legacy);
      assert.equal(store.config().limitExecution, false);
      store.setConfig({ ...legacy, maxTurns: 40 });
      assert.equal(store.config().limitExecution, true);
      store.setConfig({ ...store.config(), limitExecution: false });
      assert.equal(store.config().limitExecution, false);
      assert.equal(store.config().maxTurns, 40);
      store.setConfig({ ...legacy, limitExecution: true });
      assert.equal(store.config().limitExecution, true);
    } finally {
      store.close();
    }
  }));

test('real HTTP and SQLite: projects, isolated drafts, idempotent runs, uploads, immutable artifacts and history', async () =>
  fixture(async (base, project) => {
    let starts = 0;
    let pickedDirectory: string | null = null;
    const app = await createApp({
      root: source,
      data: join(base, 'data'),
      pickDirectory: async () => pickedDirectory,
      runnerFactory: (store) => ({
        start(run) {
          starts++;
          store.update('runs', run.id, { status: 'running' });
        },
        stop(id) {
          store.update('runs', id, { status: 'stopped', endedAt: now() });
        },
        async shutdown() {},
      }),
    });
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
    let token = '';
    const request = async (route: string, method = 'GET', body?: unknown, expected = 200) => {
      const response = await fetch(url + route, {
        method,
        headers: { 'Content-Type': 'application/json', 'X-Atelier-Token': token },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const result = await response.json();
      assert.equal(response.status, expected, JSON.stringify(result));
      return result;
    };
    try {
      token = (await request('/api/bootstrap')).csrfToken;
      const denied = await fetch(url + '/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: project }),
      });
      assert.equal(denied.status, 403);
      const origin = await fetch(url + '/api/bootstrap', {
        headers: { Origin: 'https://example.com' },
      });
      assert.equal(origin.status, 403);
      const pickerRoute = '/api/projects/pick-directory';
      assert.equal((await fetch(url + pickerRoute, { method: 'POST' })).status, 403);
      assert.deepEqual(await request(pickerRoute, 'POST', {}), { path: null });
      pickedDirectory = project;
      const selection = await request(pickerRoute, 'POST', {});
      assert.deepEqual(selection, { path: project });
      assert.equal((await request('/api/projects')).total, 0);
      execFileSync(
        'git',
        [
          'init',
          '--initial-branch=fixture',
          '--separate-git-dir',
          join(base, 'git-metadata'),
          project,
        ],
        { stdio: 'ignore' },
      );
      const p = (await request('/api/projects', 'POST', selection, 201)).project;
      assert.equal(p.branch, 'fixture');
      const searchFiles = await request(`/api/projects/${p.id}/files?query=note`);
      assert.equal(searchFiles.items.length, 1);
      assert.equal(searchFiles.items[0].name, 'note.txt');
      assert.equal(searchFiles.items[0].path, 'note.txt');
      assert.equal(searchFiles.items[0].isDirectory, false);
      await mkdir(join(project, 'src', 'components'), { recursive: true });
      await writeFile(
        join(project, 'src', 'components', 'button.tsx'),
        'export const Button = () => null;\n',
      );
      const searchDirs = await request(`/api/projects/${p.id}/files?query=src/`);
      assert.ok(
        searchDirs.items.some(
          (item: { name: string; isDirectory: boolean }) =>
            item.name === 'components' && item.isDirectory,
        ),
      );
      const searchSubFiles = await request(`/api/projects/${p.id}/files?query=src/components/`);
      assert.ok(
        searchSubFiles.items.some(
          (item: { name: string; isDirectory: boolean }) =>
            item.name === 'button.tsx' && !item.isDirectory,
        ),
      );
      const s1 = (await request('/api/sessions', 'POST', { projectId: p.id }, 201)).session;
      const s2 = (await request('/api/sessions', 'POST', { projectId: p.id }, 201)).session;
      await request(`/api/sessions/${s2.id}`, 'PATCH', { title: 'Planning archive' });
      assert.equal((await request('/api/sessions?query=ARCHIVE&limit=1')).items[0].id, s2.id);
      const sessionsPage = await request('/api/sessions?limit=1');
      assert.equal(sessionsPage.nextOffset, 1);
      assert.notEqual(
        (await request('/api/sessions?limit=1&offset=1')).items[0].id,
        sessionsPage.items[0].id,
      );
      await request(`/api/sessions/${s1.id}`, 'PATCH', {
        draft: {
          text: 'draft one',
          contextPaths: ['note.txt'],
          attachmentIds: [],
          mode: 'readonly',
        },
      });
      assert.equal((await request(`/api/sessions/${s2.id}`)).session.draft.text, '');
      const upload = app.files.upload.bind(app.files);
      let markEntered: () => void = () => {};
      let releaseUpload: () => void = () => {};
      const entered = new Promise<void>((resolve) => {
        markEntered = resolve;
      });
      const release = new Promise<void>((resolve) => {
        releaseUpload = resolve;
      });
      app.files.upload = async (...args) => {
        markEntered();
        await release;
        return upload(...args);
      };
      const uploading = request(
        `/api/sessions/${s1.id}/attachments`,
        'POST',
        { name: 'notes.md', contentBase64: Buffer.from('attached content').toString('base64') },
        201,
      );
      try {
        await entered;
        const preview = await request(`/api/sessions/${s1.id}/deletion-preview`);
        assert.ok(
          preview.impacts.some((impact: { code: string }) => impact.code === 'active_upload'),
        );
        const blocked = await request(
          `/api/sessions/${s1.id}`,
          'DELETE',
          { version: preview.version },
          409,
        );
        assert.equal(blocked.error.code, 'SESSION_DELETION_BLOCKED');
      } finally {
        releaseUpload();
      }
      const attachment = (await uploading).attachment;
      app.files.upload = upload;
      const attachmentContent = `/api/sessions/${s1.id}/attachments/${attachment.id}/content`;
      assert.equal((await request(attachmentContent)).text, 'attached content');
      await request(
        `/api/sessions/${s2.id}/attachments/${attachment.id}/content`,
        'GET',
        undefined,
        403,
      );
      await request(
        `/api/sessions/${s2.id}`,
        'PATCH',
        { draft: { text: '', contextPaths: [], attachmentIds: [attachment.id], mode: 'readonly' } },
        403,
      );
      const message = {
        text: 'Read note',
        mode: 'readonly',
        attachmentIds: [attachment.id],
        contextPaths: ['note.txt'],
        idempotencyKey: randomUUID(),
      };
      const run = (await request(`/api/sessions/${s1.id}/messages`, 'POST', message, 202)).run;
      assert.equal(
        (await request(`/api/sessions/${s1.id}/messages`, 'POST', message, 202)).run.id,
        run.id,
      );
      assert.equal(starts, 1);
      await request(
        `/api/sessions/${s1.id}/messages`,
        'POST',
        { ...message, text: 'different' },
        409,
      );
      const sharedRun = (
        await request(
          `/api/sessions/${s2.id}/messages`,
          'POST',
          { text: 'independent run in the same project', idempotencyKey: randomUUID() },
          202,
        )
      ).run;
      assert.equal(starts, 2);
      assert.equal(sharedRun.sessionId, s2.id);
      assert.equal(app.store.get('runs', run.id).status, 'running');
      await request(`/api/runs/${sharedRun.id}/stop`, 'POST', {});
      await mkdir(join(project, 'nested'));
      const nestedProject = (
        await request('/api/projects', 'POST', { path: join(project, 'nested') }, 201)
      ).project;
      const nestedSession = (
        await request('/api/sessions', 'POST', { projectId: nestedProject.id }, 201)
      ).session;
      await request(
        `/api/sessions/${nestedSession.id}/messages`,
        'POST',
        { text: 'overlapping project run', idempotencyKey: randomUUID() },
        409,
      );
      const runningPreview = await request(`/api/sessions/${s1.id}/deletion-preview`);
      await request(`/api/sessions/${s1.id}`, 'DELETE', { version: runningPreview.version }, 409);
      const longOutput = 'long-output '.repeat(3000) + 'END';
      const toolId = run.id + ':large-output';
      app.store.put('tools', {
        id: toolId,
        runId: run.id,
        sessionId: s1.id,
        name: 'test-output',
        inputSummary: '',
        status: 'succeeded',
        output: longOutput.slice(0, 32000),
        outputLength: longOutput.length,
        outputTruncated: true,
        startedAt: now(),
        endedAt: now(),
      });
      app.files.saveOutput(toolId, longOutput);
      const firstPage = await request(`/api/tools/${encodeURIComponent(toolId)}/output`);
      assert.equal(firstPage.text, longOutput.slice(0, 16000));
      assert.equal(firstPage.nextOffset, 16000);
      const rest = await request(
        `/api/tools/${encodeURIComponent(toolId)}/output?offset=16000&limit=32000`,
      );
      assert.equal(firstPage.text + rest.text, longOutput);
      assert.equal(
        await (
          await fetch(url + `/api/tools/${encodeURIComponent(toolId)}/output?download=1`)
        ).text(),
        longOutput,
      );
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jk4QAAAAASUVORK5CYII=',
        'base64',
      );
      const imageId = run.id + ':read-image';
      const imageReceipt = JSON.stringify({
        type: 'image',
        file: { base64: png.toString('base64'), type: 'image/png' },
        padding: 'archived '.repeat(4000),
      });
      app.store.put('tools', {
        ...app.store.get('tools', toolId),
        id: imageId,
        name: 'Read',
        output: imageReceipt.slice(0, 32000),
        outputLength: imageReceipt.length,
      });
      app.files.saveOutput(imageId, imageReceipt);
      const imageResponse = await fetch(
        url + `/api/tools/${encodeURIComponent(imageId)}/output?view=image`,
      );
      assert.equal(imageResponse.status, 200);
      assert.equal(imageResponse.headers.get('Content-Type'), 'image/png');
      assert.equal(imageResponse.headers.get('X-Content-Type-Options'), 'nosniff');
      assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), png);

      const fakeImageId = run.id + ':fake-read-image';
      app.store.put('tools', {
        ...app.store.get('tools', imageId),
        id: fakeImageId,
        outputTruncated: false,
        output: JSON.stringify({
          type: 'image',
          file: {
            base64: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64'),
            type: 'image/png',
          },
        }),
      });
      const invalidImage = await fetch(
        url + `/api/tools/${encodeURIComponent(fakeImageId)}/output?view=image`,
      );
      assert.equal(invalidImage.status, 404);
      const shellId = run.id + ':shell-output';
      const stdout = 'line\n'.repeat(7000);
      const stderr = '末行错误详情';
      const receipt = JSON.stringify({ stdout, stderr, interrupted: false });
      app.store.put('tools', {
        ...app.store.get('tools', toolId),
        id: shellId,
        name: 'Bash',
        output: receipt.slice(0, 32000),
        outputLength: receipt.length,
      });
      app.files.saveOutput(shellId, receipt);
      const display = `stdout\n${stdout}\n\nstderr\n${stderr}`;
      const urlBase = `/api/tools/${encodeURIComponent(shellId)}/output?view=display`;
      const one = await request(`${urlBase}&limit=20000`);
      const two = await request(`${urlBase}&limit=20000&offset=${one.nextOffset}`);
      assert.equal(one.total, display.length);
      assert.equal(one.text + two.text, display);
      assert.equal(two.nextOffset, null);
      assert.equal(await app.files.toolOutput(shellId), receipt);
      const artifact = await app.files.publish(
        app.store.get('runs', run.id),
        'report.md',
        'version one',
      );
      await writeFile(join(project, 'report.md'), 'unrelated version');
      assert.equal((await request(`/api/artifacts/${artifact.id}/content`)).text, 'version one');
      const prototype = await app.files.publish(
        app.store.get('runs', run.id),
        'prototype.html',
        '<h1>Example</h1>',
      );
      const preview = await fetch(url + `/api/artifacts/${prototype.id}/preview`);
      assert.equal(preview.status, 200);
      assert.match(preview.headers.get('content-type') ?? '', /^text\/html/);
      assert.match(preview.headers.get('content-security-policy') ?? '', /^sandbox allow-scripts;/);
      assert.equal(preview.headers.get('x-frame-options'), null);
      assert.equal(await preview.text(), '<h1>Example</h1>');
      assert.equal((await request(`/api/artifacts/${prototype.id}/content`)).previewKind, 'html');
      const nonHtmlPreview = await fetch(url + `/api/artifacts/${artifact.id}/preview`);
      assert.equal(nonHtmlPreview.status, 404);
      await nonHtmlPreview.body?.cancel();
      await request(`/api/runs/${run.id}/stop`, 'POST', {});
      const retry = (
        await request(`/api/runs/${run.id}/retry`, 'POST', { idempotencyKey: randomUUID() }, 202)
      ).run;
      assert.notEqual(retry.id, run.id);
      assert.equal(retry.mode, 'readonly');
      assert.equal(retry.retryOf, run.id);
      await request(`/api/runs/${retry.id}/stop`, 'POST', {});
      const runPage = await request(`/api/runs?sessionId=${s1.id}&status=stopped&limit=1`);
      assert.equal(runPage.total, 2);
      assert.equal(runPage.nextOffset, 1);
      assert.equal(runPage.items[0].id, retry.id);
      assert.equal(
        (await request(`/api/runs?sessionId=${s1.id}&status=stopped&limit=1&offset=1`)).items[0].id,
        run.id,
      );
      assert.equal((await request(attachmentContent)).text, 'attached content');
      await request(`/api/sessions/${s1.id}/attachments/${attachment.id}`, 'DELETE', {});
      await request(attachmentContent, 'GET', undefined, 403);
      const snapshot = await request(`/api/sessions/${s1.id}`);
      assert.equal(snapshot.runs.length, 2);
      assert.equal(snapshot.messages.length, 2);
      assert.equal(snapshot.artifacts.length, 2);
      assert.equal(
        snapshot.attachments.find((item: { id: string }) => item.id === attachment.id)?.name,
        'notes.md',
      );
      assert.equal(
        snapshot.attachments.find((item: { id: string }) => item.id === attachment.id)?.removed,
        true,
      );
      assert.deepEqual(snapshot.session.draft.attachmentIds, []);
      assert.deepEqual(
        snapshot.runs.find((item: { id: string }) => item.id === run.id)?.attachmentIds,
        [attachment.id],
      );
      await request(
        `/api/sessions/${s1.id}/messages`,
        'POST',
        { ...message, idempotencyKey: randomUUID() },
        403,
      );
      const cursor = app.store.cursor();
      const event = app.store.event(run.id, s1.id, 'test.changed', {});
      assert.equal(app.store.since(cursor)[0]?.id, event.id);
      for (let index = 0; index < 501; index++) app.store.event(retry.id, s1.id, 'message.delta');
      const diagnostic = await request(`/api/runs/${run.id}/trace`);
      assert.ok(diagnostic.events.some((item: { id: number }) => item.id === event.id));
      assert.ok(diagnostic.events.every((item: { runId: string }) => item.runId === run.id));
      app.store.event(run.id, s1.id, 'sdk.api_retry', {
        attempt: 1,
        httpStatus: 429,
        retryDelayMs: 1000,
        headers: { authorization: 'fixture-secret-header' },
      });
      app.store.event(run.id, s1.id, 'sdk.error', {
        code: 'sk-fixture-secret-code',
        reason: 'fixture-private-error',
      });
      const download = await fetch(`${url}/api/runs/${run.id}/diagnostics.json`);
      assert.equal(download.status, 200);
      assert.match(download.headers.get('content-disposition') ?? '', /^attachment;.*\.json/);
      const exported = await download.text();
      const report = JSON.parse(exported);
      assert.equal(report.run.id, run.id);
      assert.equal(
        report.events.find((item: { type: string }) => item.type === 'sdk.api_retry').details
          .httpStatus,
        429,
      );
      assert.equal(report.tools[0].id, toolId);
      assert.doesNotMatch(exported, /fixture-secret|fixture-private|long-output |Read note/);
      assert.ok(!exported.includes(project));
      const streamingTrace = await request(`/api/runs/${retry.id}/trace`);
      assert.equal(streamingTrace.eventCount - streamingTrace.events.length, 501);
      assert.ok(
        streamingTrace.events.every((item: { type: string }) => item.type !== 'message.delta'),
      );
      const controller = new AbortController();
      const stream = await fetch(url + `/api/events?after=${cursor}`, {
        signal: controller.signal,
      });
      assert.ok(stream.body);
      const reader = stream.body.getReader();
      let received = '';
      while (!received.includes('test.changed'))
        received += new TextDecoder().decode((await reader.read()).value);
      controller.abort();
      const resetController = new AbortController();
      try {
        const cursorBeforeReset = app.store.cursor();
        const resetStream = await fetch(`${url}/api/events?after=0`, {
          headers: { 'Last-Event-ID': String(cursorBeforeReset + 1000) },
          signal: resetController.signal,
        });
        assert.ok(resetStream.body);
        const resetReader = resetStream.body.getReader();
        const next = app.store.event(run.id, s1.id, 'test.resumed', {});
        let frames = '';
        while (!frames.includes('test.resumed')) {
          const frame = await resetReader.read();
          assert.equal(frame.done, false);
          frames += new TextDecoder().decode(frame.value);
        }
        assert.ok(frames.includes(`id: ${cursorBeforeReset}\nevent: cursor-reset`));
        assert.ok(frames.includes(`id: ${next.id}\ndata:`));
      } finally {
        resetController.abort();
      }
      await request(`/api/sessions/${s1.id}`, 'PATCH', { title: 'Renamed', status: 'archived' });
      assert.equal(
        (await request('/api/sessions?includeArchived=true')).items.find(
          (s: { id: string }) => s.id === s1.id,
        ).title,
        'Renamed',
      );
      await request(`/api/sessions/${s1.id}`, 'PATCH', { status: 'active' });
      const readyPreview = await request(`/api/sessions/${s1.id}/deletion-preview`);
      await request(`/api/sessions/${s1.id}`, 'DELETE', { version: readyPreview.version }, 202);
      assert.equal(await readFile(join(project, 'note.txt'), 'utf8'), 'ORIGINAL\n');
      await request(`/api/artifacts/${artifact.id}/content`, 'GET', undefined, 404);
    } finally {
      await app.close();
    }
  }));

test('usage distinguishes failed placeholder counters and isolates per-run SDK estimates', () => {
  const placeholder = readRunUsage(
    { is_error: true, total_cost_usd: 0, usage: { input_tokens: 0, output_tokens: 0 } },
    'fixture',
    0.15,
  );
  assert.equal(placeholder.usage.inputTokens, null);
  assert.equal(placeholder.cumulativeCost, null);
  assert.equal(placeholder.usage.complete, false);
  const measured = {
    is_error: false,
    total_cost_usd: 0.25,
    usage: { input_tokens: 500, output_tokens: 100, cache_read_input_tokens: 0 },
  };
  assert.equal(readRunUsage(measured, 'fixture', 0.15).usage.sdkEstimateUsd, 0.1);
  assert.equal(readRunUsage(measured, 'fixture', null).usage.sdkEstimateUsd, null);
  assert.equal(readRunUsage(measured, 'fixture', 0.5).usage.sdkEstimateUsd, null);
  assert.equal(readRunUsage(measured, 'fixture', 0).usage.cacheReadTokens, 0);
});

test('repeated stop and shutdown preserve the first cancellation and finalize once', async () =>
  fixture(async (base, project) => {
    const store = new Store(join(base, 'data'));
    const runner = new AgentRunner(store, new PermissionService(store), new FileRecords(store));
    const run = runData();
    const projectId = run.projectId;
    assert.ok(projectId);
    const at = now();
    store.put('projects', {
      id: projectId,
      name: 'fixture',
      path: project,
      branch: '',
      available: true,
      createdAt: at,
    });
    store.put('sessions', {
      id: run.sessionId,
      projectId,
      title: 'fixture',
      status: 'active',
      sdkSessionId: null,
      createdAt: at,
      updatedAt: at,
      draft: emptyDraft(),
    });
    store.put('runs', { ...run, status: 'queued', startedAt: null });
    try {
      runner.start(run, 'stop during startup');
      runner.stop(run.id);
      runner.stop(run.id);
      assert.equal(store.get('runs', run.id).status, 'stopping');
      await runner.shutdown();
      assert.equal(store.get('runs', run.id).status, 'stopped');
      const { events } = store.runHistory(run.id);
      assert.deepEqual(
        events.filter((e) => e.payload.status === 'stopping').map((e) => e.payload.reason),
        ['user'],
      );
      assert.equal(events.filter((e) => e.type === 'run.finished').length, 1);
      assert.ok(events.every((e) => e.type !== 'process.spawned'));
    } finally {
      await runner.shutdown();
      store.close();
    }
  }));

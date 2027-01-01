/**
 * @file 验证配对运行时的按需探测与并发取消。
 * @implementation 使用真实 HTTP、隔离数据及带启动计数的 Pi 协议替身。
 * @updated 2027-01-01T21:47:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import test from 'node:test';
import { z } from 'zod';
import { createApp } from '#server/app.js';
import { desktopPairingHeader } from '#shared/desktop/host.js';
import { interopCreatedSchema, interopEnginesSchema } from '#shared/sessions/interop/http.js';
import { until } from '../fixtures/terminal-process-double.js';

test(
  'scoped HTTP engine probes share a child and survive one client abort',
  {
    skip: process.platform !== 'linux' || process.arch !== 'x64',
    timeout: 15000,
  },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'atelier-probe-'));
    const old = { ...process.env };
    const data = join(root, 'data');
    const project = join(root, 'project');
    const executable = join(root, 'pi');
    const log = join(root, 'spawn');
    await Promise.all([mkdir(data), mkdir(project), writeFile(log, '')]);
    process.env.HOME = root;
    process.env.ATELIER_CODEX_BIN = join(root, 'missing-codex');
    process.env.ATELIER_CODEX_HOME = root;
    process.env.ATELIER_ACP_BIN = join(root, 'missing-copilot');
    process.env.ATELIER_ACP_HOME = root;
    process.env.ATELIER_OPENCODE_BIN = join(root, 'missing-opencode');
    process.env.ATELIER_PI_BIN = executable;
    const reply = JSON.stringify({
      type: 'response',
      id: 'get_available_models',
      command: 'get_available_models',
      success: true,
      data: { models: [{ provider: 'loopback', id: 'fixture' }] },
    });
    await writeFile(
      executable,
      '#!' +
        process.execPath +
        '\n' +
        'require("node:fs").appendFileSync(' +
        JSON.stringify(log) +
        ',"x");\n' +
        'process.stdin.once("data",()=>setTimeout(()=>process.stdout.end(' +
        JSON.stringify(reply + '\n') +
        '),350));\n',
      { mode: 0o700 },
    );
    await writeFile(
      join(data, 'local-engines.json'),
      JSON.stringify({ codex: false, acp: false, opencode: false, pi: true }),
    );
    const pairing = randomUUID();
    const app = await createApp({
      root,
      data,
      nativeExecution: true,
      desktopPairing: pairing,
    }).catch(async (error: unknown) => {
      process.env = old;
      await rm(root, { force: true, recursive: true });
      throw error;
    });
    try {
      app.server.listen(0, '127.0.0.1');
      await once(app.server, 'listening');
      const address = app.server.address();
      assert.ok(address && typeof address === 'object');
      const origin = 'http://127.0.0.1:' + address.port;
      const headers: Record<string, string> = {
        Origin: origin,
        'Content-Type': 'application/json',
        [desktopPairingHeader]: pairing,
      };
      async function request(path: string, body?: object, signal?: AbortSignal) {
        return fetch(origin + '/api/' + path, {
          headers,
          signal,
          method: body ? 'POST' : 'GET',
          body: JSON.stringify(body),
        });
      }
      headers['x-atelier-token'] = z
        .object({ csrfToken: z.string() })
        .parse(await (await request('bootstrap')).json()).csrfToken;
      const {
        project: { id: projectId },
      } = z
        .object({ project: z.object({ id: z.string() }) })
        .parse(await (await request('projects', { path: project })).json());
      const { target } = interopCreatedSchema.parse(
        await (await request('interop/sessions', { projectId, engine: 'pi' })).json(),
      );
      const started = () => readFileSync(log, 'utf8').length;
      assert.equal(started(), 1, 'Session creation probes independently');
      const endpoint = 'interop/engines?projectId=' + projectId;
      const current = endpoint + '&sessionId=' + target.sessionId;
      assert.equal((await request(current + '&engine=claude')).status, 409);
      assert.deepEqual(
        interopEnginesSchema
          .parse(await (await request(endpoint + '&engine=claude')).json())
          .engines.map((item) => item.engine),
        ['claude'],
      );
      assert.equal(started(), 1);
      const local = z
        .object({ engines: z.array(z.object({ engine: z.string() })) })
        .parse(await (await request('interop/local?engine=codex')).json());
      assert.deepEqual(
        local.engines.map((item) => item.engine),
        ['codex'],
      );
      assert.equal(started(), 1, 'Inline repair leaves the enabled Pi profile untouched');

      const abort = new AbortController();
      const first = assert.rejects(request(current + '&engine=pi', undefined, abort.signal), {
        name: 'AbortError',
      });
      await until(() => started() === 2);
      const start = performance.now();
      const duplicate = request(current + '&engine=pi');
      const projectProbe = request(endpoint + '&engine=pi');
      await setTimeout(40);
      abort.abort();
      await first;
      const [same, rootOnly] = await Promise.all([duplicate, projectProbe]);
      const elapsedMs = Math.round(performance.now() - start);
      const session = interopEnginesSchema.parse(await same.json());
      assert.deepEqual(session.target, target);
      assert.deepEqual(
        session.engines.map((item) => item.engine),
        ['pi'],
      );
      assert.equal(session.engines[0]?.available, true);
      assert.equal(interopEnginesSchema.parse(await rootOnly.json()).target, undefined);
      assert.equal(started(), 2, 'One child served three overlapping HTTP reads');

      const active = request(current + '&engine=pi');
      await until(() => started() === 3);
      assert.equal(
        (await request('interop/local', { action: 'disable', engine: 'pi' })).status,
        200,
      );
      assert.equal((await active).status, 409, 'Preference changes fence off an in-flight result');
      assert.equal((await request('interop/sessions', { projectId, engine: 'pi' })).status, 409);
      const latest = interopEnginesSchema.parse(await (await request(endpoint)).json());
      assert.deepEqual(
        latest.engines.map((item) => item.engine),
        ['claude', 'codex', 'acp', 'opencode', 'pi'],
      );
      assert.equal(latest.engines.at(-1)?.reason, 'disabled');
      assert.equal(started(), 3);
      t.diagnostic(
        'Concurrent scoped HTTP probe completed in ' +
          elapsedMs +
          ' ms with one 350 ms Pi process double',
      );
    } finally {
      await app.close();
      process.env = old;
      await rm(root, { force: true, recursive: true });
    }
  },
);

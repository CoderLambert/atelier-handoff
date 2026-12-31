/**
 * @file 验证个人偏好仅接受活动项目的宿主 API 请求。
 * @implementation 隔离运行时核对配对、沙箱不透明来源、跨站与令牌校验并验证预览无插件降级和保存冲突。
 * @updated 2027-01-01T01:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { desktopPairingHeader } from '#shared/desktop/host.js';
import { now } from '#shared/errors.js';
import { createApp } from '#server/app.js';

test('ordinary plugin origins cannot read local preferences or replay owner actions', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-personal-http-'));
  const pairing = randomUUID();
  const app = await createApp({ root, data: join(root, 'data'), desktopPairing: pairing });
  t.after(async () => {
    try {
      await app.close();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  const id = randomUUID();
  app.store.put('projects', {
    id,
    name: 'test',
    path: root,
    available: true,
    branch: '',
    createdAt: now(),
  });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const address = app.server.address();
  assert.ok(address && typeof address === 'object');
  const base = 'http://127.0.0.1:' + address.port + '/api';
  const api = base + '/projects/' + id + '/personal-memory';
  const headers = { [desktopPairingHeader]: pairing, 'content-type': 'application/json' };
  const { csrfToken } = z
    .object({ csrfToken: z.string() })
    .parse(await (await fetch(base + '/bootstrap', { headers })).json());
  const owner = { ...headers, 'x-atelier-token': csrfToken };
  const payload = {
    revision: 0,
    projectRevision: 0,
    enabled: true,
    choices: ['english'],
    confirmed: true,
  };
  const put = { method: 'PUT', body: JSON.stringify(payload) };
  assert.equal((await fetch(api, { ...put, headers })).status, 403);
  assert.equal((await fetch(api, { ...put, headers: owner })).status, 200);
  for (const sender of [
    {},
    { ...owner, origin: 'null' },
    { ...owner, origin: 'https://other.invalid' },
    { ...owner, 'sec-fetch-site': 'cross-site' },
  ]) {
    const blocked = await fetch(api, { headers: sender });
    assert.equal(blocked.status, 403);
    assert.doesNotMatch(await blocked.text(), /english/);
  }
  assert.equal((await fetch(api.replace(id, randomUUID()), { headers })).status, 404);
  const request = { method: 'POST', headers: owner, body: '{}' };
  assert.deepEqual(await (await fetch(api + '/preview', request)).json(), {
    available: false,
    choices: [],
  });
  assert.equal(
    (
      await fetch(api + '/preview', {
        ...request,
        body: JSON.stringify({ projectId: randomUUID() }),
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await fetch(api, {
        ...put,
        headers: owner,
        body: JSON.stringify({ ...payload, choices: ['chinese'] }),
      })
    ).status,
    409,
  );
  const res = await fetch(api, { headers });
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), {
    revision: 1,
    projectRevision: 0,
    enabled: true,
    choices: ['english'],
  });
});

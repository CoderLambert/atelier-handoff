/**
 * @file 验证会话工具审批在异步检查后仍复核项目权限。
 * @implementation 使用真实审批服务、SQLite 与延迟工作树检查，确认撤权不提交裁决，恢复权属后可裁决。
 * @updated 2027-01-01T13:00:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { FileRecords } from '#server/infra/attachments/artifacts.js';
import { createTranscriptService } from '#server/modules/sessions/transcript/service.js';
import { Store } from '#server/store.js';
import { emptyDraft, now, type RunEvent } from '#shared/types.js';

function barrier() {
  let release = () => {};
  const promise = new Promise<void>((done) => {
    release = done;
  });
  return { promise, release };
}

test(
  'revocation during the workspace check stops a real permission decision before commit',
  { timeout: 5_000 },
  async () => {
    const directory = mkdtempSync(join(tmpdir(), 'atelier-transcript-decision-'));
    const store = new Store(directory);
    const abort = new AbortController();
    const checkStarted = barrier();
    const finishCheck = barrier();
    const requested = barrier();
    let checks = 0;
    const permissions = new PermissionService(store, 4_000, async () => {
      checks += 1;
      if (checks === 2) {
        checkStarted.release();
        await finishCheck.promise;
      }
    });
    const service = createTranscriptService(store, new FileRecords(store), permissions);

    try {
      const at = now();
      const project = store.put('projects', {
        id: 'project',
        name: 'Project',
        path: directory,
        branch: 'main',
        available: true,
        createdAt: at,
      });
      const session = store.put('sessions', {
        id: 'session',
        projectId: project.id,
        title: 'Session',
        status: 'active',
        sdkSessionId: null,
        draft: emptyDraft(),
        createdAt: at,
        updatedAt: at,
      });
      store.projectSessionRefs.attach(project.id, session.id, at);
      const run = store.put('runs', {
        id: 'run',
        sessionId: session.id,
        projectId: project.id,
        workspacePath: directory,
        prompt: 'fixture',
        mode: 'edit',
        status: 'running',
        createdAt: at,
        startedAt: at,
        endedAt: null,
        reason: null,
        error: null,
        retryOf: null,
        contextPaths: [],
        attachmentIds: [],
        plan: [],
        usage: null,
        config: store.config(),
      });
      const tool = store.put('tools', {
        id: 'tool',
        runId: run.id,
        sessionId: session.id,
        name: 'Bash',
        inputSummary: 'printf fixture',
        status: 'running',
        output: '',
        startedAt: at,
        endedAt: null,
      });
      const notice = (event: RunEvent) => {
        if (event.runId === run.id && event.type === 'permission.requested') requested.release();
      };
      store.events.on('event', notice);
      const wait = permissions.request(
        run,
        directory,
        {
          toolCallId: tool.id,
          kind: 'command',
          command: 'printf fixture',
          reason: 'test approval',
          requireManual: true,
        },
        abort.signal,
      );
      const result = wait.then(
        (resolved) => resolved,
        (error: unknown) => error,
      );
      try {
        await Promise.race([
          requested.promise,
          result.then(() => {
            throw new Error('Permission resolved before it was requested');
          }),
        ]);
        const { permissionId } = store.get('tools', tool.id);
        assert.ok(permissionId);
        const permission = store.get('permissions', permissionId);
        const scope = service.scope(session.id, project.id);
        const deciding = service.decide(scope, tool.id, permissionId, 'allow', permission.version);
        const rejected = assert.rejects(deciding, { code: 'SESSION_TRANSCRIPT_UNAVAILABLE' });
        await checkStarted.promise;
        store.projectSessionRefs.detach(project.id, session.id);
        finishCheck.release();
        await rejected;
        assert.equal(store.get('permissions', permissionId).status, 'pending');

        store.projectSessionRefs.attach(project.id, session.id, now());
        await service.decide(
          service.scope(session.id, project.id),
          tool.id,
          permissionId,
          'allow',
          permission.version,
        );
        assert.deepEqual(await result, store.get('permissions', permissionId));
        assert.equal(store.get('permissions', permissionId).status, 'allowed');
        assert.equal(store.get('permissions', permissionId).decisionSource, undefined);
      } finally {
        finishCheck.release();
        abort.abort();
        await result;
        store.events.off('event', notice);
      }
    } finally {
      store.close();
      rmSync(directory, { recursive: true, force: true });
    }
  },
);

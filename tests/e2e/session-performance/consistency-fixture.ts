/**
 * @file 提供十路时间线一致性验收的权威记录与受控传输。
 * @implementation 独立保存最新条目与连续日志，允许延迟、替换和拒绝单次 HTTP 响应。
 * @updated 2027-01-01T16:17:00+08:00
 */
import assert from 'node:assert/strict';
import { emptyDraft } from '@shared/sessions/types';
import type { Snapshot } from '@/api/types';
import type { TranscriptChanges, TranscriptChange } from '@shared/sessions/performance/change-feed';
import type { TranscriptScope } from '@shared/sessions/performance/identity';
import type { TranscriptPage } from '@shared/sessions/performance/reads';
import type { TranscriptEntry } from '@shared/sessions/performance/projection';

const date = '2027-01-01T00:00:00.000Z';
const pageSize = 4;
const inline = (text: string) => ({ format: 'inline' as const, text });
type Message = Extract<TranscriptEntry, { kind: 'message' }>;
type Endpoint = 'changes' | 'tail' | 'history' | 'legacy' | 'context';
type Call = { endpoint: Endpoint; after: number | null; signal?: AbortSignal | null };

export function unavailable(status: 403 | 404 | 410) {
  const code =
    status === 410 ? 'SESSION_TRANSCRIPT_CURSOR_EXPIRED' : 'SESSION_TRANSCRIPT_UNAVAILABLE';
  return Response.json({ error: { code } }, { status });
}

export function deferred<T>() {
  let complete: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    complete = resolve;
  });
  return { promise, complete };
}

export class TranscriptAuthority {
  readonly calls: Call[] = [];
  readonly records = new Map<number, Message>();
  private readonly journal: TranscriptChange[] = [];
  private readonly faults: Array<{
    endpoint: Endpoint;
    respond: (call: Call) => Response | Promise<Response>;
  }> = [];
  readonly label: string;
  watermark = 8;
  scope: TranscriptScope;
  access: 'active' | 'revoked' | 'deleted' = 'active';
  retainedAfter = 8;

  constructor(index: number, projectId: string | null) {
    this.label = 'session-' + (index + 1);
    this.scope = {
      sessionId: '10000000-0000-4000-8000-' + String(index + 1).padStart(12, '0'),
      projectId,
      instanceId: 'instance-1',
      generation: 'generation-1',
    };
    for (let position = 1; position <= 8; position++) {
      // Deliberately reuse entry IDs and positions across sessions.
      const id = 'message:' + position;
      this.records.set(position, {
        id,
        messageId: String(position),
        kind: 'message',
        role: 'assistant',
        position,
        revision: position,
        createdAt: date,
        runId: this.label + '-run',
        text: inline(this.label + ':' + position + ':initial'),
      });
    }
  }

  sorted() {
    return [...this.records.values()].sort((a, b) => a.position - b.position);
  }

  replace(position: number, label: string) {
    const row = this.records.get(position);
    assert.ok(row);
    const text = inline(this.label + ':' + label);
    const seq = ++this.watermark;
    this.records.set(position, { ...row, revision: seq, text });
    this.journal.push({ type: 'text.replace', entryId: row.id, target: 'message', seq, text });
  }

  append(position: number, label: string) {
    const row = this.records.get(position);
    assert.ok(row && row.text.format === 'inline');
    const text = ':' + this.label + ':' + label;
    const seq = ++this.watermark;
    this.records.set(position, { ...row, revision: seq, text: inline(row.text.text + text) });
    this.journal.push({
      type: 'text.append',
      entryId: row.id,
      target: 'message',
      seq,
      text,
      baseRevision: row.revision,
      start: row.text.text.length,
    });
  }

  remove(position: number) {
    const row = this.records.get(position);
    assert.ok(row);
    this.records.delete(position);
    this.journal.push({ type: 'remove', entryId: row.id, seq: ++this.watermark });
  }

  rotateInstance() {
    this.scope = { ...this.scope, instanceId: 'instance-2', generation: 'generation-2' };
    this.expire();
  }

  expire() {
    this.retainedAfter = this.watermark;
  }

  page(before?: number): TranscriptPage {
    const eligible = this.sorted().filter((row) => before === undefined || row.position < before);
    const entries = eligible.slice(-pageSize);
    return {
      version: 1,
      scope: this.scope,
      watermark: this.watermark,
      entries,
      nextBefore: eligible.length > entries.length ? String(entries[0]?.position) : null,
      nextAfter: before === undefined || !entries.length ? null : String(entries.at(-1)?.position),
    };
  }

  changes(after: number): TranscriptChanges {
    const eligible = this.journal.filter((change) => change.seq > after);
    const changes = eligible.slice(0, 1);
    return {
      version: 1,
      scope: this.scope,
      after,
      through: after + changes.length,
      changes,
      hasMore: changes.length < eligible.length,
    };
  }

  inject(endpoint: Endpoint, respond: (call: Call) => Response | Promise<Response>) {
    this.faults.push({ endpoint, respond });
  }

  snapshot(): Snapshot {
    return {
      session: {
        id: this.scope.sessionId,
        projectId: this.scope.projectId,
        title: this.label,
        status: 'active',
        sdkSessionId: null,
        createdAt: date,
        updatedAt: date,
        draft: emptyDraft(),
      },
      project: null,
      messages: this.sorted().map((row) => ({
        id: row.messageId,
        sessionId: this.scope.sessionId,
        runId: row.runId ?? '',
        role: row.role,
        createdAt: row.createdAt,
        text: row.text.format === 'inline' ? row.text.text : '',
      })),
      runs: [],
      tools: [],
      permissions: [],
      artifacts: [],
      attachments: [],
      events: [],
      cursor: this.watermark,
    };
  }

  respond(endpoint: Endpoint, params: URLSearchParams, signal?: AbortSignal | null) {
    assert.equal(params.get('projectId'), endpoint === 'legacy' ? null : this.scope.projectId);
    const after = params.has('after') ? Number(params.get('after')) : null;
    const call = { endpoint, after, signal };
    this.calls.push(call);
    const faultIndex = this.faults.findIndex((fault) => fault.endpoint === endpoint);
    const [fault] = faultIndex < 0 ? [] : this.faults.splice(faultIndex, 1);
    if (fault) return fault.respond(call);
    if (this.access !== 'active') return unavailable(this.access === 'revoked' ? 403 : 404);
    if (endpoint === 'changes') {
      assert.notEqual(after, null);
      if (
        after === null ||
        after < this.retainedAfter ||
        params.get('instanceId') !== this.scope.instanceId ||
        params.get('generation') !== this.scope.generation
      )
        return unavailable(410);
      return Response.json(this.changes(after));
    }
    if (endpoint === 'legacy') return Response.json(this.snapshot());
    if (endpoint === 'context') {
      return Response.json({ ...this.snapshot(), scope: this.scope, companions: [], controls: [] });
    }
    return Response.json(
      this.page(endpoint === 'history' ? Number(params.get('before')) : undefined),
    );
  }
}

export function transcriptTransport(sessions: TranscriptAuthority[]) {
  const byId = new Map(sessions.map((authority) => [authority.scope.sessionId, authority]));
  return async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input, 'http://localhost');
    if (url.pathname === '/api/bootstrap') return Response.json({ csrfToken: 'consistency' });
    const [, api, resource, id, transcript, operation] = url.pathname.split('/');
    const authority = byId.get(id ?? '');
    assert.ok(api === 'api' && resource === 'sessions' && authority, url.pathname);
    if (!transcript) return authority.respond('legacy', url.searchParams, init?.signal);
    assert.equal(transcript, 'transcript');
    if (operation === 'changes' || operation === 'context') {
      return authority.respond(operation, url.searchParams, init?.signal);
    }
    assert.equal(operation, undefined);
    return authority.respond(
      url.searchParams.has('before') ? 'history' : 'tail',
      url.searchParams,
      init?.signal,
    );
  };
}

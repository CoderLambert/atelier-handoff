/**
 * @file 验证窗口投影的消息定位、正文绑定和重复利用。
 * @implementation 使用跨页文本片段和工具摘要，确认更正仅替换对应实体并保留草稿。
 * @updated 2027-01-01T13:39:00+08:00
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDraft } from '@shared/sessions/types';
import { adaptTranscript, type TranscriptMetadata } from '../transcript-adapter';
import { boundMessageBodies } from '../transcript-body-context';
import type { TranscriptWindow } from '../transcript-window';

const scope = { sessionId: 's', projectId: null, instanceId: 'instance', generation: 'g1' };
const at = '2027-01-01T00:00:00Z';
const metadata: TranscriptMetadata = {
  scope,
  controls: [],
  companions: [],
  runs: [],
  tools: [],
  messages: [],
  attachments: [],
  artifacts: [],
  events: [],
  permissions: [],
  cursor: 1,
  project: null,
  session: {
    id: 's',
    projectId: null,
    status: 'active',
    createdAt: at,
    updatedAt: at,
    sdkSessionId: null,
    title: 's',
    draft: { ...emptyDraft(), text: 'draft' },
  },
};
const window: TranscriptWindow = {
  scope,
  segments: [],
  watermark: 3,
  entries: [
    {
      kind: 'message',
      role: 'assistant',
      id: 'message:m',
      messageId: 'm',
      runId: 'r',
      createdAt: at,
      position: 1,
      revision: 1,
      text: { format: 'inline', text: 'a🙂b' },
    },
    {
      kind: 'text-part',
      id: 'p',
      messageId: 'm',
      runId: 'r',
      position: 2,
      revision: 2,
      start: 1,
      end: 3,
      at,
      transcriptOrder: 3,
    },
    {
      kind: 'tool',
      id: 'tool:t',
      toolCallId: 't',
      runId: 'r',
      position: 3,
      revision: 3,
      name: 'Read',
      status: 'succeeded',
      startedAt: at,
      endedAt: at,
      hasDetails: true,
    },
  ],
};
test('unchanged tool and message identities survive unrelated updates and a correction keeps the draft', () => {
  const first = adaptTranscript(window, metadata, new Map());
  const next = adaptTranscript({ ...window, watermark: 4 }, metadata, new Map());
  assert.equal(next.messages[0], first.messages[0]);
  assert.equal(next.tools[0], first.tools[0]);
  assert.equal(next.tools[0]?.output, '');
  const part = next.messages[0]?.transcriptParts?.[0];
  assert.ok(part);
  assert.equal(next.messages[0]?.text.slice(part.start, part.end), '🙂');
  const corrected = adaptTranscript(
    {
      ...window,
      entries: window.entries.map((e) =>
        e.kind === 'message' ? { ...e, revision: 4, text: { format: 'inline', text: 'azxb' } } : e,
      ),
    },
    metadata,
    new Map(),
  );
  assert.notEqual(corrected.messages[0], first.messages[0]);
  assert.equal(corrected.tools[0], first.tools[0]);
  assert.equal(corrected.session.draft.text, 'draft');
});
test('a partial assistant body retains the reading action even beyond the preview', () => {
  const original = window.entries[0];
  assert.ok(original?.kind === 'message');
  const snapshot = adaptTranscript(
    {
      ...window,
      entries: [
        {
          ...original,
          text: {
            format: 'reference',
            contentId: 'c',
            preview: 'a',
            revision: 1,
            utf16Length: 100,
          },
        },
      ],
    },
    metadata,
    new Map(),
  );
  assert.deepEqual(boundMessageBodies(snapshot.messages[0]), ['c']);
  assert.equal(snapshot.messages[0]?.transcriptParts?.[0]?.end, 1);
});

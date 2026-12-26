/**
 * @file GenUI Storybook 共享渲染容器与模板编译辅助工具。
 * @implementation 通过真实 validateUiSpec -> RenderUiCard 链路渲染组件并收集事件日志。
 * @updated 2026-12-26T06:24:00-08:00
 */
import { useMemo, useState } from 'react';
import type { StoryObj } from '@storybook/react-vite';
import type { ToolCall } from '@shared/types';
import {
  compileUiTemplate,
  RENDER_UI_TOOL_NAME,
  renderUiToolOutputSchema,
  validateUiSpec,
  type AtelierUiSpec,
} from '@shared/ui-catalog';
import { RenderUiCard } from '../render-ui-card';

interface ActionLogEntry {
  kind: 'send_reply' | 'open_url' | 'open_file' | 'output';
  payload: string;
}

export interface GenUiStoryHarnessProps {
  title: string;
  spec: unknown;
  status?: ToolCall['status'];
  rawOutput?: string;
  disabled?: boolean;
  canOpenFile?: boolean;
}

export type GenUiStory = StoryObj<typeof GenUiStoryHarness>;

const storyTimestamp = '2026-12-10T14:25:00.000Z';

export function mustCompileTemplate(template: string, data: unknown, title: string): AtelierUiSpec {
  const res = compileUiTemplate(template, data, title);
  if (!res.ok) throw new Error(`Template compile failed: ${template}`);
  return res.spec;
}

export function GenUiStoryHarness({
  title,
  spec,
  status = 'succeeded',
  rawOutput,
  disabled = false,
  canOpenFile = true,
}: GenUiStoryHarnessProps) {
  const [logs, setLogs] = useState<ActionLogEntry[]>([]);

  const tool = useMemo<ToolCall>(() => {
    let output = rawOutput ?? '';
    if (status === 'succeeded' && rawOutput === undefined) {
      const validated = validateUiSpec(spec);
      if (validated.ok) {
        const envelope = renderUiToolOutputSchema.parse({
          ok: true,
          version: 1,
          title,
          spec: validated.spec,
          elementCount: validated.elementCount,
          actions: validated.actions,
        });
        output = JSON.stringify(envelope);
      } else {
        output = validated.issues.map((i) => `${i.path}: ${i.message}`).join('; ');
      }
    }
    return {
      id: `story-${title}`,
      runId: 'story-run',
      sessionId: 'story-session',
      name: RENDER_UI_TOOL_NAME,
      transcriptOrder: 1,
      inputSummary: JSON.stringify({ title }),
      status,
      output,
      startedAt: storyTimestamp,
      endedAt: status === 'running' ? null : storyTimestamp,
    };
  }, [rawOutput, spec, status, title]);

  const appendLog = (kind: ActionLogEntry['kind'], payload: string) => {
    setLogs((prev) => [...prev, { kind, payload }]);
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
      <RenderUiCard
        tool={tool}
        disabled={disabled}
        canOpenFile={canOpenFile}
        onOutput={(t) => appendLog('output', t.id)}
        onSendUiReply={(text) => {
          appendLog('send_reply', text);
          return true;
        }}
        onOpenUiUrl={(url) => {
          appendLog('open_url', url);
        }}
        onOpenUiFile={(path) => {
          appendLog('open_file', path);
          return true;
        }}
      />
      <div
        data-testid="genui-story-action-log"
        className="rounded-lg border border-border bg-muted/40 p-3 font-mono text-xs text-muted-foreground"
      >
        <div className="mb-1 font-sans text-xs font-medium text-foreground">
          Action Events ({logs.length})
        </div>
        {logs.length === 0 ? (
          <div>No action triggered yet.</div>
        ) : (
          <ul className="space-y-1">
            {logs.map((entry, idx) => (
              <li key={`${entry.kind}-${idx}`} data-action-kind={entry.kind}>
                [{entry.kind}] {entry.payload}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

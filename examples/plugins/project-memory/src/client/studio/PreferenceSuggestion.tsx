/**
 * @file 展示仅限当前项目的一条待确认偏好及其将替换的内容。
 * @implementation 只传递候选 ID，使用宿主按钮互斥提交，失败留在原位供重试。
 * @updated 2026-12-31T22:21:00+08:00
 */
import { useState } from 'react';
import { useSuggestionCopy } from '../suggestion-copy';
import type { HostUiComponents, MemorySuggestion, SuggestionAction } from '../types';

interface PreferenceSuggestionProps {
  readonly projectId: string;
  readonly suggestion: MemorySuggestion;
  readonly ui: HostUiComponents;
  readonly onResolve: (projectId: string, action: SuggestionAction, id: string) => Promise<void>;
}

export function PreferenceSuggestion({
  projectId,
  suggestion,
  ui,
  onResolve,
}: PreferenceSuggestionProps) {
  const { Button, Badge } = ui;
  const copy = useSuggestionCopy();
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle');
  const busy = status === 'busy';

  async function resolve(action: SuggestionAction) {
    setStatus('busy');
    try {
      await onResolve(projectId, action, suggestion.id);
      setStatus('idle');
    } catch {
      setStatus('failed');
    }
  }

  return (
    <section className="pm-card pm-suggestion" aria-label={copy.heading} aria-busy={busy}>
      <div className="pm-form-row">
        <Badge variant="secondary">{copy.heading}</Badge>
        <strong>{suggestion.title}</strong>
      </div>
      <div className="pm-suggestion-text">{suggestion.content}</div>
      {suggestion.previousContent && (
        <div className="pm-suggestion-text pm-suggestion-detail">
          {copy.replaces}: <s>{suggestion.previousContent}</s>
        </div>
      )}
      <div className="pm-form-footer">
        <span className="pm-suggestion-detail">
          {copy.scope} <code>.atelier/project-memory.json</code>
        </span>
        <div className="pm-form-row">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void resolve('memory.dismissSuggestion')}
          >
            {copy.dismiss}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => void resolve('memory.acceptSuggestion')}
          >
            {copy.save}
          </Button>
        </div>
      </div>
      {status === 'failed' && (
        <div className="pm-error-banner" role="alert">
          {copy.failure}
        </div>
      )}
    </section>
  );
}

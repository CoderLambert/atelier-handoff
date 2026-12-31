/**
 * @file examples/plugins/project-memory/src/client/studio/MemoryForm.tsx
 * @implementation 独立编辑召回策略与置顶状态，校验触发词并保留规则复核流程。
 * @updated 2027-01-01T00:32:00+08:00
 */

import { useRef, useState } from 'react';
import { useRecallCopy } from '../recall-copy';
import {
  parseTriggerList,
  recallSchema,
  type Recall,
  FORM_CATEGORIES,
  type HostUiComponents,
  type MemoryCategory,
  type MemoryState,
} from '../types';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { RuleAdvisor } from './RuleAdvisor';
import { useRuleAdvisor } from './use-rule-advisor';
import { X } from 'lucide-react';
import { HostTooltip } from '../host-tooltip';

export interface MemoryFormProps {
  readonly sdk: AtelierHostSDK;
  readonly projectId: string;
  readonly state: MemoryState;
  readonly editingId: string | null;
  readonly title: string;
  readonly category: MemoryCategory;
  readonly content: string;
  readonly tagsInput: string;
  readonly pinned: boolean;
  readonly saving: boolean;
  readonly ui: Pick<HostUiComponents, 'Button' | 'Input' | 'Checkbox' | 'Textarea'>;
  readonly setTitle: (value: string) => void;
  readonly setCategory: (value: MemoryCategory) => void;
  readonly setContent: (value: string) => void;
  readonly setTagsInput: (value: string) => void;
  readonly setPinned: (value: boolean) => void;
  readonly onClose: () => void;
  readonly initialRecall: Recall;
  readonly onSubmit: (policy: Recall) => void;
}

export function MemoryForm({
  sdk,
  projectId,
  state,
  editingId,
  title,
  category,
  content,
  tagsInput,
  pinned,
  saving,
  ui,
  setTitle,
  setCategory,
  setContent,
  setTagsInput,
  setPinned,
  onClose,
  onSubmit,
  initialRecall,
}: MemoryFormProps) {
  const { Button, Input, Checkbox, Textarea } = ui;
  const copy = useRecallCopy();
  const [mode, setMode] = useState(initialRecall.mode);
  const [words, setWords] = useState(
    initialRecall.mode === 'triggers' ? initialRecall.terms.join(', ') : '',
  );
  const policy = recallSchema.safeParse(
    mode === 'triggers' ? { mode, terms: parseTriggerList(words) } : { mode },
  ).data;
  const save = () => {
    if (policy) onSubmit(policy);
  };
  const textarea = useRef<HTMLTextAreaElement>(null);
  const rule = category === 'rule';
  const advisor = useRuleAdvisor({ sdk, projectId, state }, editingId, title, content, rule);
  const confirm = rule && advisor.confirming && !advisor.blocked;
  return (
    <form
      className="pm-card pm-form-card"
      onSubmit={(event) => {
        event.preventDefault();
        if (!saving && policy) advisor.submit(save);
      }}
    >
      <div className="pm-form-header">
        <span className="pm-form-heading">{editingId ? 'Edit Memory' : 'New Project Memory'}</span>
        <HostTooltip content="Close form">
          <button
            type="button"
            className="pm-icon-btn"
            disabled={saving}
            onClick={onClose}
            aria-label="Close form"
          >
            <X size={13} aria-hidden="true" />
          </button>
        </HostTooltip>
      </div>

      <div className="pm-form-row">
        <Input
          type="text"
          className="pm-form-title-input"
          disabled={saving}
          value={title}
          aria-label="Memory title"
          onChange={(e) => setTitle(e.target.value)}
          placeholder='Title (e.g. "ESM Relative Imports" or "ADR-04: Auth Tokens")'
        />
        <div className="pm-tabs" role="radiogroup" aria-label="Memory category">
          {FORM_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              disabled={saving}
              role="radio"
              aria-checked={category === cat.id}
              className="pm-tab-btn"
              data-active={category === cat.id ? 'true' : 'false'}
              onClick={() => setCategory(cat.id)}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      <Textarea
        ref={textarea}
        disabled={saving}
        className="pm-textarea"
        value={content}
        aria-label="Memory content"
        onChange={(e) => setContent(e.target.value)}
        placeholder={
          category === 'command'
            ? 'Enter shell command and brief explanation...'
            : 'Write the durable rule, decision, pitfall, or note...'
        }
      />

      <div role="group" aria-label={copy.label} className="pm-form-row">
        <span>{copy.label}</span>
        {(['always', 'relevant', 'triggers', 'manual'] as const).map((choice) => (
          <Button
            key={choice}
            type="button"
            aria-pressed={mode === choice}
            size="xs"
            variant={mode === choice ? 'secondary' : 'outline'}
            disabled={saving || advisor.submitting}
            onClick={() => setMode(choice)}
          >
            {copy[choice]}
          </Button>
        ))}
      </div>
      {mode === 'triggers' && (
        <Input
          value={words}
          aria-label={copy.input}
          placeholder={copy.example}
          disabled={saving || advisor.submitting}
          onChange={(event) => setWords(event.target.value)}
        />
      )}
      <span role="status" className="pm-suggestion-detail">
        {policy ? copy.hint[mode] : copy.invalid}
      </span>
      {rule && <RuleAdvisor advisor={advisor} Button={Button} saving={saving} />}

      <div className="pm-form-footer">
        <div className="pm-form-meta-inputs">
          <Input
            type="text"
            className="pm-tags-input"
            disabled={saving || advisor.submitting}
            value={tagsInput}
            aria-label="Memory tags"
            onChange={(e) => setTagsInput(e.target.value)}
            placeholder="Tags (comma-separated)"
          />
          <label className="pm-checkbox-label">
            <Checkbox
              disabled={saving || advisor.submitting}
              checked={pinned}
              onCheckedChange={setPinned}
            />
            <span>{copy.pin}</span>
          </label>
        </div>

        <div className="pm-form-actions">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="pm-btn-sm"
            disabled={saving}
            onClick={onClose}
          >
            {rule ? advisor.copy.cancel : 'Cancel'}
          </Button>
          {confirm ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={() => {
                  advisor.edit();
                  textarea.current?.focus();
                }}
              >
                {advisor.copy.edit}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={saving || advisor.checking || !policy}
                onClick={() => advisor.submit(save, true)}
              >
                {advisor.advice === null ? advisor.copy.skip : advisor.copy.keep}
              </Button>
            </>
          ) : (
            <Button
              type="submit"
              variant="default"
              size="sm"
              className="pm-btn-sm"
              disabled={
                saving || advisor.submitting || !policy || (rule && Boolean(advisor.blocked))
              }
            >
              {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Save Memory'}
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}

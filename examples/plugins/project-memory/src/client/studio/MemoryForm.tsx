/**
 * @file examples/plugins/project-memory/src/client/studio/MemoryForm.tsx
 * @implementation Project Memory 内联新增与编辑表单组件。
 * @updated 2026-12-29T22:45:00-08:00
 */

import type { FormEvent } from 'react';
import { X } from 'lucide-react';
import { FORM_CATEGORIES, type HostUiComponents, type MemoryCategory } from '../types';
import { HostTooltip } from '../host-tooltip';

export interface MemoryFormProps {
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
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function MemoryForm({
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
}: MemoryFormProps) {
  const { Button, Input, Checkbox, Textarea } = ui;
  const handleSubmit = onSubmit;
  const setFormOpen = (_open: boolean) => onClose();
  const resetForm = () => {};
  return (
    <form className="pm-card pm-form-card" onSubmit={(e) => void handleSubmit(e)}>
      <div className="pm-form-header">
        <span className="pm-form-heading">{editingId ? 'Edit Memory' : 'New Project Memory'}</span>
        <HostTooltip content="Close form">
          <button
            type="button"
            className="pm-icon-btn"
            onClick={() => {
              setFormOpen(false);
              resetForm();
            }}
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

      <div className="pm-form-footer">
        <div className="pm-form-meta-inputs">
          <Input
            type="text"
            className="pm-tags-input"
            value={tagsInput}
            aria-label="Memory tags"
            onChange={(e) => setTagsInput(e.target.value)}
            placeholder="Tags (comma-separated)"
          />
          <label className="pm-checkbox-label">
            <Checkbox checked={pinned} onCheckedChange={setPinned} />
            <span>Pin for auto-inject</span>
          </label>
        </div>

        <div className="pm-form-actions">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="pm-btn-sm"
            onClick={() => {
              setFormOpen(false);
              resetForm();
            }}
          >
            Cancel
          </Button>
          <Button type="submit" variant="default" size="sm" className="pm-btn-sm" disabled={saving}>
            {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Save Memory'}
          </Button>
        </div>
      </div>
    </form>
  );
}

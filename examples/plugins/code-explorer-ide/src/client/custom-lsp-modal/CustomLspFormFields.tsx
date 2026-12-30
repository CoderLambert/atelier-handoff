/**
 * @file 自定义 LSP 弹窗的表单字段网格与根目录标记开关。
 * @implementation 从 CustomLspModal.tsx 拆分表单视图，保持 CSS Grid 布局与无障碍标签完全一致。
 * @updated 2026-12-29T23:44:00-08:00
 */
import type { Dispatch, SetStateAction } from 'react';
import type { PluginMessageKey } from '../i18n';
import type { CustomLspDraft } from './config-utils';

export interface CustomLspFormFieldsProps {
  readonly draft: CustomLspDraft;
  readonly isEditing: boolean;
  readonly setDraft: Dispatch<SetStateAction<CustomLspDraft>>;
  readonly t: (key: PluginMessageKey) => string;
}

export function CustomLspFormFields({ draft, isEditing, setDraft, t }: CustomLspFormFieldsProps) {
  return (
    <div className="ce-modal-grid">
      <label className="ce-modal-field">
        <span className="ce-modal-label">{t('customLsp.fieldId')}</span>
        <input
          type="text"
          className="ce-input"
          value={draft.id}
          disabled={isEditing}
          spellCheck={false}
          placeholder="custom.terraform"
          onChange={(ev) => setDraft((prev) => ({ ...prev, id: ev.target.value }))}
        />
      </label>

      <label className="ce-modal-field">
        <span className="ce-modal-label">{t('customLsp.fieldName')}</span>
        <input
          type="text"
          className="ce-input"
          value={draft.name}
          placeholder="Terraform Language Server"
          onChange={(ev) => setDraft((prev) => ({ ...prev, name: ev.target.value }))}
        />
      </label>

      <label className="ce-modal-field">
        <span className="ce-modal-label">{t('customLsp.fieldCommand')}</span>
        <input
          type="text"
          className="ce-input"
          value={draft.command}
          spellCheck={false}
          placeholder="terraform-ls"
          onChange={(ev) => setDraft((prev) => ({ ...prev, command: ev.target.value }))}
        />
      </label>

      <label className="ce-modal-field">
        <span className="ce-modal-label">{t('customLsp.fieldArgs')}</span>
        <input
          type="text"
          className="ce-input"
          value={draft.args}
          spellCheck={false}
          placeholder="serve"
          onChange={(ev) => setDraft((prev) => ({ ...prev, args: ev.target.value }))}
        />
      </label>

      <label className="ce-modal-field">
        <span className="ce-modal-label">{t('customLsp.fieldLanguageId')}</span>
        <input
          type="text"
          className="ce-input"
          value={draft.languageId}
          spellCheck={false}
          placeholder="terraform"
          onChange={(ev) => setDraft((prev) => ({ ...prev, languageId: ev.target.value }))}
        />
      </label>

      <label className="ce-modal-field">
        <span className="ce-modal-label">{t('customLsp.fieldExtensions')}</span>
        <input
          type="text"
          className="ce-input"
          value={draft.extensions}
          spellCheck={false}
          placeholder=".tf, .tfvars"
          onChange={(ev) => setDraft((prev) => ({ ...prev, extensions: ev.target.value }))}
        />
      </label>

      <label className="ce-modal-field">
        <span className="ce-modal-label">{t('customLsp.fieldFilenames')}</span>
        <input
          type="text"
          className="ce-input"
          value={draft.filenames}
          spellCheck={false}
          placeholder="Justfile"
          onChange={(ev) => setDraft((prev) => ({ ...prev, filenames: ev.target.value }))}
        />
      </label>

      <label className="ce-modal-field">
        <span className="ce-modal-label">{t('customLsp.fieldRootMarkers')}</span>
        <input
          type="text"
          className="ce-input"
          value={draft.rootMarkers}
          spellCheck={false}
          placeholder=".terraform, .git"
          onChange={(ev) => setDraft((prev) => ({ ...prev, rootMarkers: ev.target.value }))}
        />
      </label>

      <div className="ce-modal-switch-row ce-modal-span-full">
        <span className="ce-modal-label">{t('customLsp.fieldRequireRootMarker')}</span>
        <button
          type="button"
          role="switch"
          aria-checked={draft.requireRootMarker}
          className="ce-ext-switch"
          data-checked={draft.requireRootMarker}
          onClick={() =>
            setDraft((prev) => ({ ...prev, requireRootMarker: !prev.requireRootMarker }))
          }
        >
          <span className="ce-ext-switch-thumb" />
        </button>
      </div>
    </div>
  );
}

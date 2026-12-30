/**
 * @file 文件树行内重命名输入行组件。
 * @implementation 从 FileTreeList.tsx 拆分节点重命名输入框渲染，保持无障碍属性与键盘行为一致。
 * @updated 2026-12-29T23:44:00-08:00
 */
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { FileCode2, Folder, X } from 'lucide-react';
import type { VisibleTreeNode } from '../../file-tree-navigation';
import { HostTooltip } from '../../host-ui-registry';
import { fileAccentClass } from '../../types';
import { IndentGuides } from '../IndentGuides';
import type { InlineEditState } from '../types';

export interface InlineRenameRowProps {
  readonly node: VisibleTreeNode;
  readonly inlineDraft: string;
  readonly inlineError: string;
  readonly mutating: boolean;
  readonly inlineInputRef: MutableRefObject<HTMLInputElement | null>;
  readonly focusTreeRow: (targetPath: string | null) => void;
  readonly submitInlineEdit: () => Promise<void>;
  readonly setInlineEdit: Dispatch<SetStateAction<InlineEditState | null>>;
  readonly setInlineDraft: Dispatch<SetStateAction<string>>;
  readonly setInlineError: Dispatch<SetStateAction<string>>;
}

export function InlineRenameRow({
  node,
  inlineDraft,
  inlineError,
  mutating,
  inlineInputRef,
  focusTreeRow,
  submitInlineEdit,
  setInlineEdit,
  setInlineDraft,
  setInlineError,
}: InlineRenameRowProps) {
  return (
    <div className="ce-inline-edit-wrap" style={{ paddingLeft: `${node.depth * 14 + 8}px` }}>
      <IndentGuides depth={node.depth} />
      {node.isDirectory ? (
        <Folder size={14} className="ce-folder-icon" aria-hidden="true" />
      ) : (
        <FileCode2
          size={14}
          className={`ce-file-icon ${fileAccentClass(node.name)}`}
          aria-hidden="true"
        />
      )}
      <div className="ce-inline-input-col">
        <input
          ref={inlineInputRef}
          type="text"
          className="ce-inline-input"
          value={inlineDraft}
          disabled={mutating}
          aria-label={`Rename ${node.name}`}
          aria-invalid={inlineError ? true : undefined}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            setInlineDraft(e.target.value);
            if (inlineError) setInlineError('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void submitInlineEdit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setInlineEdit(null);
              setInlineError('');
              focusTreeRow(node.path);
            }
          }}
        />
        {inlineError && <div className="ce-inline-error">{inlineError}</div>}
      </div>
      <HostTooltip content="Cancel rename">
        <button
          type="button"
          className="ce-icon-btn ce-icon-btn--sm"
          aria-label="Cancel rename"
          onClick={() => {
            setInlineEdit(null);
            setInlineError('');
            focusTreeRow(node.path);
          }}
        >
          <X size={12} aria-hidden="true" />
        </button>
      </HostTooltip>
    </div>
  );
}

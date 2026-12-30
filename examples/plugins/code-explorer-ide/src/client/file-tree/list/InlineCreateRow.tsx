/**
 * @file 文件树行内新建文件/文件夹输入行组件。
 * @implementation 从 FileTreeList.tsx 拆分行内创建表单渲染，保持缩进引导线、键盘确认/取消与错误提示语义一致。
 * @updated 2026-12-29T23:44:00-08:00
 */
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { FileCode2, Folder, X } from 'lucide-react';
import { HostTooltip } from '../../host-ui-registry';
import { IndentGuides } from '../IndentGuides';
import type { InlineEditState } from '../types';

export interface InlineCreateRowProps {
  readonly parentDir: string;
  readonly depth: number;
  readonly inlineEdit: InlineEditState | null;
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

export function InlineCreateRow({
  parentDir,
  depth,
  inlineEdit,
  inlineDraft,
  inlineError,
  mutating,
  inlineInputRef,
  focusTreeRow,
  submitInlineEdit,
  setInlineEdit,
  setInlineDraft,
  setInlineError,
}: InlineCreateRowProps) {
  if (!inlineEdit || inlineEdit.mode === 'rename' || inlineEdit.parentDir !== parentDir) {
    return null;
  }
  const isDir = inlineEdit.mode === 'create-dir';
  return (
    <div
      key={`inline-create:${parentDir}`}
      className="ce-inline-edit-wrap"
      style={{ paddingLeft: `${depth * 14 + 8}px` }}
    >
      <IndentGuides depth={depth} />
      {isDir ? (
        <Folder size={14} className="ce-folder-icon" aria-hidden="true" />
      ) : (
        <FileCode2 size={14} className="ce-file-icon ce-file-icon--ts" aria-hidden="true" />
      )}
      <div className="ce-inline-input-col">
        <input
          ref={inlineInputRef}
          type="text"
          className="ce-inline-input"
          value={inlineDraft}
          disabled={mutating}
          placeholder={isDir ? 'Folder name...' : 'File name...'}
          aria-label={isDir ? 'New folder name' : 'New file name'}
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
              if (parentDir) focusTreeRow(parentDir);
            }
          }}
        />
        {inlineError && <div className="ce-inline-error">{inlineError}</div>}
      </div>
      <HostTooltip content="Cancel">
        <button
          type="button"
          className="ce-icon-btn ce-icon-btn--sm"
          aria-label="Cancel"
          onClick={() => {
            setInlineEdit(null);
            setInlineError('');
            if (parentDir) focusTreeRow(parentDir);
          }}
        >
          <X size={12} aria-hidden="true" />
        </button>
      </HostTooltip>
    </div>
  );
}

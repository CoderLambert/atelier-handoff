/**
 * @file 渲染输入区斜杠命令、Skill、MCP 工具与项目文件的浮层补全菜单。
 * @implementation 通过 Portal 渲染候选列表，支持快捷动作分组、点名预览、文件匹配高亮、加载/错误重试与键盘导航提示。
 * @updated 2026-12-31T22:53:00+08:00
 */
import { Fragment, type CSSProperties, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { AgentSessionInfo } from '@shared/types';
import { ChevronRight, File, Folder } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { formatBytes } from '@/utils/format';
import { messageOf } from '../api';
import { ExtensionKindIcon } from '../components';
import { skillSources } from '../inheritance/controls';
import type { choices, CompletionTrigger } from './model';
import { RoleOptions } from './role-options';
import type { MentionOptions } from './use-mention-options';
import type { PickerShortcutItem } from './types';
import { AppTooltip } from '@components/ui/tooltip';

function highlightMatch(text: string, query: string) {
  if (!query) return text;
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="ext-file-match">{text.slice(idx, idx + query.length)}</mark>
      {text.slice(idx + query.length)}
    </>
  );
}

interface PickerCompletionMenuProps {
  id: string;
  menuRef: RefObject<HTMLDivElement | null>;
  position: CSSProperties;
  projectId?: string;
  agent?: AgentSessionInfo;
  trigger: CompletionTrigger;
  isSlash: boolean;
  isFile: boolean;
  catalogAllowed: boolean;
  shortcuts: PickerShortcutItem[];
  mentions: MentionOptions;
  rows: ReturnType<typeof choices>;
  activeCount: number;
  selectedIndex: number;
  fileSearchError: unknown;
  fileSearchIsError: boolean;
  fileSearchIsPending: boolean;
  onRefetchFiles: () => void;
  previewError: boolean;
  previewLoading: boolean;
  onRefetchPreview: () => void;
  queryError: unknown;
  queryIsError: boolean;
  pickerLoading: boolean;
  onInvalidatePickers: () => void;
  onHoverIndex: (index: number) => void;
  onChoose: (index: number) => void;
}

export function PickerCompletionMenu({
  id,
  menuRef,
  position,
  projectId,
  agent,
  trigger,
  isSlash,
  isFile,
  catalogAllowed,
  shortcuts,
  mentions,
  rows,
  activeCount,
  selectedIndex,
  fileSearchError,
  fileSearchIsError,
  fileSearchIsPending,
  onRefetchFiles,
  previewError,
  previewLoading,
  onRefetchPreview,
  queryError,
  queryIsError,
  pickerLoading,
  onInvalidatePickers,
  onHoverIndex,
  onChoose,
}: PickerCompletionMenuProps) {
  const { t } = useUiTranslation('extensions');
  const { t: chat } = useUiTranslation('chat');

  if (typeof document === 'undefined') return null;
  const roles = (
    <RoleOptions
      id={id}
      mentions={mentions}
      selectedIndex={selectedIndex}
      onHoverIndex={onHoverIndex}
      onChoose={onChoose}
    />
  );
  const heading = mentions.directory
    ? t('picker.agents')
    : mentions.showRoles
      ? t('picker.filesAndAgents')
      : t('picker.filesHeading');

  return createPortal(
    <div
      ref={menuRef}
      className={isSlash ? 'ext-completion ext-completion-slash' : 'ext-completion'}
      style={position}
      onPointerDown={(event) => {
        if (event.button === 0) event.preventDefault();
      }}
    >
      {!isSlash && (
        <div className="ext-completion-head">
          <strong>
            {isFile ? heading : trigger.symbol === '/' ? t('picker.heading') : t('common.mcpTools')}
          </strong>
          <span>
            {trigger.symbol === '#' && !agent ? t('picker.mcpScope') : t('common.currentProject')}
          </span>
        </div>
      )}
      <div
        id={`${id}-list`}
        className="ext-completion-list"
        role="listbox"
        aria-label={
          isFile
            ? mentions.showRoles
              ? heading
              : t('picker.chooseFile')
            : trigger.symbol === '/'
              ? t('picker.chooseCommand')
              : t('picker.chooseMcp')
        }
      >
        {shortcuts.length > 0 && (
          <div role="group" aria-label={chat('commands.addGroup')}>
            <div className="ext-slash-heading" aria-hidden="true">
              {chat('commands.addGroup')}
            </div>
            {shortcuts.map((shortcut, rowIndex) => (
              <button
                key={`${shortcut.id}-${rowIndex}`}
                type="button"
                role="option"
                tabIndex={-1}
                id={`${id}-option-${rowIndex}`}
                data-option-index={rowIndex}
                aria-selected={selectedIndex === rowIndex}
                aria-disabled={shortcut.disabled || undefined}
                onPointerMove={() => onHoverIndex(rowIndex)}
                onClick={() => onChoose(rowIndex)}
              >
                <span className="ext-option-mark" aria-hidden="true">
                  <shortcut.icon />
                </span>
                <span className="ext-slash-title">
                  <strong>{shortcut.name}</strong>
                  <code>/{shortcut.id}</code>
                </span>
                <small className="ext-slash-description">{shortcut.description}</small>
              </button>
            ))}
          </div>
        )}
        {isFile && mentions.rolesFirst && roles}
        {isFile ? (
          mentions.directory ? null : mentions.files.length ? (
            mentions.files.map((file, index) => {
              const rowIndex = index + mentions.fileOffset;
              const queryLastSlash = trigger.query.lastIndexOf('/');
              const nameQuery =
                queryLastSlash >= 0 ? trigger.query.slice(queryLastSlash + 1) : trigger.query;
              return (
                <button
                  key={`${file.isDirectory ? 'dir' : 'file'}:${file.path}`}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  id={`${id}-option-${rowIndex}`}
                  data-option-index={rowIndex}
                  aria-selected={selectedIndex === rowIndex}
                  onPointerMove={() => onHoverIndex(rowIndex)}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    onChoose(rowIndex);
                  }}
                >
                  <span className="ext-option-mark" aria-hidden="true">
                    {file.isDirectory ? (
                      <Folder className="size-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <File className="size-4 shrink-0 text-muted-foreground" />
                    )}
                  </span>
                  <span className="ext-option-copy">
                    <strong className="ext-file-name">
                      {highlightMatch(file.name + (file.isDirectory ? '/' : ''), nameQuery)}
                    </strong>
                    {file.dir ? (
                      <small className="ext-file-dir">
                        {highlightMatch(file.dir, nameQuery || trigger.query)}
                      </small>
                    ) : null}
                  </span>
                  <span className="ext-option-kind">
                    {file.isDirectory ? (
                      <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
                    ) : file.size > 0 ? (
                      <span className="ext-file-size">{formatBytes(file.size)}</span>
                    ) : null}
                  </span>
                </button>
              );
            })
          ) : (
            <div className="ext-completion-empty" role="status">
              {fileSearchIsError ? (
                <>
                  {messageOf(fileSearchError)}{' '}
                  <Button variant="outline" size="sm" onClick={onRefetchFiles}>
                    {t('common.reload')}
                  </Button>
                </>
              ) : fileSearchIsPending ? (
                t('extensions.loading')
              ) : (
                t('picker.noFiles')
              )}
            </div>
          )
        ) : rows.length ? (
          rows.map((row, rowIndex) => {
            const optionIndex = rowIndex + shortcuts.length;
            return (
              <Fragment key={`${row.skillSource ?? row.item.kind}:${row.item.id}:${row.label}`}>
                {isSlash && rows[rowIndex - 1]?.item.kind !== row.item.kind && (
                  <div className="ext-slash-heading" role="presentation">
                    {row.item.kind === 'command' ? chat('commands.commandGroup') : row.kind}
                  </div>
                )}
                <button
                  type="button"
                  role="option"
                  tabIndex={-1}
                  id={`${id}-option-${optionIndex}`}
                  data-option-index={optionIndex}
                  aria-selected={selectedIndex === optionIndex}
                  onPointerMove={() => onHoverIndex(optionIndex)}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    onChoose(optionIndex);
                  }}
                >
                  <span className="ext-option-mark" aria-hidden="true">
                    <ExtensionKindIcon kind={row.item.kind} />
                  </span>
                  {isSlash ? (
                    <>
                      <span className="ext-slash-title">
                        <strong>{row.item.name}</strong>
                        <code>
                          {row.label}
                          {'argumentHint' in row.item && row.item.argumentHint
                            ? ` ${row.item.argumentHint}`
                            : ''}
                        </code>
                      </span>
                      {row.skillSource && 'effective' in row.item && (
                        <small className="ext-slash-source">
                          {row.item.library === 'global'
                            ? chat('commands.globalSkill')
                            : row.item.library === 'legacy'
                              ? chat('commands.legacySkill')
                              : t(skillSources[row.skillSource])}
                        </small>
                      )}
                      <AppTooltip content={row.description}>
                        <small className="ext-slash-description">{row.description}</small>
                      </AppTooltip>
                    </>
                  ) : (
                    <span className="ext-option-copy">
                      <strong>{row.label}</strong>
                      <small>
                        {row.skillSource ? t(skillSources[row.skillSource]) : null}
                        {row.skillSource && row.description ? ' · ' : null}
                        {row.description || (!row.skillSource && row.kind)}
                      </small>
                    </span>
                  )}
                  {isSlash || row.skillSource ? null : (
                    <span className="ext-option-kind">
                      {row.item.kind === 'mcp' && row.item.projectId !== projectId
                        ? t('picker.sharedApproval')
                        : row.kind}
                    </span>
                  )}
                </button>
              </Fragment>
            );
          })
        ) : null}
        {isFile && !mentions.rolesFirst && roles}
        {!isFile && (previewError || (catalogAllowed && isSlash && queryIsError)) ? (
          <div className="ext-completion-empty" role="status">
            {previewError ? t('inheritance.loadFailed') : messageOf(queryError)}{' '}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (previewError) onRefetchPreview();
                if (queryIsError) onInvalidatePickers();
              }}
            >
              {t('common.reload')}
            </Button>
          </div>
        ) : !isFile && !activeCount ? (
          <div className="ext-completion-empty" role="status">
            {queryIsError ? (
              <>
                {messageOf(queryError)}{' '}
                <Button variant="outline" size="sm" onClick={onInvalidatePickers}>
                  {t('common.reload')}
                </Button>
              </>
            ) : previewLoading || pickerLoading ? (
              t('extensions.loading')
            ) : trigger.symbol === '#' ? (
              t('picker.noTools')
            ) : (
              t('picker.noCommands')
            )}
          </div>
        ) : null}
      </div>
      {!isSlash && (
        <div className="ext-completion-footer">
          <span>{t('picker.selectHint')}</span>
          <span>{t('picker.confirmHint')}</span>
          <span>{t('picker.closeHint')}</span>
        </div>
      )}
    </div>,
    document.body,
  );
}

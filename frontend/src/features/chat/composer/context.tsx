/**
 * @file 展示输入草稿中的上下文、附件及引用。
 * @implementation 沿用草稿预览、上传反馈和移除操作的 DOM、无障碍名称与样式。
 * @updated 2026-12-25T15:40:00+08:00
 */
import { FileCode2, Folder, Paperclip, Quote, X } from 'lucide-react';
import { fileQuoteLocation, type MessageQuote } from '@shared/sessions/message-quotes';
import type { Attachment } from '@shared/types';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { AttachmentPreview } from '../attachment-preview';
import { AppTooltip } from '@components/ui/tooltip';

export function ComposerContextChips({
  contextPaths,
  attachmentIds,
  stagedAttachments,
  attachments,
  uploads,
  removing,
  disabled,
  onRemoveContext,
  onRemoveAttachment,
  onDismissUpload,
}: {
  contextPaths: readonly string[];
  attachmentIds: readonly string[];
  stagedAttachments?: ReadonlyMap<string, string>;
  attachments: readonly Attachment[];
  uploads: readonly { id: string; name: string; error?: string }[];
  removing: readonly string[];
  disabled: boolean;
  onRemoveContext: (path: string) => void;
  onRemoveAttachment: (id: string) => void;
  onDismissUpload: (id: string) => void;
}) {
  const { t } = useUiTranslation('chat');
  if (!contextPaths.length && !attachmentIds.length && !uploads.length) return null;
  const byId = new Map(attachments.map((item) => [item.id, item]));
  return (
    <div className="composer-chips-bar" aria-label={t('composer.draftContext')}>
      {contextPaths.map((path) => {
        const isDir = path.endsWith('/');
        const trimmed = isDir ? path.slice(0, -1) : path;
        const lastSlash = trimmed.lastIndexOf('/');
        const dir = lastSlash >= 0 ? trimmed.slice(0, lastSlash + 1) : '';
        const baseName = lastSlash >= 0 ? trimmed.slice(lastSlash + 1) : trimmed;
        const displayName = isDir ? `${baseName}/` : baseName;
        const Icon = isDir ? Folder : FileCode2;
        return (
          <AppTooltip key={path} content={path} side="top">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="context-chip context-chip--file"
              disabled={disabled}
              aria-label={t('composer.removeContext', { path })}

              onClick={() => onRemoveContext(path)}
            >
              <Icon className="context-chip-file-icon" aria-hidden="true" />
              <code className="context-chip-file-location">
                <strong className="context-chip-file-name">{displayName}</strong>
                {dir ? <span className="context-chip-file-dir">{dir}</span> : null}
              </code>
              <X className="context-chip-file-remove" data-icon="inline-end" aria-hidden="true" />
            </Button>
          </AppTooltip>
        );
      })}
      {attachmentIds.map((id) => {
        const item = byId.get(id);
        const name = item?.name ?? stagedAttachments?.get(id) ?? id;
        const isRemoving = removing.includes(id);
        return (
          <div key={id} className="context-chip attachment-chip">
            {item ? (
              <AttachmentPreview attachment={item}>
                <Paperclip data-icon="inline-start" aria-hidden="true" />
                <AppTooltip content={name} side="top">
                  <span className="truncate">{name}</span>
                </AppTooltip>
              </AttachmentPreview>
            ) : (
              <span>{name}</span>
            )}
            <AppTooltip
              content={isRemoving ? t('composer.removing') : t('composer.removeAttachmentTitle')}
              side="top"
            >
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="attachment-remove"
                disabled={disabled || isRemoving}
                aria-label={t('composer.removeAttachment', { name })}

                onClick={() => onRemoveAttachment(id)}
              >
                <X data-icon="inline-start" aria-hidden="true" />
              </Button>
            </AppTooltip>
          </div>
        );
      })}
      {uploads.map((entry) =>
        entry.error ? (
          <Button
            key={entry.id}
            type="button"
            variant="outline"
            size="xs"
            className="context-chip chat-upload-error"
            aria-label={t('composer.dismissUpload', { name: entry.name, error: entry.error })}
            onClick={() => onDismissUpload(entry.id)}
          >
            {t('composer.failedUpload', { name: entry.name, error: entry.error })}
            <X data-icon="inline-end" aria-hidden="true" />
          </Button>
        ) : (
          <span key={entry.id} className="context-chip" role="status">
            {t('composer.uploadingFile', { name: entry.name })}
          </span>
        ),
      )}
    </div>
  );
}

function formatFileQuoteLineRange(startLine: number, endLine: number): string {
  return endLine > startLine ? `L${startLine}-L${endLine}` : `L${startLine}`;
}

export function ComposerQuotes({
  quotes,
  disabled,
  onRemoveQuote,
}: {
  quotes?: readonly MessageQuote[];
  disabled: boolean;
  onRemoveQuote: (id: string) => void;
}) {
  const { t } = useUiTranslation('chat');
  if (!quotes?.length) return null;
  return (
    <ul
      className="composer-quotes"
      aria-label={t(quotes.some(({ file }) => file) ? 'composer.fileQuotes' : 'composer.quotes')}
    >
      {quotes.map((item, index) => {
        if (item.file) {
          const location = fileQuoteLocation(item.file);
          const lastSlash = item.file.path.lastIndexOf('/');
          const dir = lastSlash >= 0 ? item.file.path.slice(0, lastSlash + 1) : '';
          const fileName = lastSlash >= 0 ? item.file.path.slice(lastSlash + 1) : item.file.path;
          const lineBadge = formatFileQuoteLineRange(item.file.startLine, item.file.endLine);
          return (
            <li key={item.id} className="composer-quote composer-quote--file">
              <div className="composer-file-quote">
                <div className="composer-file-quote-header">
                  <FileCode2 className="composer-file-quote-icon" aria-hidden="true" />
                  <AppTooltip content={location} side="top">
                    <code className="composer-file-quote-location">
                      <strong className="composer-file-quote-name">{fileName}</strong>
                      {dir ? <span className="composer-file-quote-dir">{dir}</span> : null}
                    </code>
                  </AppTooltip>
                  <span className="composer-file-quote-lines">{lineBadge}</span>
                  <AppTooltip content={t('composer.removeQuote')} side="top">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      className="composer-quote-remove"
                      disabled={disabled}
                      aria-label={t('composer.removeQuoteNumber', { number: index + 1 })}

                      onClick={() => onRemoveQuote(item.id)}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </AppTooltip>
                </div>
                <pre className="composer-file-quote-code">
                  <code className="composer-quote-excerpt">{item.text}</code>
                </pre>
              </div>
            </li>
          );
        }
        return (
          <li key={item.id} className="composer-quote">
            <Quote data-icon="inline-start" className="composer-quote-mark" aria-hidden="true" />
            <span className="composer-quote-excerpt">{item.text}</span>
            <AppTooltip content={t('composer.removeQuote')} side="top">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="composer-quote-remove"
                disabled={disabled}
                aria-label={t('composer.removeQuoteNumber', { number: index + 1 })}

                onClick={() => onRemoveQuote(item.id)}
              >
                <X aria-hidden="true" />
              </Button>
            </AppTooltip>
          </li>
        );
      })}
    </ul>
  );
}

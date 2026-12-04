/**
 * @file 编排草稿附件的上传与移除。
 * @implementation 新会话附件先校验并暂存在窗口。已有会话串行上传或移除附件，逐项处理失败并保留发起操作时的会话归属。
 * @updated 2026-11-28T15:51:00+08:00
 */
import { useUiTranslation, translateError } from '@/i18n';
import { useRef, useState } from 'react';
import { useIsMutating } from '@tanstack/react-query';
import {
  attachmentImageMime,
  modelSupportsImageInput,
  type Attachment,
  type Draft,
} from '@shared/types';
import { attachmentKeys } from '@/use-query/attachments/keys';
import { useGatewayModels } from '@/use-query/settings/use-gateway-models';
import { hasUnsupportedImageAttachments } from '../composer/policy';
import {
  attachmentAccept,
  attachmentNonImageAccept,
  AttachmentValidationError,
  useUploadAttachment,
  validateAttachment,
} from '@/use-query/attachments/use-upload-attachment';
import { useRemoveAttachment } from '@/use-query/attachments/use-remove-attachment';
import { removeStagedAttachment, stageAttachment, stagedAttachment } from '../staged-attachments';

export type AttachmentActionError = { type: 'limit' } | { type: 'remove'; cause: unknown };
export type DraftChange = (draft: Draft | ((previous: Draft) => Draft), flush?: 'typing') => void;
interface UploadEntry {
  id: string;
  name: string;
  failure?: { cause: unknown };
}

export function useComposerAttachments({
  sessionId,
  draft,
  attachments,
  activeModel,
  newSession,
  onDraftChange,
  attachmentsAllowed,
  imageOnly = false,
  archived,
  submitting,
  onNotice,
  onError,
}: {
  sessionId: string;
  draft: Draft;
  attachments: readonly Pick<Attachment, 'id' | 'mime'>[];
  activeModel: string;
  newSession: boolean;
  onDraftChange: DraftChange;
  attachmentsAllowed: boolean;
  imageOnly?: boolean;
  archived: boolean;
  submitting: boolean;
  onNotice?: (
    key:
      | 'sideChat.imagesOnly'
      | 'composer.imageInputUnsupported'
      | 'composer.attachmentsDisabled'
      | 'composer.pasteBusy'
      | 'composer.dropBusy',
  ) => void;
  onError: (error: AttachmentActionError) => void;
}) {
  const { t } = useUiTranslation('chat');
  const pendingOperations = useRef(0);
  const [uploads, setUploads] = useState<UploadEntry[]>([]);
  const [removing, setRemoving] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const imageInputAllowed = modelSupportsImageInput(activeModel, useGatewayModels(true).data);
  const hasUnsupportedImageAttachment = hasUnsupportedImageAttachments(
    imageInputAllowed,
    draft.attachmentIds,
    attachments,
    newSession ? (id) => stagedAttachment(sessionId, id)?.file.name : undefined,
  );
  const upload = useUploadAttachment(sessionId, imageInputAllowed);
  const remove = useRemoveAttachment(sessionId);
  const mutationCount = useIsMutating({ mutationKey: attachmentKeys.operation(sessionId) });
  const busy = mutationCount > 0 || uploads.some((entry) => !entry.failure) || removing.length > 0;
  const canUpload = attachmentsAllowed && !archived && !submitting && !busy;

  function queueUpload(files: FileList | File[] | null) {
    if (!files || !canUpload || pendingOperations.current) return;
    const available = Math.max(0, 20 - draft.attachmentIds.length);
    if (files.length > available) onError({ type: 'limit' });
    for (const file of Array.from(files).slice(0, available)) {
      if (imageOnly && !attachmentImageMime(file.name)) {
        onNotice?.('sideChat.imagesOnly');
        continue;
      }
      const entryId = crypto.randomUUID();
      pendingOperations.current += 1;
      setUploads((previous) => [...previous, { id: entryId, name: file.name }]);
      const changeDraft = onDraftChange;
      const add = newSession
        ? validateAttachment(file, imageInputAllowed).then(() => stageAttachment(sessionId, file))
        : upload.mutateAsync(file).then(({ id }) => id);
      void add
        .then(
          (id) => {
            changeDraft((previous) => ({
              ...previous,
              attachmentIds: [...new Set([...previous.attachmentIds, id])],
            }));
            setUploads((previous) => previous.filter((entry) => entry.id !== entryId));
          },
          (failure: unknown) => {
            setUploads((previous) =>
              previous.map((entry) =>
                entry.id === entryId ? { ...entry, failure: { cause: failure } } : entry,
              ),
            );
          },
        )
        .finally(() => {
          pendingOperations.current -= 1;
        });
    }
  }

  function removeAttachment(attachmentId: string) {
    if (removing.includes(attachmentId) || archived || submitting) return;
    if (newSession) {
      removeStagedAttachment(sessionId, attachmentId);
      onDraftChange((previous) => ({
        ...previous,
        attachmentIds: previous.attachmentIds.filter((id) => id !== attachmentId),
      }));
      return;
    }
    pendingOperations.current += 1;
    setRemoving((previous) => [...previous, attachmentId]);
    const changeDraft = onDraftChange;
    void remove
      .mutateAsync(attachmentId)
      .then(
        () => {
          changeDraft((previous) => ({
            ...previous,
            attachmentIds: previous.attachmentIds.filter((id) => id !== attachmentId),
          }));
        },
        (failure: unknown) => onError({ type: 'remove', cause: failure }),
      )
      .finally(() => {
        pendingOperations.current -= 1;
        setRemoving((previous) => previous.filter((id) => id !== attachmentId));
      });
  }

  return {
    uploads: uploads.map(({ failure, ...entry }) => ({
      ...entry,
      error: failure
        ? failure.cause instanceof AttachmentValidationError
          ? t(failure.cause.translationKey)
          : translateError(failure.cause, t('attachment.uploadFailed'))
        : undefined,
    })),
    removing,
    pendingOperations,
    busy,
    canUpload,
    fileAccept: imageOnly
      ? 'image/png,image/jpeg,.png,.jpg,.jpeg'
      : imageInputAllowed
        ? attachmentAccept
        : attachmentNonImageAccept,
    imageInputAllowed,
    hasUnsupportedImageAttachment,
    dragging,
    dragHandlers(transient: boolean) {
      const dropAllowed = !transient && canUpload && draft.attachmentIds.length < 20;
      return {
        dropAllowed,
        onDragEnter(event: { dataTransfer: DataTransfer; preventDefault: () => void }) {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          dragDepth.current += 1;
          setDragging(true);
        },
        onDragOver(event: { dataTransfer: DataTransfer; preventDefault: () => void }) {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = dropAllowed ? 'copy' : 'none';
        },
        onDragLeave(event: { dataTransfer: DataTransfer }) {
          if (!event.dataTransfer.types.includes('Files')) return;
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (!dragDepth.current) setDragging(false);
        },
        onDrop(event: {
          dataTransfer: DataTransfer;
          preventDefault: () => void;
          stopPropagation: () => void;
        }) {
          if (!event.dataTransfer.types.includes('Files') && !event.dataTransfer.files.length)
            return;
          event.preventDefault();
          event.stopPropagation();
          dragDepth.current = 0;
          setDragging(false);
          if (transient) return;
          if (!canUpload || pendingOperations.current) {
            onNotice?.(!attachmentsAllowed ? 'composer.attachmentsDisabled' : 'composer.dropBusy');
            return;
          }
          queueUpload(event.dataTransfer.files);
        },
      };
    },
    handlePaste(
      event: { clipboardData: DataTransfer; preventDefault: () => void },
      blocked: boolean,
    ) {
      if (blocked) return;
      const files = Array.from(event.clipboardData.files)
        .filter((file) => file.type === 'image/png' || file.type === 'image/jpeg')
        .map((file, index) => {
          const extension = file.type === 'image/png' ? 'png' : 'jpg';
          const name = t('composer.screenshotName', {
            timestamp: Date.now(),
            number: index + 1,
            extension,
          });
          return new File([file], name, { type: file.type });
        });
      if (!files.length) return;
      if (!event.clipboardData.getData('text/plain')) event.preventDefault();
      if (!imageInputAllowed || !canUpload || pendingOperations.current) {
        onNotice?.(
          !imageInputAllowed
            ? 'composer.imageInputUnsupported'
            : !attachmentsAllowed
              ? 'composer.attachmentsDisabled'
              : 'composer.pasteBusy',
        );
        return;
      }
      queueUpload(files);
    },
    queueUpload,
    removeAttachment,
    dismissUpload: (id: string) =>
      setUploads((previous) => previous.filter((entry) => entry.id !== id)),
  };
}

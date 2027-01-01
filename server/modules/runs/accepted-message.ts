/**
 * @file 计算一条消息获接收后的会话草稿更新。
 * @implementation 计算标题与时间更新。通道消息保留桌面草稿，桌面提交仅清理仍匹配的草稿并保留适用的执行偏好。
 * @updated 2027-01-01T19:34:27+08:00
 */
import { codexPreferencesSchema } from '#shared/sessions/interop/codex.js';
import { formatMessageText } from '#shared/sessions/message-quotes.js';
import {
  emptyDraft,
  now,
  retainedSkillSelections,
  type Session,
  type UsedExtension,
} from '#shared/types.js';
import type { SessionMessageInput } from './message-input.js';

export function acceptedMessageChanges(
  latest: Session,
  original: Session,
  request: SessionMessageInput,
  executor: NonNullable<SessionMessageInput['executionPreference']>,
  retryOf: string | null,
  used?: UsedExtension[],
  preserveDraft = false,
  preservePreferences = false,
): Partial<Session> {
  const metadata = {
    title: latest.title === '新会话' ? request.text.slice(0, 40) : latest.title,
    updatedAt: now(),
  };
  if (preserveDraft) return metadata;
  const draftText = formatMessageText(latest.draft.text, latest.draft.messageQuotes).trim();
  return {
    ...metadata,
    ...(JSON.stringify(latest.draft) === JSON.stringify(original.draft) &&
    (!draftText || draftText === request.text)
      ? {
          draft: {
            ...emptyDraft(),
            ...codexPreferencesSchema.parse(latest.draft),
            mode:
              request.executionPreference && !retryOf
                ? request.mode
                : retryOf || request.approvalMode || latest.draft.approvalMode
                  ? latest.draft.mode
                  : request.mode,
            ...((retryOf ? latest.draft.executionPreference : request.executionPreference)
              ? { executionPreference: retryOf ? latest.draft.executionPreference : executor }
              : {}),
            ...(request.executionPreference && !retryOf
              ? { approvalMode: request.approvalMode }
              : latest.draft.approvalMode
                ? { approvalMode: latest.draft.approvalMode }
                : {}),
            ...(latest.draft.model ? { model: latest.draft.model } : {}),
            ...(latest.draft.effort ? { effort: latest.draft.effort } : {}),
            ...(latest.draft.advisorId ? { advisorId: latest.draft.advisorId } : {}),
            extensionSelections:
              retryOf || preservePreferences
                ? latest.draft.extensionSelections
                : retainedSkillSelections(used),
            ...(preservePreferences && {
              mode: latest.draft.mode,
              executionPreference: latest.draft.executionPreference,
              approvalMode: latest.draft.approvalMode,
            }),
          },
        }
      : {}),
  };
}

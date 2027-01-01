/**
 * @file 复核长会话审批证据并提交受会话约束的决定。
 * @implementation 证据匹配权威审批版本后才允许提交，范围撤销时取消动作并丢弃证据。
 * @updated 2027-01-01T14:00:00+08:00
 */
import type { Permission } from '@shared/types';
import type { TranscriptPermissionBinding } from '@/use-query/sessions/transcript-receipt';
import {
  isTranscriptTargetUnavailable,
  useTranscriptReceipt,
} from '@/use-query/sessions/transcript-receipt-queries';
import { useTranscriptPermissionDecision } from '@/use-query/sessions/use-transcript-permission-decision';
import { usePermissionExpiry } from './use-permission-review';

export function useScopedPermissionReview(live: Permission, binding: TranscriptPermissionBinding) {
  const { entry } = binding;
  const { query, current } = useTranscriptReceipt(binding);
  const { busy, clearError, decide, decisionError, submitted } =
    useTranscriptPermissionDecision(binding);
  const { expired, checkExpired } = usePermissionExpiry(live.expiresAt);

  const detail = current && !query.error ? query.data : undefined;
  const section = (kind: NonNullable<typeof detail>['sections'][number]['kind']) =>
    detail?.sections.find((item) => item.kind === kind)?.content;
  const inline = (text: ReturnType<typeof section>) =>
    text?.format === 'inline' ? text.text : null;
  const command = section('command');
  const before = section('permission-before');
  const after = section('permission-after');
  const diff = section('permission-diff');
  const reason = section('permission-reason');
  const permission: Permission = {
    ...live,
    path: detail?.permission?.path ?? null,
    command: inline(command),
    before: inline(before),
    after: inline(after),
    diff: inline(diff) ?? '',
    reason: inline(reason) ?? '',
  };
  const operation = ['browser', 'command', 'mcp'].includes(live.kind);
  const pageDiff = [before, after, diff].some((text) => text?.format === 'reference');
  const evidence = detail?.sections.filter(({ kind, content }) => {
    if (kind === 'permission-reason') return content.format === 'reference';
    if (operation) return kind === 'command' && content.format === 'reference';
    return kind.startsWith('permission-') && pageDiff;
  });
  const review =
    detail && (operation ? command?.format !== 'reference' : !pageDiff)
      ? {
          permission,
          preview: {
            ...permission,
            version: entry.decisionVersion,
          },
        }
      : undefined;
  const versionMatches = Boolean(detail && live.version === entry.decisionVersion);
  const canDecide =
    current &&
    versionMatches &&
    live.status === 'pending' &&
    !expired &&
    !busy &&
    !submitted &&
    !query.isFetching &&
    !decisionError &&
    (live.kind !== 'browser' ||
      Boolean(
        command && (command.format === 'reference' ? command.utf16Length : command.text.length),
      ));

  return {
    close:
      !current ||
      isTranscriptTargetUnavailable(query.error) ||
      isTranscriptTargetUnavailable(decisionError),
    review,
    evidence,
    permission,
    loading: query.isPending,
    loadError: query.error ?? undefined,
    decisionError,
    busy,
    expired,
    versionMatches,
    canDecide,
    reload() {
      clearError();
      void query.refetch();
    },
    decide: (decision: 'allow' | 'deny') => decide(decision, canDecide, checkExpired),
  };
}

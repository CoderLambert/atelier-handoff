/**
 * @file 管理时间线选中的审批、工具输出与链接。
 * @implementation 按当前会话查找选中的记录，只读分屏没有可用的弹窗状态。
 * @updated 2027-01-01T16:49:39+08:00
 */
import { useCallback, useState, type MouseEvent } from 'react';
import type { Permission, ToolCall } from '@shared/types';
import type { Snapshot } from '@/api/types';

export function useConversationDialogs(snapshot: Snapshot, preview?: boolean) {
  const [permissionId, setPermissionId] = useState<string>();
  const [outputToolId, setOutputToolId] = useState<string>();
  const [webLink, setWebLink] = useState<{ url: string; trigger?: HTMLAnchorElement }>();
  const { session, tools, permissions } = snapshot;
  const sessionId = session.id;
  const onPermission = useCallback(
    (permission: Permission) => {
      if (!preview && permission.sessionId === sessionId) setPermissionId(permission.id);
    },
    [preview, sessionId],
  );
  const onOutput = useCallback(
    (tool: ToolCall) => {
      if (!preview && tool.sessionId === sessionId) setOutputToolId(tool.id);
    },
    [preview, sessionId],
  );
  const chooseWebLink = useCallback((url: string, event: MouseEvent<HTMLAnchorElement>) => {
    setWebLink({ url, trigger: event.currentTarget });
  }, []);
  const openUiUrl = useCallback((url: string) => {
    setWebLink({ url });
  }, []);
  const outputTool =
    !preview && outputToolId
      ? tools.find((tool) => tool.sessionId === sessionId && tool.id === outputToolId)
      : undefined;
  const permission =
    !preview && permissionId
      ? permissions.find((item) => item.sessionId === sessionId && item.id === permissionId)
      : undefined;

  return {
    permission,
    outputTool,
    webLink: preview ? undefined : webLink,
    onPermission,
    onOutput,
    chooseWebLink,
    openUiUrl,
    closePermission: () => setPermissionId(undefined),
    closeOutput: () => setOutputToolId(undefined),
    closeLink: () => setWebLink(undefined),
  };
}

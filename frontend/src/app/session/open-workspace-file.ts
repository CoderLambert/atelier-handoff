/**
 * @file 通过工作台文件预览桥打开对话中点击的项目文件链接。
 * @implementation 复用 workbenchPluginBridge.openFilePreview 跳转至右侧文件阅读器与指定行号，按失败原因输出双语提示。
 * @updated 2027-01-01T18:28:00+08:00
 */
import { useCallback } from 'react';
import type { ChatFileLinkLocation } from '@features/chat';
import { workbenchPluginBridge } from '../plugins/host-sdk/workbench-bridge';

type ChatFileErrorKey = 'link.fileUnavailable' | 'link.fileInvalid' | 'link.fileOpenFailed';

export async function openChatWorkspaceFile(options: {
  readonly path: string;
  readonly location?: ChatFileLinkLocation;
  readonly hasProject: boolean;
  readonly onError: (message: string) => void;
  readonly translate: (key: ChatFileErrorKey) => string;
}): Promise<boolean> {
  if (!options.hasProject) {
    options.onError(options.translate('link.fileUnavailable'));
    return false;
  }
  const result = await workbenchPluginBridge.openFilePreview({
    path: options.path,
    ...(options.location?.line !== undefined ? { line: options.location.line } : {}),
    ...(options.location?.column !== undefined ? { column: options.location.column } : {}),
  });
  if (result.ok) return true;
  if (result.reason === 'invalid-target') {
    options.onError(options.translate('link.fileInvalid'));
  } else if (
    result.reason === 'no-active-project' ||
    result.reason === 'module-disabled' ||
    result.reason === 'module-unavailable'
  ) {
    options.onError(options.translate('link.fileUnavailable'));
  } else {
    options.onError(options.translate('link.fileOpenFailed'));
  }
  return false;
}

export function useChatOpenWorkspaceFile(
  hasProject: boolean,
  onError: (message: string) => void,
  translate: (key: ChatFileErrorKey) => string,
) {
  return useCallback(
    (path: string, location?: ChatFileLinkLocation) => {
      void openChatWorkspaceFile({ path, location, hasProject, onError, translate });
      return true;
    },
    [hasProject, onError, translate],
  );
}

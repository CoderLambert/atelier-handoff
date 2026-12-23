/**
 * @file 发起桌面内置浏览器云端会话一键启动请求。
 * @implementation 调用 POST /api/cloud-sessions/launch 并使用共享 Zod schema 校验返回结果。
 * @updated 2026-12-22T20:52:00-08:00
 */
import { useMutation } from '@tanstack/react-query';
import {
  cloudSessionLaunchRequestSchema,
  cloudSessionLaunchResponseSchema,
  type CloudSessionLaunchRequestPayload,
} from '@shared/desktop/cloud-sessions';
import { api } from '@/api/client';
import { browserKeys } from './keys';

export function launchCloudSessions(payload: CloudSessionLaunchRequestPayload) {
  return api('/api/cloud-sessions/launch', {
    method: 'POST',
    body: cloudSessionLaunchRequestSchema.parse(payload),
    schema: cloudSessionLaunchResponseSchema,
  });
}

export function useLaunchCloudSessions() {
  return useMutation({
    mutationKey: browserKeys.launchCloudSessions,
    retry: false,
    mutationFn: launchCloudSessions,
  });
}

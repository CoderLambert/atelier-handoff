/**
 * @file 提供实时 run.finished 事件的类型安全订阅通道，供自动语音播报守卫消费。
 * @implementation 使用模块内观察者集合替代全局事件，仅由实时 SSE 处理器在收到当前会话新完成事件时触发。
 * @updated 2026-12-15T13:00:00+08:00
 */
import type { RunStatus } from '@shared/types';

export interface LiveRunFinishedEvent {
  sessionId: string;
  runId?: string;
  status?: RunStatus;
}

type LiveRunFinishedListener = (event: LiveRunFinishedEvent) => void;

const listeners = new Set<LiveRunFinishedListener>();

export function notifyLiveRunFinished(event: LiveRunFinishedEvent): void {
  for (const listener of listeners) {
    listener(event);
  }
}

export function subscribeLiveRunFinished(listener: LiveRunFinishedListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * @file 绑定会话正文的读取能力与投影的消息及思考片段。
 * @implementation 由工作区提供当前作用域的读取器，旧快照没有正文引用绑定。
 * @updated 2027-01-01T14:20:00+08:00
 */
import { createContext } from 'react';
import type { useWindowText } from './transcript-bodies';

export const TranscriptBodyContext = createContext<ReturnType<typeof useWindowText> | undefined>(
  undefined,
);

const messageBodies = new WeakMap<object, readonly string[]>();

export function bindMessageBodies(message: object, refs: string[]) {
  if (refs.length > 0) messageBodies.set(message, refs);
}

export function boundMessageBodies(message?: object) {
  return message && messageBodies.get(message);
}

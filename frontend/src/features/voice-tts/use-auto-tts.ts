/**
 * @file 提供活跃主会话实时完成后的自动语音播报守卫 Hook 与纯函数判定逻辑。
 * @implementation 仅响应当前查看主会话的实时 completed run.finished 事件，排除后台会话、定时任务、历史回放与超长文本，并防重播。
 * @updated 2026-12-15T13:50:00+08:00
 */
import { useEffect, useRef, useState } from 'react';
import {
  VOICE_TTS_DEFAULT_AUTO_PLAY_MAX_CHARS,
  type Message,
  type Session,
  type VoiceTtsConfig,
} from '@shared/types';
import { cleanMarkdownForTts } from '@shared/voice';
import { useUiTranslation } from '@/i18n';
import { useAppConfig } from '@/use-query/settings/use-app-config';
import { subscribeLiveRunFinished } from './live-events';
import { voiceTtsPlayer } from './tts-player';

export interface AutoTtsGuardInput {
  config?: VoiceTtsConfig;
  muted: boolean;
  isSideChat: boolean;
  sessionOrigin?: Session['origin'];
  message?: Pick<Message, 'id' | 'role' | 'text'>;
  playedMessageIds: ReadonlySet<string>;
  codeBlockAnnouncement?: string;
}

export function shouldTriggerAutoTts(input: AutoTtsGuardInput): {
  allow: boolean;
  reason?: string;
} {
  if (!input.config?.autoPlay) return { allow: false, reason: 'disabled' };
  if (input.muted) return { allow: false, reason: 'muted' };
  if (input.isSideChat) return { allow: false, reason: 'side-chat' };
  if (input.sessionOrigin === 'schedule') return { allow: false, reason: 'schedule' };
  if (!input.message || input.message.role !== 'assistant') {
    return { allow: false, reason: 'no-assistant-message' };
  }
  if (input.playedMessageIds.has(input.message.id)) {
    return { allow: false, reason: 'already-played' };
  }
  const cleaned = cleanMarkdownForTts(input.message.text, {
    codeBlockMode: input.config.codeBlockMode ?? 'skip',
    codeBlockAnnouncement: input.codeBlockAnnouncement,
    stripLinks: input.config.stripLinks ?? true,
  });
  if (!cleaned) return { allow: false, reason: 'empty-text' };
  const maxChars = input.config.autoPlayMaxChars ?? VOICE_TTS_DEFAULT_AUTO_PLAY_MAX_CHARS;
  if (cleaned.length > maxChars) return { allow: false, reason: 'exceeds-max-chars' };
  return { allow: true };
}

export function findCompletedAssistantMessage(
  messages: readonly Message[],
  runId?: string,
): Message | undefined {
  if (runId) {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const msg = messages[i];
      if (msg && msg.role === 'assistant' && msg.runId === runId && msg.text.trim()) {
        return msg;
      }
    }
    return undefined;
  }
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg && msg.role === 'assistant' && msg.text.trim()) {
      return msg;
    }
  }
  return undefined;
}

export function useAutoTts({
  sessionId,
  sessionOrigin,
  messages,
  isSideChat,
}: {
  sessionId: string;
  sessionOrigin?: Session['origin'];
  messages: readonly Message[];
  isSideChat: boolean;
}) {
  const { t } = useUiTranslation('chat');
  const { data: appConfig } = useAppConfig();
  const voiceTts = appConfig?.config.voiceTts;
  const playedIdsRef = useRef<Set<string>>(new Set());
  const [pendingRun, setPendingRun] = useState<{ sessionId: string; runId?: string } | null>(null);

  useEffect(() => {
    setPendingRun(null);
  }, [sessionId]);

  useEffect(() => {
    if (!pendingRun) return;
    const timer = window.setTimeout(() => setPendingRun(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [pendingRun]);

  useEffect(() => {
    return subscribeLiveRunFinished((event) => {
      if (event.sessionId !== sessionId) return;
      if (event.status !== 'completed') return;
      setPendingRun({ sessionId: event.sessionId, runId: event.runId });
    });
  }, [sessionId]);

  useEffect(() => {
    if (!pendingRun || pendingRun.sessionId !== sessionId) return;
    const message = findCompletedAssistantMessage(messages, pendingRun.runId);
    if (!message) return;

    const codeBlockAnnouncement = t('voiceTts.codeBlockAnnouncement');
    const decision = shouldTriggerAutoTts({
      config: voiceTts,
      muted: voiceTtsPlayer.getSnapshot().muted,
      isSideChat,
      sessionOrigin,
      message,
      playedMessageIds: playedIdsRef.current,
      codeBlockAnnouncement,
    });

    playedIdsRef.current.add(message.id);
    setPendingRun(null);

    if (!decision.allow) return;
    void voiceTtsPlayer.play({
      messageId: message.id,
      sessionId,
      rawText: message.text,
      config: voiceTts,
      codeBlockAnnouncement,
      isAutoPlay: true,
    });
  }, [isSideChat, messages, pendingRun, sessionId, sessionOrigin, t, voiceTts]);
}

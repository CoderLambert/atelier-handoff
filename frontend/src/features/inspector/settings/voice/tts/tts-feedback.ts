/**
 * @file 将播报设置的试听、连接测试、目录发现与校验状态解析为界面反馈。
 * @implementation 以配置签名判断结果是否过期，并通过动态词条翻译稳定错误与成功文案，供控制器与视图复用。
 * @updated 2026-12-16T12:00:00+08:00
 */
import type { VoiceTtsDiscoveryResult, VoiceTtsEngine, VoiceTtsTestResult } from '@shared/types';
import { translateDynamic } from '@/i18n';
import { errorMessage } from '@features/inspector/shared';
import type { InlineFeedback } from '../types';
import type { VoiceTtsDraftField, VoiceTtsValidationIssue } from './tts-draft';
import { ttsEngineLabelKey } from './tts-labels';

export interface TestOutcome {
  signature: string;
  result?: VoiceTtsTestResult;
  error?: unknown;
}

export interface DiscoveryOutcome {
  signature: string;
  result?: VoiceTtsDiscoveryResult;
  error?: unknown;
}

function tr(key: string, params?: Record<string, string | number>): string {
  return translateDynamic('inspector', key, params);
}

function targetLabel(result: VoiceTtsTestResult, engine: VoiceTtsEngine): string {
  const composed = [result.engine, result.voice].filter(Boolean).join(' / ');
  return composed || tr(ttsEngineLabelKey(engine));
}

export function resolveTtsTestFeedback(
  outcome: TestOutcome | null,
  signature: string,
  engine: VoiceTtsEngine,
  kind: 'preview' | 'connect',
): InlineFeedback | null {
  if (!outcome) return null;
  if (outcome.signature !== signature) return { tone: 'warning', stale: true, text: '' };
  if (!outcome.result) {
    return { tone: 'error', stale: false, text: errorMessage(outcome.error) };
  }
  const result = outcome.result;
  const target = targetLabel(result, engine);
  const unknown = tr('settings.voiceSttTestUnknownError');
  const okKey = kind === 'preview' ? 'settings.voiceTtsTestOk' : 'settings.voiceTtsConnectOk';
  const failKey =
    kind === 'preview' ? 'settings.voiceTtsTestFailed' : 'settings.voiceTtsConnectFailed';
  return result.ok
    ? {
        tone: 'success',
        stale: false,
        text: tr(okKey, { target, ms: result.latencyMs }),
      }
    : {
        tone: 'error',
        stale: false,
        text: tr(failKey, { target, message: result.message || unknown }),
      };
}

export function resolveTtsPreviewFeedback(
  outcome: TestOutcome | null,
  playbackError: { signature: string; message: string } | null,
  signature: string,
  engine: VoiceTtsEngine,
): InlineFeedback | null {
  if (playbackError && playbackError.signature === signature) {
    return {
      tone: 'error',
      stale: false,
      text: tr('settings.voicePlaybackFailed', { message: playbackError.message }),
    };
  }
  return resolveTtsTestFeedback(outcome, signature, engine, 'preview');
}

export function resolveTtsCatalogFeedback(
  outcome: DiscoveryOutcome | null,
  signature: string,
): InlineFeedback | null {
  if (!outcome) return null;
  if (outcome.signature !== signature) return { tone: 'warning', stale: true, text: '' };
  if (!outcome.result) {
    return { tone: 'error', stale: false, text: errorMessage(outcome.error) };
  }
  const result = outcome.result;
  if (result.ok) {
    return {
      tone: 'success',
      stale: false,
      text: tr('settings.voiceTtsDiscoverOk', {
        voices: result.voices.length,
        models: result.models.length,
      }),
    };
  }
  return {
    tone: 'error',
    stale: false,
    text: tr('settings.voiceTtsDiscoverFailed', {
      message: result.message || tr('settings.voiceSttTestUnknownError'),
    }),
  };
}

export function resolveTtsFieldErrors(
  validationError: VoiceTtsValidationIssue | null,
): Partial<Record<VoiceTtsDraftField, string>> {
  const errors: Partial<Record<VoiceTtsDraftField, string>> = {};
  if (validationError && validationError.field !== 'general') {
    errors[validationError.field] = tr(validationError.messageKey);
  }
  return errors;
}

export function resolveTtsValidationMessage(validationError: VoiceTtsValidationIssue): string {
  return tr(validationError.messageKey);
}

export function resolveTtsSaveError(
  validationError: VoiceTtsValidationIssue | null,
  updateError: unknown,
  hasUpdateError: boolean,
): string | null {
  if (validationError) return resolveTtsValidationMessage(validationError);
  return hasUpdateError ? errorMessage(updateError) : null;
}

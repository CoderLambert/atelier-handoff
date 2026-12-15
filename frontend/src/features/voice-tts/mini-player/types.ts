/**
 * @file 定义语音播报迷你控制条的展示模式与状态归一化函数。
 * @implementation 将播放器快照归一为 loading/playing/paused/blocked/error/idle 六种视图模式，供各展示子组件共享。
 * @updated 2026-12-16T01:15:00+08:00
 */
import type { TtsPlaybackState } from '../types';

export type TtsMiniBarMode = 'loading' | 'playing' | 'paused' | 'blocked' | 'error';

export function resolveMiniBarMode(state: TtsPlaybackState): TtsMiniBarMode | 'idle' {
  if (state.status === 'idle') return 'idle';
  if (state.status === 'paused' && state.autoPlayBlocked) return 'blocked';
  return state.status;
}

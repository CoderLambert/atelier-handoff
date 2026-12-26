/**
 * @file voice 领域模块根出口。
 * @implementation 统一向其他服务端领域模块暴露 STT 转写与 TTS 语音合成公共契约与用例入口。
 * @updated 2026-12-15T12:15:00+08:00
 */
export * from './stt/transcribe.js';
export * from './tts/synthesize.js';
export * from './wav.js';

/**
 * @file terminal 领域模块根出口。
 * @implementation 统一向其他服务端领域模块暴露公共契约、SSH 配置读取、本地终端 profile 探测、Agent 终端观测原语与用例入口。
 * @updated 2026-12-24T22:00:00+08:00
 */
export * from './agent/input-driver.js';
export * from './agent/observer.js';
export * from './agent/osc-tracker.js';
export * from './agent/prompt-detector.js';
export * from './manager.js';
export * from './profiles.js';
export * from './screen.js';
export * from './ssh-config.js';

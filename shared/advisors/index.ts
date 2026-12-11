/**
 * @file 共享专家顾问契约、解析器与覆盖块编译器的唯一出口。
 * @implementation 聚合 schema、parse 与 compile，供 server 与 frontend 统一引用。
 * @updated 2026-12-11T04:42:00-08:00
 */
export * from './schema.js';
export * from './parse.js';
export * from './compile.js';

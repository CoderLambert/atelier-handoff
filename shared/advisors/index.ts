/**
 * @file 共享专家顾问契约、解析器、覆盖块编译器、外部转换器与 GitHub 仓库目录的唯一出口。
 * @implementation 聚合 schema、parse、compile、convert 与 repos，供 server、frontend 与 CLI 脚本统一引用。
 * @updated 2026-12-11T05:58:00-08:00
 */
export * from './schema.js';
export * from './parse.js';
export * from './compile.js';
export * from './convert.js';
export * from './repos.js';

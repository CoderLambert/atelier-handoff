/**
 * @file 定义主进程 Git CLI 执行结果类型与对象标识正则常量。
 * @implementation 剥离 Git 服务层的底层结果接口与校验常量，供各 Git 业务子模块复用。
 * @updated 2026-12-03T23:39:00-06:00
 */
export interface GitExecResult {
  success: boolean;
  code: number;
  stdout: string;
  stderr: string;
}

export const GIT_OID_RE = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u;

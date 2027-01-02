/**
 * @file API Studio 安全测试域共享辅助模块。
 * @implementation 集中提供 store 动态加载与非空断言替代辅助函数，避免子测试文件重复维护深层相对路径或使用非空断言。
 * @updated 2027-01-02T06:53:00+00:00
 */
import assert from 'node:assert/strict';

const STORE_MODULE_PATH = '../../../examples/plugins/api-studio/src/client/store.js';

export async function loadCreateApiStudioStore() {
  const mod = await import(STORE_MODULE_PATH);
  return mod.createApiStudioStore;
}

export function requireDefined<T>(value: T | null | undefined, label = 'value'): T {
  if (value === null || value === undefined) {
    assert.fail(`Expected ${label} to be defined`);
  }
  return value;
}

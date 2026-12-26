/**
 * @file 记录工作台最近主动选择的 Git 项目。
 * @implementation 只保存项目 ID；读取时由调用方核对它是否仍在已绑定项目列表中。
 * @updated 2026-12-26T02:18:00-06:00
 */
import { STORAGE_KEYS } from '@/app/storage-keys';
const key = STORAGE_KEYS.gitRepository;

export function readGitRepositoryPreference() {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function rememberGitRepository(projectId: string) {
  try {
    localStorage.setItem(key, projectId);
  } catch {
    // The in-memory selection still works if storage is unavailable.
  }
}

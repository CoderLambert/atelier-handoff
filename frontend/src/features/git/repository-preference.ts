/**
 * @file 记录工作台最近主动选择的 Git 项目。
 * @implementation 只保存项目 ID；读取时由调用方核对它是否仍在已绑定项目列表中。
 * @updated 2026-11-29T00:00:00+08:00
 */
const key = 'atelier.git.repository';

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

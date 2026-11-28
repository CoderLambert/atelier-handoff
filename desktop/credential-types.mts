/**
 * @file 定义桌面功能读取、写入和删除系统凭证的接口。
 * @implementation 提供异步的键值操作，将凭证后端留在桌面宿主。
 * @updated 2026-11-29T01:52:00+08:00
 */
export interface CredentialStore {
  read(key: string): Promise<string | null>;
  write(key: string, secret: string): Promise<void>;
  delete(key: string): Promise<void>;
}

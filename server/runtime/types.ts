/**
 * @file 定义运行时组合入口的启动参数。
 * @implementation 可选回调报告启动迁移进度。保留生产、桌面宿主与隔离集成测试使用的输入及替换依赖，并承载本机自动化窄口的单动作令牌。
 * @updated 2027-01-01T13:14:00+08:00
 */
import type { Runner } from '../modules/runs/index.js';
import type { FileRecords } from '../infra/attachments/artifacts.js';
import type { PermissionService } from '../infra/agent/permissions.js';
import type { pickProjectDirectory } from '../infra/attachments/project-picker.js';
import type { Store } from '../store.js';

export interface CreateAppOptions {
  root: string;
  data: string;
  onMigration?: (records: number) => void;
  runnerFactory?: (store: Store, permissions: PermissionService, files: FileRecords) => Runner;
  permissionTtlMs?: number;
  desktopPairing?: string;
  automationToken?: string;
  nativeExecution?: boolean;
  magpie?: string;
  pickDirectory?: typeof pickProjectDirectory;
  publicSourceFetch?: typeof fetch;
}

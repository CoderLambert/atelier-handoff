/**
 * @file 定义工作台项目实体类型。
 * @implementation 描述已注册本地项目的标识、路径、分支、可用状态及桌面浏览器配置。
 * @updated 2027-01-02T02:12:00+08:00
 */

import type { SubagentBindings } from '../subagents/schema.js';
export interface Project {
  autoSubagents?: SubagentBindings;
  desktopBrowser?: { enabled: boolean; revision: string };
  id: string;
  name: string;
  path: string;
  branch: string;
  available: boolean;
  createdAt: string;
}

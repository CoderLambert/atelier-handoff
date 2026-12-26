/**
 * @file 定义工作台项目实体类型。
 * @implementation 描述已注册本地项目的标识、路径、分支、可用状态及桌面浏览器配置。
 * @updated 2026-12-26T02:15:00-06:00
 */

export interface Project {
  desktopBrowser?: { enabled: boolean; revision: string };
  id: string;
  name: string;
  path: string;
  branch: string;
  available: boolean;
  createdAt: string;
}

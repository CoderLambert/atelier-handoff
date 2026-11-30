/**
 * @file 生成定时任务的单调更新版本。
 * @implementation 用现有时间戳兼容乐观锁；同一毫秒内的修改也生成不同版本。
 * @updated 2026-11-30T00:00:00+08:00
 */
export function nextScheduleRevision(previous: string, at: Date): string {
  return new Date(Math.max(at.getTime(), Date.parse(previous) + 1)).toISOString();
}

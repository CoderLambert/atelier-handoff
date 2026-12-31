/**
 * @file 将已核验的工程经验匹配到相关任务。
 * @implementation 只按失败症状和验证阶段检索固定建议，不附原始日志、命令或执行授权。
 * @updated 2027-01-01T01:56:00+08:00
 */
import type { RecoveryEvidence } from '#shared/memory/experience.js';
const checks = {
  build: /构建|编译|打包|\bbuild\b/iu,
  test: /测试|单测|\btests?\b/iu,
  check: /门禁|检查|\bcheck\b/iu,
  typecheck: /类型检查|\btypecheck\b|\btsc\b/iu,
  lint: /静态检查|\blint\b|\boxlint\b|\beslint\b/iu,
};
const symptoms = {
  dependencies:
    /缺包|依赖|找不到模块|无法解析模块|工作树|\bworktree\b|cannot find module|module not found|dependenc(?:y|ies)/iu,
  types: /类型错误|\bTS\d{4}\b|type error/iu,
  assertion: /断言|期望值|\bassert(?:ion)?\b/iu,
  lint: /代码规范|\b(?:ox|es)?lint\b/iu,
};
const advice = {
  dependencies: [
    '优先核对当前工作树的依赖安装和锁文件是否一致。',
    'Check installed dependencies against the lockfile in this worktree first.',
  ],
  types: [
    '先定位类型诊断与接口差异，再复验相同检查。',
    'Inspect the reported type and interface mismatch, then repeat the same check.',
  ],
  assertion: [
    '先对照断言与实际行为，修正原因后复验同一测试。',
    'Compare the failing assertion with actual behavior and repeat the same test after addressing the cause.',
  ],
  lint: [
    '先检查报告的规则和代码位置，修正后复验相同命令。',
    'Check the reported rule and code location, then repeat the same check after correcting the issue.',
  ],
};
export function recallAdvice(item: RecoveryEvidence, input: string) {
  const task = input.normalize('NFKC');
  if (
    !checks[item.check].test(task) ||
    !symptoms[item.cause].test(task) ||
    /不要参考|忽略经验|不使用经验|do not use .*experience|ignore .*history/iu.test(task)
  )
    return;
  const zh = /\p{Script=Han}/u.test(task);
  const text = advice[item.cause][zh ? 0 : 1];
  return (
    '[Verified project experience] ' +
    item.manager +
    ' · ' +
    item.check +
    '\n' +
    text +
    (zh
      ? ' 该项目有用户核实的同类修复和复验记录，仅供参考，不授权执行。'
      : ' Based on a user-confirmed repair and successful recheck. Advisory only, no authorization to execute.')
  );
}

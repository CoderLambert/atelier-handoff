/**
 * @file 挂载由宿主负责授权和取证的规则复核界面。
 * @implementation 只给项目记忆工作台提供按需加载的组件，插件只能收到用户主动采用的内容。
 * @updated 2027-01-01T01:34:00+08:00
 */
import { lazy, Suspense } from 'react';
import type { RuleReviewProps } from '@shared/memory/rule-review';

const Panel = lazy(() => import('../rule-review/panel'));

export function HostRuleReview(props: RuleReviewProps) {
  return (
    <Suspense fallback={null}>
      <Panel {...props} />
    </Suspense>
  );
}

/**
 * @file 自定义 LSP 弹窗的握手测试结果展示块。
 * @implementation 从 CustomLspModal.tsx 拆分测试状态、能力徽章与 stderr 渲染。
 * @updated 2026-12-29T23:44:00-08:00
 */
import type { CustomLspTestResult } from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';

export interface TestResultPanelProps {
  readonly testResult: CustomLspTestResult;
  readonly t: (key: PluginMessageKey) => string;
}

export function TestResultPanel({ testResult, t }: TestResultPanelProps) {
  return (
    <div className="ce-modal-test-result" data-ok={testResult.ok} role="status">
      <div className="ce-modal-test-head">
        <strong>{testResult.ok ? t('customLsp.testSuccess') : t('customLsp.testFailed')}</strong>
        <span className="ce-tabular-nums">{testResult.durationMs} ms</span>
      </div>
      {testResult.ok && testResult.capabilities && (
        <div className="ce-modal-test-caps">
          {testResult.serverInfo?.name ? (
            <span className="ce-ext-badge">{testResult.serverInfo.name}</span>
          ) : null}
          {testResult.capabilities.hover && <span className="ce-ext-badge">Hover</span>}
          {testResult.capabilities.completion && <span className="ce-ext-badge">Completion</span>}
          {testResult.capabilities.definition && <span className="ce-ext-badge">Definition</span>}
          {testResult.capabilities.formatting && <span className="ce-ext-badge">Formatting</span>}
        </div>
      )}
      {!testResult.ok && (testResult.error || testResult.stderr) && (
        <pre className="ce-modal-test-stderr">
          {testResult.error ?? ''}
          {testResult.stderr ? `\n${testResult.stderr}` : ''}
        </pre>
      )}
    </div>
  );
}

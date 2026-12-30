/**
 * @file 提供安装验收所需的离线测试夹具薄门面。
 * @implementation 显式具名重导出 fixtures/ 下的常量、协议辅助与回环服务器入口，保持既有调用契约稳定。
 * @updated 2026-12-29T21:13:00-06:00
 */
export {
  alternateModel,
  answer,
  automaticAnswer,
  automaticFollowupAnswer,
  automaticFollowupPrompt,
  automaticMcpName,
  automaticMcpTool,
  automaticPrompt,
  automaticReceipt,
  automaticReceiptName,
  automaticToolCount,
  browserClickLabel,
  browserDownloadBody,
  browserDownloadLabel,
  browserDownloadName,
  browserEditAnswer,
  browserEditPrompt,
  browserManualValue,
  browserReadAnswer,
  browserReadPrompt,
  browserTitle,
  chatLinkLabel,
  chatLinkPath,
  documentAnswer,
  documentPrompt,
  liveAnswer,
  liveInitial,
  liveInserted,
  model,
  prompt,
  queueAnswers,
  queuePrompts,
  queueWithdrawn,
  receipt,
  receiptName,
  type FixtureEvidence,
  type Fixtures,
} from './fixtures/constants.mjs';
export { bluePixels, listen, samplePdf, streamFixtureApproval } from './fixtures/protocol.mjs';
export { fixtures } from './fixtures/server.mjs';

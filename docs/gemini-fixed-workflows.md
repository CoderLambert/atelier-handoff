# Gemini 固定工作流

在 Linux 开发工作树用 Node 24 或更高版本运行。小批量固定问题可以直接走项目内置浏览器，或者通过明确选择的本机 MCP 启动器访问独立 Chrome。客户端不调用 Atelier 主模型，网页本身仍使用 Gemini 登录与额度。

## 从命令行运行

准备一个 UTF-8 JSON 文件 `tasks.json`。每个内层数组代表一个独立的 Gemini 任务会话，字符串按顺序逐轮发送。只有取得完整答复才发送下一条。请只放允许发送给 Gemini 的文本。

```json
[
  ["为只读导出功能列出三个边界场景。", "针对上面的第三个场景，给出验收步骤。"],
  ["设计一个 CSV 导入失败时的用户提示。"]
]
```

在仓库根目录执行。内置路径需要正在运行的支持任务轮次的 Atelier 桌面运行时、对应的本机 HTTP 端口和已登录项目 ID。使用实际值替换环境变量。外置路径要先启动并登录专用 Chrome，传入自己信任的 MCP 可执行文件绝对路径。启动器由命令行直接执行，独立于项目内的模型工具授权。

```bash
npx tsx scripts/gemini/run.mts --file tasks.json --port "$ATELIER_PORT" --project "$PROJECT_ID"
npx tsx scripts/gemini/run.mts --file tasks.json --launcher "$GEMINI_MCP_LAUNCHER"
```

每条命令都会实际提交整份文件。选择一条即可。默认串行，可传 `--parallel 2` 让独立会话错峰 12 秒运行。限制为每批 1–100 组，每组 1–32 步，共不超过 256 轮。运行时已占用的轮次会降低可用容量。标准输出按输入顺序返回 JSON 数组。成功项有 `ok` 和 `replies`，失败项返回错误代码，任一项失败时进程退出码为 1。不要整批重试。回复可能含敏感内容，请自行选择保存位置。

## 在 TypeScript 中使用

从 `#server/modules/cloud-sessions/index.js` 引入。构造器接受已绑定项目和权限的传输。内置 post 接收完整的 `/api/cloud-sessions/turns/…` 路径、请求体和可选中止信号，返回解码的 JSON。外置可使用 `mcpGeminiTransport(call)`，call 接收工具名、参数与可选中止信号，返回指定作业的 MCP 回执。两个适配器和本机连接的完整用法见[命令行入口](../scripts/gemini/run.mts)。

```ts
import { z } from 'zod';
import {
  GeminiClient,
  GeminiWorkflowScheduler,
  builtinGeminiTransport,
} from '#server/modules/cloud-sessions/index.js';

const client = new GeminiClient(builtinGeminiTransport(projectId, post));
const session = client.createSession('review');
try {
  await session.send('给出三个可测试的故障场景。');
  const scenarios = await session.waitForReply();
  const result = await session.askJSON(
    '选取上面最重要的一项，仅返回 JSON 对象，字段为 title 和 steps。',
    z.object({ title: z.string(), steps: z.array(z.string()) }),
  );
  console.log(scenarios, result);
} finally {
  await session.close();
}

const scheduler = new GeminiWorkflowScheduler(client);
const replies = await scheduler.runWorkflow([
  {
    id: 'review',
    prompt: '判断空字符串是否为合法 JSON，只回复 YES 或 NO。',
    next: (reply) => (reply.trim() === 'NO' ? 'explain' : undefined),
  },
  { id: 'explain', prompt: '解释原因，给出一个合法替代示例。' },
]);
```

- `session.ask` 合并发送和等待，`askJSON` 校验普通 JSON 或整个 Markdown 代码块。单次文本最多 32,000 字符，截断结果会报错。用 `getHistory()` 读取本会话轮次快照。
- `client.continueSession(session.id)` 仅续接同一客户端仍持有的会话。发送超时后可继续 `waitForReply()`，未确认时可以 `recheck()` 只读核对。不要自动重发。取消与关闭仅保证停止本地跟踪，不能推断远端停止。关闭客户端会话不会删除网页历史。
- `runSequence(prompts, signal)` 顺序追问。`runBatch(sequences, {concurrency, staggerMs, signal})` 分组执行，逐组返回 PromiseSettledResult。`runWorkflow` 只访问事先定义的步骤，每步最多一次。网页内容不作为代码执行。
- `runUntil(prompt, matches, maxIterations, signal)` 在同一线程重复提交固定问题直到命中条件或达到上限，每次迭代都会发消息。查询已有回复应使用 waitForReply。
- `scheduler.schedule('0 9 * * *', signal => scheduler.runSequence(prompts, signal), {timezone:'Asia/Shanghai', onError: console.error})` 在宿主进程内按时运行，跳过重叠触发。保存返回句柄并在退出时调用 `stop()`。定时规则与会话编号不跨进程恢复。长期运行需考虑服务端轮次容量和网页限额。

## 内置浏览器的首轮启动与批次限速

普通新会话在第一次 `ask` 时打开首页，确认账号路径、空白输入框和任务模式后才输入。预热按需进行，不预先常驻一批标签。首页只能识别到对话模式时，会尝试切换并再次观察。优先读取明确的 ARIA 状态，缺失时才采用已知选中样式。标签语义冲突或选中状态不唯一时，保持模式未知。

读取 `session.getHistory()[0]?.startup` 查看首轮就绪耗时 `readyMs`、首次失败原因 `firstFailure`、是否换页恢复成功 `recovered` 和最多 100 帧 `samples`。采样包含相对时间、尝试序号、模式、控件是否可用、生成和阻塞状态。正文、地址和控件引用不进入采样。模式未知、输入区未就绪、任务开关不可用、输入控件不可用和页面忙分别显示。

首次预热最多观察 45 次，约 22 秒时结束首轮等待并复核原页。只有输入前且原页安全时，才允许在同一账号路径另开一次首页，保留旧页。沿用原有时限与取消信号。遇到草稿、历史、登录阻塞、生成中、接管、撤权或跳转会停止恢复。追问、已输入及提交结果不明时均不自动重发。

```ts
const results = await scheduler.runBatch(sequences, {
  concurrency: 2,
  staggerMs: 12_000,
  adaptive: true,
  onDispatch: ({ index, active, concurrency, staggerMs }) =>
    console.log(index, active, concurrency, staggerMs),
});
```

`concurrency` 是并发上限，默认 1。`staggerMs` 是两次启动之间的最小间隔，默认 0。自适应默认开启，初始并发最多 2。首轮就绪耗时达到 8 秒、发生恢复或检测到启动压力时，新任务并发减半取整，最低 1。间隔在基础值上依次增加 1、2、4 秒，已有任务继续。每连续两次健康启动回退一级，恢复基础间隔后逐级增加并发。可设 `adaptive: false` 固定并发和间隔。外置 MCP 没有内置页面采样，无法提供相同的预热诊断。

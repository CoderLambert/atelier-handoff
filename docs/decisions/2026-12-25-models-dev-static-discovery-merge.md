# 静态模型发现合并 models.dev 目录（让 Agent Plan 等自动跟上新模型）

## 问题与范围

- **可观察证据**：Agent Plan 预设（`shared/providers/catalog/volcengine.ts` 的 `ARK_PLAN_MODELS`，2026-12-05 手写 15 项）缺少官方已上线的 `deepseek-v4.1-flash-1214`、`doubao-seed-2.2-turbo`、`coze-2.2-turbo`、`kimi-k3.2-flash`，模型选择器只显示旧清单；而 app 已缓存的 models.dev `volcengine-coding-plan` 目录（`.data/cache/models-dev-index.json`，`fetchedAt` 2026-12-25）已包含这 4 个模型。
- **根因**：`server/modules/providers/discovery.ts` 的 `static` 分支只读取 `endpoint.models`，models.dev 索引仅用于能力字段水合，不参与模型枚举；Agent Plan 端点没有可用的模型列表 API（实测 `/api/plan/v1/models` 401、`/api/plan/models` 404），无法改为动态发现。
- **范围**：`static` 发现模式的 Provider（`ark-plan`、`zhipu`、`deepseek`）。不改 `openai-models` / `google-models` / `shunt-routes` 路径，不改前端预设草稿。

## 查阅来源

- 实时 `https://models.dev/api.json`（2026-12-25 拉取）：`volcengine-coding-plan` 17 个模型，含上述 4 个新模型及上下文窗口。
- 火山方舟 Agent Plan 文档《套餐概览》《个人版 Claude Code 接入》：官方文本模型清单含 `minimax-m4`（models.dev 未收录）与动态别名 `ark-code-latest`。
- 既有决策：`2026-12-05-declarative-provider-catalog.md`、`2026-12-05-context-compaction-and-tool-budget.md`（已指出静态手写表易过时）。

## 候选对比

| 方案 | 说明 | 结论 |
|---|---|---|
| A. 手工补 `ARK_PLAN_MODELS` | 改一次静态数组 | 否：下次官方上新仍会漂移 |
| B. 静态清单 ∪ models.dev 主 Provider 模型 | `static` 分支在 `endpoint.models` 基础上并入 models.dev 目录中主匹配 Provider 的模型键；静态清单保留别名与 models.dev 未收录项兜底 | **采用** |
| C. 合并 models.dev 所有候选 Provider | 会把 `volcengine` 标准按量端点的带日期模型 ID 混入 Plan 清单 | 否：可能产生 Plan 端点不认的模型名 |

## 结论与理由

- 在 `models-dev-index.ts` 新增 `listModelsDevModelIds(index, query)`：复用 `rankProvidersForQuery` 的排序，取**第一个在索引中存在且非空的 Provider** 的模型键（去重、排序），避免混入备用 Provider 的命名体系。
- `ModelsDevCatalog` 增加同步方法 `listModelIds(query)`（调用方 `discoverSingleProvider` 已先 `warm()`）。
- `discovery.ts` 的 `static` 分支输出 `endpoint.models` 去重后追加 models.dev 列表，继续经过长度上限过滤与 `buildProviderModel` 能力水合。
- `ARK_PLAN_MODELS` 保留 `ark-code-latest`、`minimax-m4`（models.dev 缺失项），并同步补上当前已知新模型作为离线兜底。
- models.dev 缓存 TTL 12 小时，`warm()` 在过期时刷新；因此模型列表随 app 刷新自动更新，无需改代码。

## 验证与回退

- 单测：`tests/models-dev-catalog.test.ts` 新增用例，构造静态端点 + models.dev 索引，断言静态项保留、models.dev 新模型并入且能力水合、重复项去重、不混入备用 Provider。
- 门禁：`npm run check:headers`、相关单测、`tsc --noEmit`。
- 回退：删除 `discovery.ts` 静态分支中的 `listModelIds` 合并逻辑即可回到纯静态清单；新增方法无副作用。

## 2026-12-25 追加：静态兜底清单最小化、已存配置自愈、来源标注与可选校验脚本

**问题**：静态兜底清单（`ARK_PLAN_MODELS`）仍可能漂移；已保存的 provider 配置把创建时的 `models` 快照存进本地 SQLite，catalog 更新不会自动进入旧配置（例如旧 `agent-plan` 快照缺 `minimax-m4`）；模型选择器无法区分条目来自 models.dev 还是静态兜底。

**改动**：

1. **静态清单最小化**：`ARK_PLAN_MODELS` 只保留 models.dev 未收录的 `ark-code-latest`（动态路由别名）与 `minimax-m4`（官方文档有、models.dev 缺）。其余 18 个可直接调用模型全部由 models.dev 目录在发现时自动合并；`kimi-k3` 别名与 `kimi-k3.1-pro` 重复，已从静态清单移除（旧配置快照中的条目仍保留）。
2. **catalog 兜底自愈**：新增 `resolveCatalogFallbackModels({providerId, host, pathname})`（`shared/providers/catalog/index.ts`），按 providerId/别名或 host 规则解析当前 catalog 的 `fallbackModels`；`discovery.ts` 静态分支合并顺序为 `endpoint.models`（已存快照）→ catalog 当前 `fallbackModels` → models.dev 目录，去重并过滤超长 ID。旧配置无需重新保存即可获得 `minimax-m4` 等新增兜底项。
3. **来源标注**：`gatewayModelSchema` 增加可选 `discoveredFrom: 'provider' | 'static' | 'models-dev'`；静态分支中出现在 models.dev 目录里的条目记为 `models-dev`，其余记为 `static`。前端模型选择器为静态端点模型显示 `models.dev` / `静态兜底` 徽章（`model.capModelsDev`、`model.capStaticFallback`）。
4. **可选官方校验脚本**：`scripts/verify-provider-models.mts`（`npm run verify:provider-models`，不进默认 CI）：
   - 优先调用 `arkcli plans model-list --plan agent-plan --mode direct --format json`，以 `direct_models[].model_name` 为官方权威清单，对比静态兜底与 models.dev，报告"官方有但未收录"和"静态条目不在官方清单"；
   - arkcli 不可用或未登录（如 SSO 过期）时，若提供 `--api-key` 或 `ARK_API_KEY`/`ARK_PLAN_API_KEY`，对静态兜底 ∪ models.dev 目录逐条发起 1 token 推理探测，报告失效条目；
   - 两者都不可用时退出码 2；发现漂移/失效退出码 1；一致退出码 0。`--json` 输出机器可读报告。
   - 实测（2026-12-25）：本地 arkcli 1.0.74 SSO 已过期，脚本回退到 API 探测，19 个模型（2 静态 + 17 models.dev）全部通过，退出码 0；无 Key 场景退出码 2。

**官方清单复核（2026-12-25）**：`arkcli auth login` 恢复 SSO 后，`arkcli plans model-list --plan agent-plan --mode direct` 返回 21 个官方直接模型（17 个 models.dev 模型 + `minimax-m4` + `ark-code-latest` + `glm-latest` + `deepseek-latest` + `kimi-latest`）。脚本据此发现 3 个新漂移别名并已补入静态兜底（`ARK_PLAN_MODELS` 现为 5 项），复跑校验退出码 0、无漂移。三个别名实测可调用：`deepseek-latest` → `deepseek-v4-1-flash-261017`、`kimi-latest` → `kimi-k3-1-pro-261024`、`glm-latest` → `glm-5.4`。

**仍需人工/上游**：向 models.dev 上游补 `minimax-m4`（开源仓库 PR，本次未做）；`*-latest` 动态别名与 `ark-code-latest` 属 models.dev 未收录项，由静态兜底承载，定期运行 `npm run verify:provider-models` 复核即可。

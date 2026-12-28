/**
 * @file 校验火山方舟 Agent Plan 静态兜底清单与 models.dev 目录、官方套餐模型清单的一致性。
 * @implementation 优先调用 arkcli plans model-list --plan agent-plan --mode direct 获取官方可直接调用的模型名；arkcli 不可用或未登录时退化为对静态兜底与 models.dev 目录逐条发起 1 token 推理探测；输出缺失/多余/失效报告并以退出码区分一致、漂移与无法校验。
 * @updated 2026-12-25T15:10:00+08:00
 */
import { spawnSync } from 'node:child_process';
import { ARK_PLAN_BASE_URL, ARK_PLAN_MODELS } from '../shared/providers/catalog/volcengine.js';

const MODELS_DEV_URL = 'https://models.dev/api.json';
const MODELS_DEV_PLAN_PROVIDER = 'volcengine-coding-plan';
const NON_TEXT_MODEL_PATTERN =
  /(?:^|[-_.])(?:seedream|seedance|tts|asr|embedding|image|video|audio|voice)(?:$|[-_.])/iu;

interface Options {
  plan: string;
  profile?: string;
  arkcliBin?: string;
  apiKey?: string;
  baseUrl: string;
  json: boolean;
  skipModelsDev: boolean;
}

interface ArkcliResult {
  ok: boolean;
  models: string[];
  reason?: string;
}

interface ProbeFailure {
  model: string;
  reason: string;
}

function parseArgs(argv: string[]): Options {
  const options: Options = {
    plan: 'agent-plan',
    baseUrl: ARK_PLAN_BASE_URL,
    json: false,
    skipModelsDev: false,
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    const next = () => {
      const value = argv[++index];
      if (!value) throw new Error(`Missing value for ${arg}`);
      return value;
    };
    if (arg === '--plan') options.plan = next();
    else if (arg === '--profile') options.profile = next();
    else if (arg === '--arkcli-bin') options.arkcliBin = next();
    else if (arg === '--api-key') options.apiKey = next();
    else if (arg === '--base-url') options.baseUrl = next();
    else if (arg === '--json') options.json = true;
    else if (arg === '--skip-models-dev') options.skipModelsDev = true;
    else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: npm run verify:provider-models -- [options]',
          '',
          'Options:',
          '  --plan <name>        Agent Plan 套餐名（默认 agent-plan）',
          '  --profile <name>     arkcli profile（默认使用当前 active profile）',
          '  --arkcli-bin <path>  arkcli 可执行文件路径（默认 PATH 中的 arkcli，或 ARKCLI_BIN）',
          '  --api-key <key>      官方清单不可用时的探测用 API Key（默认 ARK_API_KEY / ARK_PLAN_API_KEY）',
          '  --base-url <url>     Plan 端点地址（默认 https://ark.cn-beijing.volces.com/api/plan）',
          '  --skip-models-dev    不拉取 models.dev 目录',
          '  --json               输出 JSON 报告',
          '',
          'Exit codes: 0 一致 / 1 发现漂移或失效 / 2 无法校验（缺少官方清单与探测 Key）',
        ].join('\n'),
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  options.apiKey ??= process.env.ARK_API_KEY ?? process.env.ARK_PLAN_API_KEY;
  options.arkcliBin ??= process.env.ARKCLI_BIN;
  return options;
}

async function fetchModelsDevIds(): Promise<{ ok: boolean; ids: string[]; reason?: string }> {
  try {
    const response = await fetch(MODELS_DEV_URL, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) return { ok: false, ids: [], reason: `HTTP ${response.status}` };
    const payload = (await response.json()) as Record<string, unknown>;
    const provider = payload[MODELS_DEV_PLAN_PROVIDER] as
      | { models?: Record<string, unknown> }
      | undefined;
    const ids = Object.keys(provider?.models ?? {}).sort((a, b) => a.localeCompare(b));
    return { ok: true, ids };
  } catch (error) {
    return {
      ok: false,
      ids: [],
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

function extractJsonObject(stdout: string): unknown {
  const start = stdout.indexOf('{');
  const end = stdout.lastIndexOf('}');
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(stdout.slice(start, end + 1));
  } catch {
    return undefined;
  }
}

function readOfficialModelsViaArkcli(options: Options): ArkcliResult {
  const bin = options.arkcliBin ?? 'arkcli';
  const args = [
    'plans',
    'model-list',
    '--plan',
    options.plan,
    '--mode',
    'direct',
    '--format',
    'json',
  ];
  if (options.profile) args.push('--profile', options.profile);
  const result = spawnSync(bin, args, { encoding: 'utf8', timeout: 30_000 });
  if (result.error) return { ok: false, models: [], reason: result.error.message };
  const parsed = extractJsonObject(result.stdout ?? '') ?? extractJsonObject(result.stderr ?? '');
  if (result.status !== 0) {
    const errorMessage =
      (parsed as { error?: { message?: string } } | undefined)?.error?.message ??
      (result.stderr ?? result.stdout ?? '').trim().slice(0, 240);
    return { ok: false, models: [], reason: errorMessage || `exit ${result.status}` };
  }
  const direct = (parsed as { direct_models?: unknown } | undefined)?.direct_models;
  if (!Array.isArray(direct)) {
    return { ok: false, models: [], reason: 'arkcli 输出缺少 direct_models 字段' };
  }
  const models = direct
    .map((entry) =>
      entry &&
      typeof entry === 'object' &&
      typeof (entry as { model_name?: unknown }).model_name === 'string'
        ? (entry as { model_name: string }).model_name
        : undefined,
    )
    .filter((name): name is string => Boolean(name));
  return { ok: true, models };
}

async function probeModel(
  baseUrl: string,
  apiKey: string,
  model: string,
): Promise<ProbeFailure | undefined> {
  try {
    const response = await fetch(`${baseUrl.replace(/\/+$/u, '')}/v1/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: 1,
        messages: [{ role: 'user', content: 'hi' }],
      }),
      signal: AbortSignal.timeout(25_000),
    });
    const payload = (await response.json().catch(() => undefined)) as
      | { type?: string; error?: { message?: string; code?: string } }
      | undefined;
    if (response.ok && payload?.type === 'message') return undefined;
    return {
      model,
      reason: payload?.error?.message ?? payload?.error?.code ?? `HTTP ${response.status}`,
    };
  } catch (error) {
    return { model, reason: error instanceof Error ? error.message : String(error) };
  }
}

async function probeModels(
  baseUrl: string,
  apiKey: string,
  models: string[],
): Promise<ProbeFailure[]> {
  const failures: ProbeFailure[] = [];
  const queue = [...models];
  const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
    for (;;) {
      const model = queue.shift();
      if (!model) return;
      const failure = await probeModel(baseUrl, apiKey, model);
      if (failure) failures.push(failure);
    }
  });
  await Promise.all(workers);
  return failures.sort((a, b) => a.model.localeCompare(b.model));
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const staticModels: string[] = [...ARK_PLAN_MODELS];
  const staticSet = new Set<string>(staticModels);

  const modelsDev = options.skipModelsDev
    ? { ok: false, ids: [] as string[], reason: 'skipped' }
    : await fetchModelsDevIds();
  const directoryModels = modelsDev.ids;
  const directorySet = new Set(directoryModels);

  const official = readOfficialModelsViaArkcli(options);
  const officialTextModels = official.ok
    ? official.models.filter((model) => !NON_TEXT_MODEL_PATTERN.test(model))
    : [];
  const officialSet = new Set(officialTextModels);

  const missingFromCatalog = official.ok
    ? officialTextModels.filter((model) => !staticSet.has(model) && !directorySet.has(model))
    : [];
  const staleStaticModels = official.ok
    ? staticModels.filter((model) => !officialSet.has(model))
    : [];

  let probeFailures: ProbeFailure[] = [];
  const probeUsed = !official.ok && Boolean(options.apiKey);
  if (probeUsed && options.apiKey) {
    const probeTargets = [...new Set([...staticModels, ...directoryModels])];
    probeFailures = await probeModels(options.baseUrl, options.apiKey, probeTargets);
  }
  const failedStaticModels = probeFailures
    .map((failure) => failure.model)
    .filter((model) => staticSet.has(model));

  const issues: string[] = [];
  if (official.ok) {
    if (missingFromCatalog.length > 0) {
      issues.push(`官方目录有但静态兜底与 models.dev 均未收录：${missingFromCatalog.join(', ')}`);
    }
    if (staleStaticModels.length > 0) {
      issues.push(`静态兜底条目不在官方直接模型清单：${staleStaticModels.join(', ')}`);
    }
  } else if (probeUsed) {
    if (failedStaticModels.length > 0) {
      issues.push(`静态兜底条目探测失效：${failedStaticModels.join(', ')}`);
    }
    const failedDirectoryModels = probeFailures
      .map((failure) => failure.model)
      .filter((model) => !staticSet.has(model));
    if (failedDirectoryModels.length > 0) {
      issues.push(`models.dev 目录条目探测失效：${failedDirectoryModels.join(', ')}`);
    }
  }
  const verified = official.ok || probeUsed;
  const exitCode = !verified ? 2 : issues.length > 0 ? 1 : 0;

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          plan: options.plan,
          verified,
          exitCode,
          staticModels,
          directoryModels,
          officialModels: official.ok ? officialTextModels : undefined,
          officialError: official.ok ? undefined : official.reason,
          modelsDevError: modelsDev.ok ? undefined : modelsDev.reason,
          probeUsed,
          probeFailures,
          missingFromCatalog,
          staleStaticModels,
          issues,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(`=== Agent Plan 模型清单校验（${options.plan}）===`);
    console.log(`静态兜底清单（${staticModels.length}）：${staticModels.join(', ')}`);
    console.log(
      `models.dev 目录（${directoryModels.length}）：${
        modelsDev.ok ? directoryModels.join(', ') : `不可用（${modelsDev.reason}）`
      }`,
    );
    if (official.ok) {
      console.log(
        `官方直接模型清单（${officialTextModels.length}）：${officialTextModels.join(', ')}`,
      );
    } else {
      console.log(`官方清单不可用：${official.reason}`);
      console.log('  提示：运行 `arkcli auth login` 登录后重试，可获取官方权威清单。');
    }
    if (probeUsed) {
      console.log(
        `API 探测：已探测 ${new Set([...staticModels, ...directoryModels]).size} 个模型（每条 1 token），失败 ${probeFailures.length} 个`,
      );
      for (const failure of probeFailures) {
        console.log(`  ✘ ${failure.model}: ${failure.reason}`);
      }
    } else if (!official.ok) {
      console.log('未提供 API Key，跳过探测。可通过 --api-key 或环境变量 ARK_API_KEY 启用。');
    }
    if (issues.length > 0) {
      console.log('发现问题：');
      for (const issue of issues) console.log(`  - ${issue}`);
    } else if (verified) {
      console.log('未发现漂移或失效条目。');
    } else {
      console.log('无法校验：需要可用的 arkcli 官方清单或 API Key 探测。');
    }
  }
  process.exit(exitCode);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(2);
});

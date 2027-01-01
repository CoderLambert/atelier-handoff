/**
 * @file 注册只读本机智能体，固定程序与会话归属。
 * @implementation 新协议通过同一工厂和探测接口接入，仅在配对环境启用，参考 2027-01-01-engine-registry。
 * @updated 2027-01-01T16:30:00+08:00
 */
import { isAbsolute, join } from 'node:path';
import { AppError } from '#shared/errors.js';
import { fingerprint } from '#server/infra/attachments/files.js';
import {
  createOpenCodeFactory,
  inspectOpenCode,
  createPiFactory,
  inspectPi,
  type EngineFactories,
} from '#server/modules/runs/index.js';
import { systemCli } from './local.js';

const adapters = {
  opencode: {
    inspect: inspectOpenCode,
    create: createOpenCodeFactory,
    bin: 'ATELIER_OPENCODE_BIN',
  },
  pi: { inspect: inspectPi, create: createPiFactory, bin: 'ATELIER_PI_BIN' },
};
export type TextEngine = keyof typeof adapters;
const textEngines = Object.keys(adapters) as TextEngine[];

export function textRegistry(
  data: string | undefined,
  check: (engine: TextEngine) => Promise<void>,
) {
  const profiles: Partial<
    Record<TextEngine, { executable: string; home: string; automatic: boolean; profileId: string }>
  > = {};
  const factories: Partial<Record<TextEngine, NonNullable<EngineFactories[TextEngine]>>> = {};
  const user = process.env.HOME;
  if (data && user && isAbsolute(user)) {
    for (const engine of textEngines) {
      const adapter = adapters[engine];
      const configured = process.env[adapter.bin];
      if (configured !== undefined && !isAbsolute(configured)) continue;
      const locate = systemCli(user, engine);
      const home = join(data, engine + '-home');
      const profile = {
        get executable() {
          return configured ?? locate();
        },
        automatic: configured === undefined,
        home,
        get profileId() {
          return fingerprint(
            JSON.stringify([
              engine,
              this.executable,
              home,
              user,
              engine === 'opencode' ? process.env.XDG_DATA_HOME : undefined,
            ]),
          );
        },
      };
      profiles[engine] = profile;
      factories[engine] = async (context) => {
        await check(engine);
        const { binding, run } = context;
        if (
          binding.engine !== engine ||
          binding.profileId !== profile.profileId ||
          binding.sessionId !== run.sessionId ||
          binding.scope.kind !== 'workspace' ||
          binding.scope.projectId !== run.projectId ||
          binding.scope.worktreeId ||
          run.mode !== 'readonly' ||
          run.executor === 'native-v1' ||
          run.approvalMode
        )
          throw new AppError('ENGINE_UNAVAILABLE', '会话引擎配置或权限已变化。', 409);
        await context.verifyDispatch();
        return adapter.create({ executable: profile.executable, home })(context);
      };
    }
  }
  return {
    profiles,
    factories,
    async probe(engine: TextEngine, signal: AbortSignal) {
      const profile = profiles[engine];
      if (!profile) throw new Error('disabled');
      return adapters[engine].inspect(
        { executable: profile.executable, home: profile.home },
        signal,
      );
    },
  };
}

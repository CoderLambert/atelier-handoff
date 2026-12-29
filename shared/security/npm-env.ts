/**
 * @file 清理父进程（如 npm run 启动器）泄漏的 npm_config_* 环境变量。
 * @implementation 移除大小写无关的 npm_config_* 键，防止不同主版本的 npm（如宿主 npm 12 与子 Shell 中的 npm 11）产生 Unknown env config 告警；不影响目标脚本自身或用户 Shell 配置重新设置的 npm 变量。
 * @updated 2026-12-29T12:15:00+08:00
 */

const INHERITED_NPM_CONFIG_ENV_PATTERN = /^npm_config_/i;

export function isInheritedNpmConfigEnvKey(key: string): boolean {
  return INHERITED_NPM_CONFIG_ENV_PATTERN.test(key);
}

export function stripInheritedNpmConfigEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  for (const key of Object.keys(env)) {
    if (isInheritedNpmConfigEnvKey(key)) {
      delete env[key];
    }
  }
  return env;
}

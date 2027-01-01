/**
 * @file Linux 发布包暂存运行时探针与二进制身份断言。
 * @implementation 校验语法、依赖解析隔离、Store/SQLite/Drizzle/Keyring、终端 PTY 以及 SDK CLI 与 ast-grep 二进制版本。
 * @updated 2027-01-01T16:33:08+08:00
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { terminalProbeResultSchema } from '../terminal-resources.mjs';
import { NATIVE_CLI, ORM_VERSION, SQLITE_DRIVER_VERSION } from './constants.mjs';
import { parseJson } from './context.mjs';
import {
  createRuntimeIdentitySchema,
  type PackageContext,
  type RuntimeIdentity,
  type ValidatedInputs,
} from './types.mjs';

export interface StagedVerificationResult {
  runtimeIdentity: RuntimeIdentity;
  terminalIdentity: ReturnType<typeof terminalProbeResultSchema.parse>;
  cliOutput: string;
}

export async function verifyStagedRuntime(
  ctx: PackageContext,
  validated: ValidatedInputs,
  terminalProbe: string,
): Promise<StagedVerificationResult> {
  const { stage, runtime, work, deps } = ctx;
  const { sdk } = validated;
  const nodeVersion = deps.nodeVersion;

  for (const path of [
    'resources/app/main.mjs',
    'resources/app/preload.cjs',
    'resources/runtime/server/main.js',
  ])
    ctx.run(join(runtime, 'bin/node'), ['--check', join(stage, path)]);

  const runtimeIdentity = createRuntimeIdentitySchema(nodeVersion).parse(
    parseJson(
      ctx.run(
        join(runtime, 'bin/node'),
        [
          '--input-type=module',
          '-e',
          `
            const { registerHooks } = await import('node:module');
            const stagedRoot = new URL('./', import.meta.url).href;
            registerHooks({
              resolve(specifier, context, next) {
                const result = next(specifier, context);
                if (result.url.startsWith('file:') && !result.url.startsWith(stagedRoot))
                  throw new Error('Runtime dependency resolved outside the staged package: ' + specifier);
                return result;
              }
            });
            await import('./server/app.js');
            await import('./server/modules/plugins/orca/catalog.js');
            await import('./server/modules/plugins/orca/inspection.js');
            const { Store } = await import('./server/store.js');
            const fresh = new Store(process.argv[1]);
            fresh.close();
            await import('playwright-core');
            await import('@anthropic-ai/claude-agent-sdk');
            await import('@anthropic-ai/sdk');
            const { AsyncEntry } = await import('@napi-rs/keyring');
            if (typeof AsyncEntry !== 'function') throw new Error('Keyring native binding unavailable');
            const {DatabaseSync}=await import('node:sqlite');
            const db=new DatabaseSync(':memory:');
            const row=db.prepare('select 1 as ok').get();
            db.close();
            const {default:Database}=await import('better-sqlite3');
            const {drizzle}=await import('drizzle-orm/better-sqlite3');
            const {sqliteTable,integer}=await import('drizzle-orm/sqlite-core');
            const native=new Database(':memory:');
            native.exec('CREATE TABLE probe(ok INTEGER NOT NULL) STRICT');
            const probe=sqliteTable('probe',{ok:integer('ok').notNull()});
            const orm=drizzle(native);
            orm.insert(probe).values({ok:1}).run();
            const nativeRow=native.prepare('SELECT ok FROM probe').get();
            const ormRow=orm.select().from(probe).get();
            native.close();
            console.log(JSON.stringify({node:process.versions.node,sqlite:row?.ok===1,
              betterSqlite3:nativeRow?.ok===1,drizzle:ormRow?.ok===1}));
          `,
          join(work, 'store-probe'),
        ],
        { cwd: runtime },
      ),
    ),
  ) as RuntimeIdentity;

  const terminalIdentity = terminalProbeResultSchema.parse(
    parseJson(
      ctx.run(
        join(runtime, 'bin/node'),
        ['--input-type=module', '-e', await readFile(terminalProbe, 'utf8')],
        { cwd: runtime, timeout: 20_000 },
      ),
    ),
  );
  if (terminalIdentity.node !== nodeVersion)
    throw new Error(`Terminal probe must use staged Node ${nodeVersion}.`);
  const cliOutput = ctx.run(join(runtime, 'node_modules', NATIVE_CLI, 'claude'), ['--version'], {
    cwd: runtime,
  });
  if (cliOutput !== `${sdk.manifest.claudeCodeVersion} (Claude Code)`)
    throw new Error(`Staged SDK CLI identity mismatch: ${cliOutput}`);
  const astGrepLinux = deps.astGrepNativeTarget;
  const astGrepOutput = ctx.run(
    join(runtime, 'node_modules', astGrepLinux.name, astGrepLinux.binary),
    ['--version'],
    { cwd: runtime },
  );
  if (!astGrepOutput.startsWith('ast-grep '))
    throw new Error(`Staged ast-grep binary identity mismatch: ${astGrepOutput}`);
  console.log(
    `Verified staged Node ${runtimeIdentity.node}, SQLite, better-sqlite3 ${SQLITE_DRIVER_VERSION}, Drizzle ${ORM_VERSION}, PTY/screen/WebSocket, runtime imports and SDK CLI ${sdk.manifest.claudeCodeVersion}.`,
  );

  return { runtimeIdentity, terminalIdentity, cliOutput };
}

/**
 * @file 检查桌面宿主、运行时及共享契约的静态模块边界。
 * @implementation 作为薄入口编排规则定义、AST 评估与自测子模块（scripts/checks/import-boundaries/），支持复用共享 SourceSnapshot 缓存与单文件语法错误隔离上报，并保留全部历史具名导出与 --self-test / --report CLI 行为。
 * @updated 2026-12-28T03:25:00+08:00
 */
import { execFileSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  analyzeTree,
  evaluateAppDirectLocalStorage,
  evaluateFeatureSelfImport,
  evaluateHostAtelierLiterals,
  evaluateLineLimit,
  evaluatePluginImportSpecifier,
  evaluateSharedSchemaInterfaceDuplicate,
  evaluateSrpFileName,
  type LineLimitEvaluation,
} from './import-boundaries/evaluators.mjs';
import { SourceParseError, createSourceSnapshot, type SourceSnapshot } from './shared-snapshot.mjs';
import {
  DECLARATIVE_LINE_LIMIT_EXEMPTIONS,
  HARD_LINE_LIMIT,
  HOST_ATELIER_LITERAL_LIMITS,
  HOST_ATELIER_LITERAL_RE,
  LEGACY_LARGE_FILE_LIMITS,
  RATCHET_LINE_LIMIT,
  ROOT_FILE_ALLOWLIST,
  SOFT_LINE_LIMIT,
  featureOwner,
  inDirectory,
  isFeatureIndex,
  isFrontend,
  isHost,
  isServerModuleIndex,
  isTest,
  runtimeModule,
  serverModuleOwner,
  sourceDirs,
} from './import-boundaries/rules.mjs';
import { runImportBoundariesSelfTest } from './import-boundaries/self-test.mjs';

export {
  DECLARATIVE_LINE_LIMIT_EXEMPTIONS,
  HARD_LINE_LIMIT,
  HOST_ATELIER_LITERAL_LIMITS,
  HOST_ATELIER_LITERAL_RE,
  LEGACY_LARGE_FILE_LIMITS,
  RATCHET_LINE_LIMIT,
  SOFT_LINE_LIMIT,
  evaluateAppDirectLocalStorage,
  evaluateFeatureSelfImport,
  evaluateHostAtelierLiterals,
  evaluateLineLimit,
  evaluatePluginImportSpecifier,
  evaluateSharedSchemaInterfaceDuplicate,
  evaluateSrpFileName,
  runImportBoundariesSelfTest,
  type LineLimitEvaluation,
};

const configSchema = z.object({
  compilerOptions: z.object({
    paths: z.record(z.string(), z.array(z.string())).default({}),
  }),
});

/** Local architectural enforcement only: does not inspect installed packages or execute imports. */
export async function checkImportBoundaries(
  root: string,
  snapshotOverride?: SourceSnapshot,
): Promise<string[]> {
  const snapshot = snapshotOverride ?? createSourceSnapshot(root);
  const cachedSourceFiles = await snapshot.listFiles(sourceDirs, (_rel, name) =>
    /\.[cm]?tsx?$/.test(name),
  );
  const files = new Map<string, string>();
  for (const entry of cachedSourceFiles) {
    files.set(entry.absPath, entry.relPath);
  }
  // Match the aliases used by the renderer's tsconfig and Vite; do not invent aliases for other layers.
  const configPath = resolve(root, 'frontend/tsconfig.json');
  const config = configSchema.parse(JSON.parse(await snapshot.readText(configPath)));
  const aliases = Object.entries(config.compilerOptions.paths).sort(
    ([left], [right]) =>
      Number(left.includes('*')) - Number(right.includes('*')) ||
      right.indexOf('*') - left.indexOf('*') ||
      right.length - left.length,
  );
  function modulePath(specifier: string, importer: string): string | undefined {
    const name = specifier.replace(/\?.*$/, '').replace(/(?!^)#.*$/, '');
    let bases: string[] = [];
    if (name.startsWith('.')) bases = [resolve(dirname(importer), name)];
    else if (name.startsWith('file:')) bases = [fileURLToPath(name)];
    else if (isAbsolute(name)) bases = [resolve(root, `.${name}`), name];
    else if (name.startsWith('#server/'))
      bases = [resolve(root, 'server', name.slice('#server/'.length))];
    else if (name.startsWith('#shared/'))
      bases = [resolve(root, 'shared', name.slice('#shared/'.length))];
    else if (name.startsWith('#desktop/'))
      bases = [resolve(root, 'desktop', name.slice('#desktop/'.length))];
    else if (isFrontend(files.get(importer) ?? '')) {
      for (const [pattern, targets] of aliases) {
        const star = pattern.indexOf('*');
        const prefix = star < 0 ? pattern : pattern.slice(0, star);
        const suffix = star < 0 ? '' : pattern.slice(star + 1);
        if (star < 0 ? name !== pattern : !name.startsWith(prefix) || !name.endsWith(suffix))
          continue;
        const match = star < 0 ? '' : name.slice(prefix.length, name.length - suffix.length);
        bases = targets.map((target) => resolve(dirname(configPath), target.replace('*', match)));
        break;
      }
    }
    for (const base of bases) {
      const candidates = /\.mjs$/.test(base)
        ? [base.replace(/\.mjs$/, '.mts'), base.replace(/\.mjs$/, '.d.mts')]
        : /\.cjs$/.test(base)
          ? [base.replace(/\.cjs$/, '.cts'), base.replace(/\.cjs$/, '.d.cts')]
          : /\.jsx?$/.test(base)
            ? ['.ts', '.tsx', '.d.ts'].map((extension) => base.replace(/\.jsx?$/, extension))
            : [
                base,
                ...['.ts', '.tsx', '.mts', '.cts'].flatMap((ext) => [
                  base + ext,
                  `${base}/index${ext}`,
                ]),
              ];
      for (const candidate of candidates) {
        const file = files.get(candidate);
        if (file) return file;
      }
    }
    // Still catch an obvious forbidden edge if its target has not been authored yet.
    for (const base of bases) {
      const file = relative(root, base).split('\\').join('/');
      if (/^(?:desktop|server|shared|frontend|packages\/markdown)\//.test(file)) return file;
    }
    return undefined;
  }

  const errors: string[] = [];
  const softWarnings: string[] = [];
  const activeAllowlists = Object.entries(ROOT_FILE_ALLOWLIST).filter(([, rule]) =>
    [...files.values()].some((file) => inDirectory(file, rule.markerDir)),
  );
  for (const entry of cachedSourceFiles) {
    const path = entry.absPath;
    const file = entry.relPath;
    const source = entry.content;
    for (const [dir, rule] of activeAllowlists) {
      if (inDirectory(file, dir)) {
        const rest = file.slice(dir.length + 1);
        if (!rest.includes('/') && !rule.allowed.has(rest)) {
          errors.push(
            `${file}: flat root file is forbidden in ${dir}/; place domain modules in a subdirectory.`,
          );
        }
      }
    }
    let references: { specifier: string; line: number }[] = [];
    let typeEscapes: { kind: string; line: number }[] = [];
    let exportAllLines: number[] = [];
    try {
      const analysis = analyzeTree(snapshot.parseAst(file, source));
      references = analysis.references;
      typeEscapes = analysis.typeEscapes;
      exportAllLines = analysis.exportAllLines;
    } catch (error) {
      if (error instanceof SourceParseError) {
        errors.push(error.message);
        continue;
      }
      throw error;
    }
    if (
      !isTest(file) &&
      (inDirectory(file, 'server') ||
        inDirectory(file, 'shared') ||
        inDirectory(file, 'desktop') ||
        isFrontend(file))
    ) {
      for (const escape of typeEscapes) {
        errors.push(
          `${file}:${escape.line}: type-safety escape "${escape.kind}" is forbidden in production source code.`,
        );
      }
      for (const line of exportAllLines) {
        errors.push(
          `${file}:${line}: wildcard re-export ("export * from ..." / "export * as ns from ...") is forbidden; use explicit named exports instead.`,
        );
      }
    }
    if (!isTest(file) && /^frontend\/src\/features\/.*\/quick-actions\.[cm]?tsx?$/.test(file)) {
      errors.push(
        `${file}: declare workbench actions in shared/actions/*.ts instead of feature quick-actions files.`,
      );
    }
    const srpError = evaluateSrpFileName(file);
    if (srpError) {
      errors.push(srpError);
    }
    const atelierLiteralError = evaluateHostAtelierLiterals(file, source);
    if (atelierLiteralError) {
      errors.push(atelierLiteralError);
    }
    errors.push(...evaluateAppDirectLocalStorage(file, source));
    errors.push(...evaluateSharedSchemaInterfaceDuplicate(file, source));
    const lines = source.replace(/\r?\n$/, '').split(/\r?\n/).length;
    const lineEval = evaluateLineLimit(file, lines);
    if (lineEval.error) {
      errors.push(lineEval.error);
    } else if (lineEval.softWarning) {
      softWarnings.push(lineEval.softWarning);
    }
    const fileFeature = featureOwner(file);
    const fileModule = serverModuleOwner(file);
    for (const { specifier, line } of references) {
      const target = modulePath(specifier, path);
      const location = `${file}:${line}: ${JSON.stringify(specifier)}`;
      const cleanForPathGuard = specifier.replace(/\?.*$/, '').replace(/(?!^)#.*$/, '');
      const targetFeature = target ? featureOwner(target) : undefined;
      const targetModule = target ? serverModuleOwner(target) : undefined;
      const selfImportError = evaluateFeatureSelfImport(file, specifier, line);
      if (selfImportError) {
        errors.push(selfImportError);
      }
      const isIntraFeatureRelative = Boolean(
        fileFeature && targetFeature === fileFeature && cleanForPathGuard.startsWith('.'),
      );
      if (
        !isTest(file) &&
        !isIntraFeatureRelative &&
        /^(?:\.\/)*\.\.\/\.\.(?:\/|$)/.test(cleanForPathGuard) &&
        !(
          inDirectory(file, 'scripts/smoke') &&
          cleanForPathGuard.startsWith('../../tests/fixtures/')
        )
      ) {
        const hint = isFrontend(file)
          ? '@/*, @features/*, @components/*, or @shared/*'
          : '#server/*, #shared/*, or #desktop/*';
        errors.push(
          `${location}: deep relative imports (../..*) are forbidden; use ${hint} instead.`,
        );
      }
      if (!isTest(file) && /^\.(?:\/(?:index(?:\.[cm]?[jt]sx?)?)?)?$/.test(cleanForPathGuard)) {
        errors.push(
          `${location}: intra-module barrel imports (./ or ./index) are forbidden; import the target file directly.`,
        );
      }
      if (
        !isTest(file) &&
        target &&
        ((fileFeature &&
          targetFeature === fileFeature &&
          isFeatureIndex(target) &&
          file !== target) ||
          (fileModule &&
            targetModule === fileModule &&
            isServerModuleIndex(target) &&
            file !== target))
      ) {
        errors.push(
          `${location}: intra-module barrel back-import is forbidden; import the target file directly.`,
        );
      }
      if (!isTest(file) && target) {
        if (
          fileFeature &&
          targetFeature &&
          fileFeature !== targetFeature &&
          !isFeatureIndex(target)
        ) {
          errors.push(
            `${location}: cross-feature imports must go through frontend/src/features/${targetFeature}/index.ts(x).`,
          );
        }
        if (
          fileModule &&
          targetModule &&
          fileModule !== targetModule &&
          !isServerModuleIndex(target)
        ) {
          errors.push(
            `${location}: cross-module imports must go through server/modules/${targetModule}/index.ts.`,
          );
        }
        if (inDirectory(file, 'frontend/src/app') && targetFeature && !isFeatureIndex(target)) {
          errors.push(
            `${location}: app shell imports into features must go through frontend/src/features/${targetFeature}/index.ts(x).`,
          );
        }
        if (inDirectory(file, 'server/http') && targetModule && !isServerModuleIndex(target)) {
          errors.push(
            `${location}: HTTP route adapters must import server/modules/${targetModule}/ through its root index.ts.`,
          );
        }
      }
      if (isFrontend(file) && /^@\/(?:features|components)\//.test(cleanForPathGuard)) {
        const preferred = cleanForPathGuard.replace(/^@\//, '@');
        errors.push(
          `${location}: use canonical alias "${preferred}" instead of "@/features/*" or "@/components/*".`,
        );
      }
      if (
        !isTest(file) &&
        (inDirectory(file, 'shared/actions') || inDirectory(file, 'shared/plugins'))
      ) {
        const scopeDir = inDirectory(file, 'shared/plugins') ? 'shared/plugins' : 'shared/actions';
        const scopeIndex = `${scopeDir}/index.ts`;
        const cleanSpecifier = specifier.replace(/\?.*$/, '').replace(/(?!^)#.*$/, '');
        const validSharedImport =
          (cleanSpecifier.startsWith('.') || cleanSpecifier.startsWith('#shared/')) &&
          Boolean(target && inDirectory(target, 'shared')) &&
          !(file !== scopeIndex && target === scopeIndex);
        if (cleanSpecifier !== 'zod' && !validSharedImport) {
          errors.push(
            `${location}: ${scopeDir} modules may only import zod or shared contracts (relative or #shared/*) without barrel back-imports.`,
          );
        }
      }
      const domain = inDirectory(file, 'server/modules');
      if (target && domain && inDirectory(target, 'server/http'))
        errors.push(`${location}: server domain modules cannot import HTTP adapters.`);
      if (
        target &&
        (domain || inDirectory(file, 'server/http')) &&
        (/^server\/(?:app|main)\.[cm]?[jt]s$/.test(target) || inDirectory(target, 'server/runtime'))
      )
        errors.push(`${location}: HTTP and domain modules cannot import runtime composition.`);
      if (
        (isFrontend(file) || inDirectory(file, 'shared')) &&
        !isTest(file) &&
        runtimeModule(specifier.replace(/\?.*$/, '').replace(/(?!^)#.*$/, ''))
      )
        errors.push(`${location}: frontend/shared cannot import Node or Electron runtime modules.`);
      if (
        isFrontend(file) &&
        target &&
        (inDirectory(target, 'desktop') || inDirectory(target, 'server'))
      )
        errors.push(
          `${location}: frontend cannot import desktop/server implementations; use shared contracts.`,
        );
      if (
        inDirectory(file, 'shared') &&
        target &&
        (isFrontend(target) || inDirectory(target, 'desktop') || inDirectory(target, 'server'))
      )
        errors.push(`${location}: shared cannot import application implementations.`);
      if (
        inDirectory(file, 'desktop') &&
        target &&
        (inDirectory(target, 'server') || isFrontend(target))
      )
        errors.push(
          `${location}: desktop cannot import runtime/frontend implementations; use shared contracts.`,
        );
      if (
        inDirectory(file, 'server') &&
        target &&
        (inDirectory(target, 'desktop') || isFrontend(target))
      )
        errors.push(
          `${location}: server cannot import desktop/frontend implementations; use shared contracts.`,
        );
      if (
        target &&
        isHost(target) &&
        !isHost(file) &&
        file !== 'desktop/main.mts' &&
        !inDirectory(file, 'desktop/bootstrap')
      )
        errors.push(
          `${location}: private desktop/host modules are only exposed to desktop/main.mts and desktop/bootstrap/.`,
        );
    }
  }

  // Enforce SRP "-and-" filename hygiene across all frontend/src CSS stylesheets.
  try {
    const frontendEntries = await snapshot.walkDir('frontend/src');
    for (const entry of frontendEntries) {
      if (!entry.name.endsWith('.css')) continue;
      const srpError = evaluateSrpFileName(entry.relPath);
      if (srpError) errors.push(srpError);
    }
  } catch {
    // frontend/src may not exist in minimal test fixtures
  }

  // Also enforce SRP "-and-" filename hygiene and plugin-root import isolation inside example plugin sources.
  const pluginsDir = resolve(root, 'examples/plugins');
  try {
    const pluginEntries = await readdir(pluginsDir, { withFileTypes: true });
    for (const pluginEntry of pluginEntries) {
      if (!pluginEntry.isDirectory()) continue;
      const pluginDirAbs = resolve(pluginsDir, pluginEntry.name);
      const pluginSrcDir = resolve(pluginDirAbs, 'src');
      try {
        const srcEntries = await readdir(pluginSrcDir, {
          withFileTypes: true,
          recursive: true,
        });
        for (const entry of srcEntries) {
          if (!entry.isFile()) continue;
          const isCodeFile = /\.[cm]?tsx?$/.test(entry.name);
          const isCssFile = entry.name.endsWith('.css');
          if (!isCodeFile && !isCssFile) continue;
          const absPath = resolve(entry.parentPath, entry.name);
          const relFile = relative(root, absPath).split('\\').join('/');
          if (relFile.includes('/node_modules/') || relFile.includes('/dist/')) continue;
          const srpError = evaluateSrpFileName(relFile);
          if (srpError) errors.push(srpError);
          if (isCodeFile && !isTest(relFile)) {
            const pluginSource = await snapshot.readText(absPath);
            let pluginRefs: { specifier: string; line: number }[] = [];
            try {
              pluginRefs = analyzeTree(snapshot.parseAst(relFile, pluginSource)).references;
            } catch (error) {
              if (error instanceof SourceParseError) {
                errors.push(error.message);
                continue;
              }
              throw error;
            }
            for (const { specifier, line } of pluginRefs) {
              const pluginImportError = evaluatePluginImportSpecifier(
                pluginDirAbs,
                absPath,
                relFile,
                specifier,
                line,
              );
              if (pluginImportError) errors.push(pluginImportError);
            }
          }
        }
      } catch {
        // Plugin directory without src/ is ignored.
      }
    }
  } catch {
    // Temp test roots without examples/plugins/ are ignored.
  }

  const filteredSoftWarnings = (() => {
    const diffArg = process.argv.find((arg) => arg.startsWith('--diff='));
    const diffRef = diffArg?.slice('--diff='.length).trim();
    if (!diffRef) return softWarnings;
    try {
      const output = execFileSync('git', ['diff', '--name-only', `${diffRef}...HEAD`], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const changed = new Set(output.split(/\r?\n/).filter(Boolean));
      return softWarnings.filter((warning) => {
        const colonIdx = warning.indexOf(':');
        return colonIdx > 0 && changed.has(warning.slice(0, colonIdx));
      });
    } catch {
      return softWarnings;
    }
  })();

  if (
    filteredSoftWarnings.length > 0 &&
    root === fileURLToPath(new URL('../../', import.meta.url))
  ) {
    console.warn(
      `[line-limit soft warnings: ${filteredSoftWarnings.length} files (threshold ${SOFT_LINE_LIMIT}; scripts/checks ${RATCHET_LINE_LIMIT})]`,
    );
    for (const warning of filteredSoftWarnings) {
      console.warn(`  - ${warning}`);
    }
  }
  return errors;
}

export async function generateLineLimitReport(root: string): Promise<{
  hard: Array<{ file: string; lines: number; baseline?: number }>;
  ratchet: Array<{ file: string; lines: number; baseline?: number }>;
  info: Array<{ file: string; lines: number }>;
  governedCount: number;
}> {
  const hard: Array<{ file: string; lines: number; baseline?: number }> = [];
  const ratchet: Array<{ file: string; lines: number; baseline?: number }> = [];
  const info: Array<{ file: string; lines: number }> = [];
  let governedCount = 0;

  for (const directory of sourceDirs) {
    const entries = await readdir(resolve(root, directory), {
      withFileTypes: true,
      recursive: true,
    });
    for (const entry of entries) {
      if (!entry.isFile() || !/\.[cm]?tsx?$/.test(entry.name)) continue;
      const absPath = resolve(entry.parentPath, entry.name);
      const file = relative(root, absPath).split('\\').join('/');
      const source = await readFile(absPath, 'utf8');
      const lines = source.replace(/\r?\n$/, '').split(/\r?\n/).length;
      const evaluation = evaluateLineLimit(file, lines);
      if (evaluation.tier === 'governed') {
        governedCount += 1;
      } else if (evaluation.tier === 'hard') {
        hard.push({ file, lines, baseline: LEGACY_LARGE_FILE_LIMITS[file] });
      } else if (evaluation.tier === 'ratchet') {
        ratchet.push({ file, lines, baseline: LEGACY_LARGE_FILE_LIMITS[file] });
      } else if (evaluation.tier === 'info') {
        info.push({ file, lines });
      }
    }
  }

  hard.sort((a, b) => b.lines - a.lines);
  ratchet.sort((a, b) => b.lines - a.lines);
  info.sort((a, b) => b.lines - a.lines);
  return { hard, ratchet, info, governedCount };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) {
    runImportBoundariesSelfTest();
  } else if (process.argv.includes('--report')) {
    const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
    const report = await generateLineLimitReport(repoRoot);
    console.log(`=== Line-Limit 3-Tier Report ===`);
    console.log(`Governed (FILE_LINE_LIMITS / scoped): ${report.governedCount} files`);
    console.log(`Tier 3 (> ${HARD_LINE_LIMIT} lines, baselined): ${report.hard.length} files`);
    for (const item of report.hard) {
      console.log(`  ${item.lines} / ${item.baseline ?? HARD_LINE_LIMIT}  ${item.file}`);
    }
    console.log(
      `Tier 2 (${RATCHET_LINE_LIMIT + 1}-${HARD_LINE_LIMIT} lines, baselined): ${report.ratchet.length} files`,
    );
    for (const item of report.ratchet) {
      console.log(`  ${item.lines} / ${item.baseline ?? RATCHET_LINE_LIMIT}  ${item.file}`);
    }
    console.log(
      `Tier 1 (${SOFT_LINE_LIMIT + 1}-${RATCHET_LINE_LIMIT} lines, info): ${report.info.length} files`,
    );
    for (const item of report.info.slice(0, 20)) {
      console.log(`  ${item.lines}  ${item.file}`);
    }
    if (report.info.length > 20) {
      console.log(`  ... and ${report.info.length - 20} more files`);
    }
  }
}

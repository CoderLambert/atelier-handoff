/**
 * @file Linux 发布包构建阶段共享类型与校验 Schema。
 * @implementation 定义 lockfile、运行时身份校验 Schema 以及流水线各阶段间传递的强类型接口。
 * @updated 2026-12-29T18:46:00-08:00
 */
import { isAbsolute } from 'node:path';
import type { Plugin } from 'esbuild';
import { z } from 'zod';
import type { Manifest } from '../release-manifest.mjs';
import { SHUNT } from './constants.mjs';

export function safeRelative(path: string): boolean {
  return (
    path.length > 0 &&
    !isAbsolute(path) &&
    !path.includes('\\') &&
    path.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
  );
}

export const lockEntrySchema = z.looseObject({
  version: z.string().optional(),
  link: z.boolean().optional(),
  resolved: z.string().optional(),
  dev: z.boolean().optional(),
});

export const lockSchema = z.looseObject({
  lockfileVersion: z.literal(3),
  packages: z.record(
    z.string().refine((path) => path === '' || safeRelative(path)),
    lockEntrySchema,
  ),
});

export type Lock = z.infer<typeof lockSchema>;

export function createElectronIdentitySchema(electronVersion: string) {
  return z.object({
    version: z.literal(electronVersion),
    arch: z.literal('x64'),
    platform: z.literal('linux'),
  });
}

export function createNodeIdentitySchema(nodeVersion: string) {
  return z.object({
    version: z.literal(nodeVersion),
    arch: z.literal('x64'),
    platform: z.literal('linux'),
    glibc: z.string().min(1),
  });
}

export function createRuntimeIdentitySchema(nodeVersion: string) {
  return z.object({
    node: z.literal(nodeVersion),
    sqlite: z.literal(true),
    betterSqlite3: z.literal(true),
    drizzle: z.literal(true),
  });
}

export type RuntimeIdentity = {
  node: string;
  sqlite: true;
  betterSqlite3: true;
  drizzle: true;
};

export interface ReleasePackage {
  path: string;
  manifest: Manifest;
}

export interface StagedDependency {
  path: string;
  name: string;
  version: string;
  files: string[];
}

export interface LicenseText {
  path: string;
  sha256: string;
  source?: string;
}

export interface LicenseEntry {
  name: string;
  version: string;
  dependencyPath: string;
  license: NonNullable<Manifest['license']>;
  shippedAsRuntimePackage: boolean;
  texts: LicenseText[];
  missingLicenseText: boolean;
}

export interface InventoryEntry {
  path: string;
  bytes: number;
  mode: string;
  sha256: string;
}

export interface InputEntry {
  path: string;
  bytes: number;
  sha256: string;
  uses: string[];
}

export interface RunOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeout?: number;
}

export interface StagedAssetHash {
  path: string;
  sha256: string;
}

export interface ExternalReleaseDeps {
  nodeVersion: string;
  keyringPackage: string;
  keyringNativeTarget: { name: string; binding: string };
  keyringNativeLicense: string;
  astGrepCliPackage: string;
  astGrepLicenseFile: string;
  astGrepNativeTarget: { name: string; binary: string };
  runtimeRoots: string[];
}

export interface PackageContext {
  root: string;
  output: string;
  work: string;
  stage: string;
  runtime: string;
  artifacts: string;
  epoch: number;
  stageOnly: boolean;
  packagerEntry: string;
  environment: NodeJS.ProcessEnv;
  deps: ExternalReleaseDeps;
  inputs: Map<string, InputEntry>;
  inputPlugin: Plugin;
  run: (command: string, args: string[], options?: RunOptions) => string;
  inputName: (path: string) => string;
  rememberInput: (path: string, use: string) => Promise<string>;
  inputText: (path: string, use?: string) => Promise<string>;
  manifest: (path: string) => Promise<Manifest>;
  copy: (source: string, destination: string, mode?: number) => Promise<void>;
  normalize: (directory: string) => Promise<void>;
  verifyInputs: () => Promise<void>;
  dependency: (name: string, from: string) => Promise<string>;
  closure: (seeds: string[], lock: Lock, strict?: boolean) => Promise<ReleasePackage[]>;
  packageFiles: (directory: string, value: Manifest, prefix?: string) => Promise<string[]>;
  requirePackage: (packages: ReleasePackage[], name: string) => ReleasePackage;
  compileDesktop: (entry: string, outfile: string, preload: boolean) => Promise<string[]>;
}

export interface ValidatedInputs {
  project: Manifest;
  lock: Lock;
  electronDist: string;
  node: string;
  nodeLicense: string;
  shunt: string;
  releasePackages: ReleasePackage[];
  sdk: ReleasePackage;
  cli: ReleasePackage;
  orm: ReleasePackage;
  sqliteDriver: ReleasePackage;
}

export type ShuntRelease = typeof SHUNT & { texts: LicenseText[] };

export interface SqliteRelease {
  orm: { name: string; version: string };
  driver: { name: string; version: string };
  nativeBinding: { path: string; sha256: string };
  migrations: StagedAssetHash[];
}

export interface TerminalRelease {
  supported: boolean;
  pty: { name: string; version: string };
  nativeBinding: { path: string; sha256: string };
}

export interface ResourceInventory {
  schemaVersion: number;
  sourceDateEpoch: number;
  platform: string;
  totalBytes: number;
  selfExcluded: string;
  files: InventoryEntry[];
}

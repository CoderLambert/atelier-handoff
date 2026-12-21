/**
 * @file 为官方 emmet@2.4.11 提供模块类型声明（该版本 package.json exports 未暴露 types 字段）。
 * @implementation 声明 Emmet 核心展开、提取与配置解析 API（含 variables 与 text 包裹配置），供 frontend/src/components/code/extensions/emmet.ts 强类型调用。
 * @updated 2026-12-21T05:48:00-08:00
 */
declare module 'emmet' {
  export type SyntaxType = 'markup' | 'stylesheet';

  export interface EmmetUserConfig {
    readonly type?: SyntaxType;
    readonly syntax?: string;
    readonly text?: string | readonly string[];
    readonly variables?: Readonly<Record<string, string>>;
    readonly options?: Readonly<Record<string, unknown>>;
  }

  export interface EmmetConfig {
    readonly type: SyntaxType;
    readonly syntax: string;
    readonly text?: string | readonly string[];
    readonly variables: Readonly<Record<string, string>>;
    readonly options: Readonly<Record<string, unknown>>;
  }

  export interface ExtractOptions {
    readonly type?: SyntaxType;
    readonly lookAhead?: boolean;
    readonly baseSyntax?: string;
    readonly prefix?: string;
  }

  export interface ExtractedAbbreviation {
    readonly abbreviation: string;
    readonly location: number;
    readonly start: number;
    readonly end: number;
  }

  export function resolveConfig(config?: EmmetUserConfig): EmmetConfig;
  export function extract(
    line: string,
    pos?: number,
    options?: ExtractOptions,
  ): ExtractedAbbreviation | undefined;
  export default function expandAbbreviation(abbr: string, config?: EmmetConfig): string;
}

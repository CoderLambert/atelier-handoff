/**
 * @file 为 Monaco 内部 ESM 子路径（StandaloneServices / ITextModelService / ReferenceWidget / IStorageService）提供最小类型声明。
 * @implementation 仅暴露宿主注册按需跨文件模型解析与定制 Peek 卡片尺寸所需的最小符号，避免破坏严格类型检查。
 * @updated 2026-12-23T08:57:00-08:00
 */

declare module 'monaco-editor/editor/standalone/browser/standaloneServices' {
  export const StandaloneServices: {
    get<T = unknown>(serviceId: unknown): T;
  };
}

declare module 'monaco-editor/editor/common/services/resolverService' {
  export const ITextModelService: unknown;
}

declare module 'monaco-editor/platform/storage/common/storage' {
  export const IStorageService: unknown;
}

declare module 'monaco-editor/editor/contrib/gotoSymbol/browser/peek/referencesWidget' {
  export interface PeekLayoutInfoLike {
    readonly width: number;
    readonly contentLeft: number;
    readonly minimap: {
      readonly minimapWidth: number;
      readonly minimapLeft: number;
    };
    readonly verticalScrollbarWidth: number;
  }

  export class ReferenceWidget {
    _getWidth(info: PeekLayoutInfoLike): number;
    _getLeft(info: PeekLayoutInfoLike): number;
  }
}

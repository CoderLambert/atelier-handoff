/**
 * @file 为 Monaco 内部 ESM 子路径（StandaloneServices / ITextModelService / ReferenceWidget / IStorageService）提供最小类型声明。
 * @implementation 仅暴露宿主注册按需跨文件模型解析与定制 Peek 卡片尺寸、预览区选项所需的最小符号，避免破坏严格类型检查。
 * @updated 2026-12-23T09:04:00-08:00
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
    _preview?: {
      updateOptions(options: Record<string, unknown>): void;
    };
    _tree?: {
      updateOptions?(options: Record<string, unknown>): void;
    };
    _getWidth(info: PeekLayoutInfoLike): number;
    _getLeft(info: PeekLayoutInfoLike): number;
    _fillBody(containerElement: HTMLElement): void;
  }
}

declare module 'monaco-editor/platform/actions/common/actions' {
  export const MenuId: {
    readonly EditorContext: unknown;
    readonly EditorContextPeek: unknown;
    readonly EditorContextCopy: unknown;
    readonly EditorContextShare: unknown;
  };
  export const MenuRegistry: {
    getMenuItems(menuId: unknown): readonly {
      readonly command?: {
        readonly id: string;
        title: string | { value: string; original: string };
      };
      readonly submenu?: unknown;
      title?: string | { value: string; original: string };
    }[];
    getCommand(id: string):
      | {
          readonly id: string;
          title: string | { value: string; original: string };
        }
      | undefined;
  };
}

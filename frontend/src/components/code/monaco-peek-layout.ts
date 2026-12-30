/**
 * @file 挂载 Monaco 运行时 Peek 卡片布局增强、补全详情默认展开种子、预览编辑器降噪配置与跨文件 ITextModelService 单例委托。
 * @implementation 包装活动 ITextModelService.createModelReference 支持任意未打开 atelier:// 文件的跨文件 Peek；定制 ReferenceWidget 留白尺寸与 62/38 分栏，关闭内嵌预览区的 stickyScroll 与缩进参考线，并在首次未设置时默认开启 expandSuggestionDocs 以便选中补全项即展示代码预览与注释。
 * @updated 2026-12-29T21:25:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import { ITextModelService } from 'monaco-editor/editor/common/services/resolverService';
import {
  ReferenceWidget,
  type PeekLayoutInfoLike,
} from 'monaco-editor/editor/contrib/gotoSymbol/browser/peek/referencesWidget';
import { StandaloneServices } from 'monaco-editor/editor/standalone/browser/standaloneServices';
import { IStorageService } from 'monaco-editor/platform/storage/common/storage';
import {
  computePeekWidgetGeometry,
  DEFAULT_PEEK_VIEW_LAYOUT,
  seedExpandSuggestionDocsDefault,
  type MonacoStorageServiceLike,
} from './monaco-peek-geometry';
import type { AtelierTextModelService } from './monaco-text-model-service';
import { parseAtelierModelUri } from './monaco-uri';

interface LiveTextModelServiceLike {
  createModelReference(resource: Monaco.Uri): Promise<{
    readonly object: { readonly textEditorModel: Monaco.editor.ITextModel };
    dispose(): void;
  }>;
}

let peekEnhancementsInstalled = false;
let storageDefaultsSeeded = false;
let textModelServicePatched = false;
let activeTextModelDelegate: AtelierTextModelService<Monaco.Uri, Monaco.editor.ITextModel> | null =
  null;

function toGeometryInput(info: PeekLayoutInfoLike) {
  return {
    width: info.width,
    contentLeft: info.contentLeft,
    minimapWidth: info.minimap.minimapWidth,
    minimapLeft: info.minimap.minimapLeft,
    verticalScrollbarWidth: info.verticalScrollbarWidth,
  };
}

/**
 * Installs inset card geometry on ReferenceWidget, declutters the embedded preview editor
 * (disabling sticky scroll, indent guides, folding, and oversized scrollbars), and seeds a
 * balanced default split ratio (62% preview / 38% reference tree, 18 lines tall) plus
 * default-expanded suggestion documentation.
 */
export function installAtelierPeekEnhancements(): void {
  if (!peekEnhancementsInstalled) {
    peekEnhancementsInstalled = true;

    ReferenceWidget.prototype._getWidth = function (info: PeekLayoutInfoLike): number {
      return computePeekWidgetGeometry(toGeometryInput(info)).width;
    };
    ReferenceWidget.prototype._getLeft = function (info: PeekLayoutInfoLike): number {
      return computePeekWidgetGeometry(toGeometryInput(info)).left;
    };

    const originalFillBody = ReferenceWidget.prototype._fillBody;
    if (typeof originalFillBody === 'function') {
      ReferenceWidget.prototype._fillBody = function (containerElement: HTMLElement): void {
        originalFillBody.call(this, containerElement);
        this._preview?.updateOptions({
          stickyScroll: { enabled: false },
          guides: { indentation: false, bracketPairs: false, highlightActiveIndentation: false },
          folding: false,
          glyphMargin: false,
          lineDecorationsWidth: 10,
          lineNumbersMinChars: 4,
          padding: { top: 8, bottom: 8 },
          overviewRulerLanes: 1,
          scrollbar: {
            verticalScrollbarSize: 8,
            horizontalScrollbarSize: 8,
            useShadows: false,
          },
        });
        this._tree?.updateOptions?.({
          enableStickyScroll: false,
        });
      };
    }
  }

  if (!storageDefaultsSeeded) {
    try {
      const storage = StandaloneServices.get<MonacoStorageServiceLike>(IStorageService);
      const existing = storage.get('peekViewLayout', 0);
      if (!existing) {
        storage.store('peekViewLayout', JSON.stringify(DEFAULT_PEEK_VIEW_LAYOUT), 0, 1);
      }
      seedExpandSuggestionDocsDefault(storage);
      storageDefaultsSeeded = true;
    } catch {
      // Non-fatal: retry on next call if StandaloneServices was not yet ready.
    }
  }
}

/**
 * Registers the active AtelierTextModelService onto Monaco's live ITextModelService singleton.
 * Patches createModelReference once so cross-file Peek works even when StandaloneServices
 * was already initialized earlier (e.g. by defineTheme or getOrCreateModel).
 */
export function registerAtelierTextModelServiceDelegate(
  delegate: AtelierTextModelService<Monaco.Uri, Monaco.editor.ITextModel>,
): () => void {
  activeTextModelDelegate = delegate;

  if (!textModelServicePatched) {
    try {
      const liveService = StandaloneServices.get<LiveTextModelServiceLike>(ITextModelService);
      const originalCreateModelReference = liveService.createModelReference.bind(liveService);
      liveService.createModelReference = (resource: Monaco.Uri) => {
        const current = activeTextModelDelegate;
        if (current && parseAtelierModelUri(resource) !== null) {
          return current.createModelReference(resource);
        }
        return originalCreateModelReference(resource);
      };
      textModelServicePatched = true;
    } catch {
      // Ignore if Monaco standalone services are not available in a non-browser test harness.
    }
  }

  return () => {
    if (activeTextModelDelegate === delegate) {
      activeTextModelDelegate = null;
    }
  };
}

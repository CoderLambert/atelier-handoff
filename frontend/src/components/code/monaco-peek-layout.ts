/**
 * @file 挂载 Monaco 运行时 Peek 卡片布局增强与跨文件 ITextModelService 单例委托。
 * @implementation 绕过 StandaloneServices.initialize 一次性覆盖限制，直接包装活动 ITextModelService.createModelReference 以支持任意未打开 atelier:// 文件的跨文件 Peek 预览与引用代码行渲染；同时为 ReferenceWidget 注入留白尺寸与 54/46 默认分栏比例。
 * @updated 2026-12-23T08:58:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import { ITextModelService } from 'monaco-editor/editor/common/services/resolverService';
import {
  ReferenceWidget,
  type PeekLayoutInfoLike,
} from 'monaco-editor/editor/contrib/gotoSymbol/browser/peek/referencesWidget';
import { StandaloneServices } from 'monaco-editor/editor/standalone/browser/standaloneServices';
import { IStorageService } from 'monaco-editor/platform/storage/common/storage';
import { computePeekWidgetGeometry, DEFAULT_PEEK_VIEW_LAYOUT } from './monaco-peek-geometry';
import type { AtelierTextModelService } from './monaco-text-model-service';
import { parseAtelierModelUri } from './monaco-uri';

interface LiveTextModelServiceLike {
  createModelReference(resource: Monaco.Uri): Promise<{
    readonly object: { readonly textEditorModel: Monaco.editor.ITextModel };
    dispose(): void;
  }>;
}

interface LiveStorageServiceLike {
  get(key: string, scope: number, fallbackValue?: string): string | undefined;
  store(key: string, value: string, scope: number, target: number): void;
}

let peekEnhancementsInstalled = false;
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
 * Installs inset card geometry on ReferenceWidget and seeds a balanced default split ratio
 * (54% preview / 46% reference tree, 14 lines tall) in Monaco's in-memory storage service.
 */
export function installAtelierPeekEnhancements(): void {
  if (peekEnhancementsInstalled) return;
  peekEnhancementsInstalled = true;

  ReferenceWidget.prototype._getWidth = function (info: PeekLayoutInfoLike): number {
    return computePeekWidgetGeometry(toGeometryInput(info)).width;
  };
  ReferenceWidget.prototype._getLeft = function (info: PeekLayoutInfoLike): number {
    return computePeekWidgetGeometry(toGeometryInput(info)).left;
  };

  try {
    const storage = StandaloneServices.get<LiveStorageServiceLike>(IStorageService);
    const existing = storage.get('peekViewLayout', 0);
    if (!existing) {
      storage.store('peekViewLayout', JSON.stringify(DEFAULT_PEEK_VIEW_LAYOUT), 0, 1);
    }
  } catch {
    // Non-fatal: Monaco falls back to its built-in default LayoutData.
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

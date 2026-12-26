/**
 * @file stdio LSP 客户端的静态与动态能力追踪器。
 * @implementation 管理服务端 initialize 静态能力快照、动态能力变更唤醒及预热窗口等待队列。
 * @updated 2026-12-26T00:42:00-08:00
 */
import type { ServerCapabilities } from 'vscode-languageserver-protocol';
import { DYNAMIC_CAPABILITY_WAIT_MS, DYNAMIC_CAPABILITY_WARMUP_MS } from './protocol-helpers.js';

export interface LspCapabilitiesTracker {
  supportsPullDiagnostics: boolean;
  supportsDocumentSymbols: boolean;
  supportsDocumentColor: boolean;
  supportsHover: boolean;
  supportsDefinition: boolean;
  supportsReferences: boolean;
  supportsTypeDefinition: boolean;
  supportsImplementation: boolean;
  supportsDocumentHighlight: boolean;
  supportsCompletion: boolean;
  supportsCompletionResolve: boolean;
  supportsSignatureHelp: boolean;
  supportsCodeAction: boolean;
  supportsDocumentFormatting: boolean;
  supportsCodeActionResolve: boolean;
  supportsExecuteCommand: boolean;
  supportsRename: boolean;
  supportsPrepareRename: boolean;
  serverHasStaticCapabilities: boolean;
  serverHasStaticNavCapabilities: boolean;
  readonly completionTriggerChars: ReadonlySet<string>;
  recordTriggerCharacters(raw: unknown): void;
  applyInitializeCapabilities(capabilities?: ServerCapabilities): void;
  notifyCapabilityChange(): void;
  waitForDynamicCapability(
    isReady: () => boolean,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<boolean>;
  supportsCapability(
    capability: 'definition' | 'references' | 'typeDefinition' | 'implementation' | 'codeAction',
  ): boolean;
  clearWaiters(): void;
}

export function createCapabilitiesTracker(isDisposed: () => boolean): LspCapabilitiesTracker {
  const completionTriggerChars = new Set<string>();
  const capabilityWaiters = new Set<() => void>();
  let initializedAtMs = 0;

  const tracker: LspCapabilitiesTracker = {
    supportsPullDiagnostics: false,
    supportsDocumentSymbols: false,
    supportsDocumentColor: false,
    supportsHover: false,
    supportsDefinition: false,
    supportsReferences: false,
    supportsTypeDefinition: false,
    supportsImplementation: false,
    supportsDocumentHighlight: false,
    supportsCompletion: false,
    supportsCompletionResolve: false,
    supportsSignatureHelp: false,
    supportsCodeAction: false,
    supportsDocumentFormatting: false,
    supportsCodeActionResolve: false,
    supportsExecuteCommand: false,
    supportsRename: false,
    supportsPrepareRename: false,
    serverHasStaticCapabilities: false,
    serverHasStaticNavCapabilities: false,
    completionTriggerChars,

    recordTriggerCharacters(raw: unknown) {
      if (!Array.isArray(raw)) return;
      for (const ch of raw) {
        if (typeof ch === 'string' && ch.length === 1) {
          completionTriggerChars.add(ch);
        }
      }
    },

    applyInitializeCapabilities(capabilities?: ServerCapabilities) {
      tracker.supportsPullDiagnostics = Boolean(capabilities?.diagnosticProvider);
      tracker.supportsDocumentSymbols = Boolean(capabilities?.documentSymbolProvider);
      tracker.supportsDocumentColor = Boolean(capabilities?.colorProvider);
      tracker.supportsHover = Boolean(capabilities?.hoverProvider);
      tracker.supportsDefinition = Boolean(capabilities?.definitionProvider);
      tracker.supportsReferences = Boolean(capabilities?.referencesProvider);
      tracker.supportsTypeDefinition = Boolean(capabilities?.typeDefinitionProvider);
      tracker.supportsImplementation = Boolean(capabilities?.implementationProvider);
      tracker.supportsDocumentHighlight = Boolean(capabilities?.documentHighlightProvider);
      const completionCap = capabilities?.completionProvider;
      tracker.supportsCompletion = Boolean(completionCap);
      tracker.supportsCompletionResolve = Boolean(
        typeof completionCap === 'object' &&
        completionCap !== null &&
        completionCap.resolveProvider,
      );
      if (typeof completionCap === 'object' && completionCap !== null) {
        tracker.recordTriggerCharacters(completionCap.triggerCharacters);
      }
      tracker.supportsSignatureHelp = Boolean(capabilities?.signatureHelpProvider);
      const codeActionCap = capabilities?.codeActionProvider;
      tracker.supportsCodeAction = Boolean(codeActionCap);
      tracker.supportsDocumentFormatting = Boolean(capabilities?.documentFormattingProvider);
      tracker.supportsCodeActionResolve = Boolean(
        typeof codeActionCap === 'object' &&
        codeActionCap !== null &&
        codeActionCap.resolveProvider,
      );
      tracker.supportsExecuteCommand = Boolean(capabilities?.executeCommandProvider);
      const renameCap = capabilities?.renameProvider;
      tracker.supportsRename = Boolean(renameCap);
      tracker.supportsPrepareRename = Boolean(
        typeof renameCap === 'object' && renameCap !== null && renameCap.prepareProvider,
      );
      // Servers like @tailwindcss/language-server omit completionProvider on initialize
      // (even if codeActionProvider is static) and dynamically register completion/hover/colorProvider after warmup.
      tracker.serverHasStaticCapabilities = tracker.supportsCompletion;
      tracker.serverHasStaticNavCapabilities =
        tracker.supportsCompletion ||
        Boolean(capabilities?.definitionProvider) ||
        Boolean(capabilities?.referencesProvider);
      initializedAtMs = Date.now();
    },

    notifyCapabilityChange() {
      for (const wake of [...capabilityWaiters]) wake();
    },

    async waitForDynamicCapability(
      isReady: () => boolean,
      timeoutMs: number,
      signal?: AbortSignal,
    ): Promise<boolean> {
      if (isReady()) return true;
      if (isDisposed() || signal?.aborted) return false;
      if (tracker.serverHasStaticCapabilities) return false;
      if (initializedAtMs > 0 && Date.now() - initializedAtMs > DYNAMIC_CAPABILITY_WARMUP_MS) {
        return false;
      }
      const waitMs = Math.max(
        100,
        Math.min(Math.floor(timeoutMs * 0.75), DYNAMIC_CAPABILITY_WAIT_MS),
      );
      return new Promise<boolean>((resolveWait) => {
        const cleanup = () => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
          capabilityWaiters.delete(onCapabilityChange);
        };
        const onCapabilityChange = () => {
          if (isReady() || isDisposed()) {
            cleanup();
            resolveWait(!isDisposed() && isReady());
          }
        };
        const onAbort = () => {
          cleanup();
          resolveWait(false);
        };
        const timer = setTimeout(() => {
          cleanup();
          resolveWait(!isDisposed() && isReady());
        }, waitMs);
        timer.unref?.();
        capabilityWaiters.add(onCapabilityChange);
        signal?.addEventListener('abort', onAbort, { once: true });
      });
    },

    supportsCapability(capability) {
      if (capability === 'definition') return tracker.supportsDefinition;
      if (capability === 'references') return tracker.supportsReferences;
      if (capability === 'typeDefinition') return tracker.supportsTypeDefinition;
      if (capability === 'implementation') return tracker.supportsImplementation;
      if (capability === 'codeAction') return tracker.supportsCodeAction;
      return false;
    },

    clearWaiters() {
      tracker.notifyCapabilityChange();
      capabilityWaiters.clear();
    },
  };

  return tracker;
}

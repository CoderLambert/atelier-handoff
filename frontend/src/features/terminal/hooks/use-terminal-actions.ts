/**
 * @file 终端工作区的创建、分屏、自定义插件终端与关闭动作 Hook。
 * @implementation 协调服务端 create/close 变更、分屏布局树更新与自动创建状态机反馈，保持 use-terminal-workspace 精简。
 * @updated 2026-12-26T06:46:00-08:00
 */
import type { MutableRefObject } from 'react';
import type { TerminalRecord } from '@shared/terminal';
import type { TerminalProfile } from '@shared/terminal/profiles';
import { forgetTerminalClient } from '../terminal-client';
import {
  getActiveTerminalId,
  removeTerminalFromLayout,
  selectTerminal,
  terminalAutoCreateReducer,
  type TerminalAutoCreateState,
  type TerminalSplitOrientation,
} from '../terminal-ui-state';
import type {
  SplitTarget,
  TerminalLaunchIntent,
  TerminalScope,
} from './terminal-workspace-helpers';

export interface UseTerminalActionsParams {
  readonly scope: TerminalScope;
  readonly runtimeId?: string;
  readonly autoScopeKey: string | null;
  readonly records: readonly TerminalRecord[];
  readonly selected?: TerminalRecord;
  readonly profiles: readonly TerminalProfile[];
  readonly defaultProfileId?: string;
  readonly supported: boolean;
  readonly perSessionLimit: number;
  readonly hasListData: boolean;
  readonly pendingRef: MutableRefObject<boolean>;
  readonly mountedRef: MutableRefObject<boolean>;
  readonly autoCreateStateRef: MutableRefObject<TerminalAutoCreateState>;
  readonly createMutateAsync: (input: {
    readonly sessionId: string;
    readonly request: {
      readonly runtimeId: string;
      readonly terminalId: string;
      readonly projectId: string;
      readonly expectedWorkspaceId: string | null;
      readonly title?: string;
      readonly cwdRelative?: string;
      readonly ownerPluginId?: string;
      readonly cols: number;
      readonly rows: number;
    };
  }) => Promise<TerminalRecord>;
  readonly closeMutateAsync: (terminal: TerminalRecord) => Promise<{ readonly state: string }>;
  readonly execute: (
    intent: TerminalLaunchIntent,
    trackAutoScopeKey?: string,
    splitTarget?: SplitTarget,
  ) => Promise<void>;
  readonly onRequestFocus: () => void;
}

export function useTerminalActions(params: UseTerminalActionsParams) {
  const {
    scope,
    runtimeId,
    autoScopeKey,
    records,
    selected,
    profiles,
    defaultProfileId,
    supported,
    perSessionLimit,
    hasListData,
    pendingRef,
    mountedRef,
    autoCreateStateRef,
    createMutateAsync,
    closeMutateAsync,
    execute,
    onRequestFocus,
  } = params;

  const createCustomTerminal = async (options: {
    readonly title?: string;
    readonly cwdRelative?: string;
    readonly ownerPluginId: string;
    readonly focus?: boolean;
  }): Promise<TerminalRecord> => {
    if (!runtimeId || !supported || !scope.canCreate) {
      throw new Error('TERMINAL_UNAVAILABLE');
    }
    const terminal = await createMutateAsync({
      sessionId: scope.sessionId,
      request: {
        runtimeId,
        terminalId: crypto.randomUUID(),
        projectId: scope.projectId,
        expectedWorkspaceId: scope.expectedWorkspaceId,
        ...(options.title ? { title: options.title } : {}),
        ...(options.cwdRelative ? { cwdRelative: options.cwdRelative } : {}),
        ownerPluginId: options.ownerPluginId,
        cols: 80,
        rows: 24,
      },
    });
    selectTerminal(runtimeId, scope.sessionId, terminal.terminalId);
    if (mountedRef.current && options.focus !== false) onRequestFocus();
    return terminal;
  };

  const newTerminal = (profileId?: string) => {
    if (!runtimeId || !supported || !hasListData || !scope.canCreate || pendingRef.current) return;
    if (autoScopeKey) {
      autoCreateStateRef.current = terminalAutoCreateReducer(autoCreateStateRef.current, {
        type: 'manual-create',
        scopeKey: autoScopeKey,
      });
    }
    const resolvedProfileId = profileId ?? defaultProfileId;
    void execute({
      ...scope,
      runtimeId,
      terminalId: crypto.randomUUID(),
      ...(resolvedProfileId ? { profileId: resolvedProfileId } : {}),
    });
  };

  const splitTerminal = (
    orientation: TerminalSplitOrientation,
    anchorTerminalId?: string,
    profileId?: string,
  ) => {
    if (
      !runtimeId ||
      !supported ||
      !hasListData ||
      !scope.canCreate ||
      pendingRef.current ||
      records.length >= perSessionLimit
    ) {
      return;
    }
    const anchorId = anchorTerminalId ?? selected?.terminalId;
    if (!anchorId) {
      newTerminal(profileId);
      return;
    }
    if (autoScopeKey) {
      autoCreateStateRef.current = terminalAutoCreateReducer(autoCreateStateRef.current, {
        type: 'manual-create',
        scopeKey: autoScopeKey,
      });
    }
    const anchorRecord = records.find((item) => item.terminalId === anchorId) ?? selected;
    const anchorProfileId = anchorRecord?.shellName
      ? profiles.find((profile) => profile.shellName === anchorRecord.shellName)?.id
      : undefined;
    const resolvedProfileId = profileId ?? anchorProfileId ?? defaultProfileId;
    void execute(
      {
        ...scope,
        runtimeId,
        terminalId: crypto.randomUUID(),
        ...(resolvedProfileId ? { profileId: resolvedProfileId } : {}),
      },
      undefined,
      { anchorTerminalId: anchorId, orientation },
    );
  };

  const end = async (terminal: TerminalRecord) => {
    const closingLast =
      records.length <= 1 || records.every((item) => item.terminalId === terminal.terminalId);
    if (closingLast && autoScopeKey) {
      autoCreateStateRef.current = terminalAutoCreateReducer(autoCreateStateRef.current, {
        type: 'dismiss-empty',
        scopeKey: autoScopeKey,
      });
    }
    try {
      const result = await closeMutateAsync(terminal);
      if (result.state === 'closed') {
        const wasActive =
          getActiveTerminalId(terminal.runtimeId, terminal.sessionId) === terminal.terminalId;
        forgetTerminalClient(terminal);
        removeTerminalFromLayout(terminal.runtimeId, terminal.sessionId, terminal.terminalId);
        if (wasActive && !closingLast && mountedRef.current) {
          onRequestFocus();
        }
      }
      return result;
    } catch (error) {
      if (closingLast && autoScopeKey) {
        autoCreateStateRef.current = terminalAutoCreateReducer(autoCreateStateRef.current, {
          type: 'manual-create',
          scopeKey: autoScopeKey,
        });
      }
      throw error;
    }
  };

  return { createCustomTerminal, newTerminal, splitTerminal, end };
}

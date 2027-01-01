/**
 * @file 管理工作台 SQLite 数据和运行事件。
 * @implementation 授权变化仅在事务提交后通知。启动升级前备份旧库，持有 Drizzle 仓储共享的连接及事件事务，外层提交前同步时间线变化，提交后通知，按注册表升级架构并提供原生会话绑定与委派仓储；文档表、事件与配置读写全部委托 Drizzle 仓储，运行中断恢复和未确认委派在单事务内完成。
 * @updated 2027-01-01T13:14:00+08:00
 */
import { mkdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import {
  LATEST_SCHEMA_VERSION,
  openWorkbenchDatabase,
  preservePreUpgradeDatabase,
  type LegacyDatabase,
  type SchemaMigration,
  type WorkbenchRepositories,
} from './db/connection.js';
import { recoverInterruptedRuntime } from './modules/runs/recovery.js';
import { subagentSchema, type Subagent } from '../shared/run/subagents.js';
import { EventEmitter } from 'node:events';
import {
  AppError,
  now,
  type Table,
  type Tables,
  type RunEvent,
  type AppConfig,
} from '../shared/types.js';

export { LATEST_SCHEMA_VERSION, type WorkbenchRepositories };
export class Store {
  /** The app holds the data-owner lease before opening its runtime store. */
  static async openRuntime(directory: string, onMigration?: (records: number) => void) {
    await preservePreUpgradeDatabase(directory);
    return new Store(directory, onMigration);
  }
  readonly db: LegacyDatabase;
  readonly readTransaction: <T>(work: () => T) => T;
  private readonly flushTranscriptChanges: ReturnType<
    typeof openWorkbenchDatabase
  >['flushTranscriptChanges'];
  private readonly writeTransaction: <T>(work: () => T) => T;
  readonly assertForeignKeyIntegrity: () => void;
  readonly repos: WorkbenchRepositories;
  get interop() {
    return this.repos.interop;
  }
  get gitWorktrees() {
    return this.repos.gitWorktrees;
  }
  get gitCommitOperations() {
    return this.repos.gitCommitOperations;
  }
  get sessionSnapshots() {
    return this.repos.sessionSnapshots;
  }
  get sessionEvents() {
    return this.repos.sessionEvents;
  }
  get runReceipts() {
    return this.repos.runReceipts;
  }
  get workspaceLayout() {
    return this.repos.workspaceLayout;
  }
  get shortcutPreferences() {
    return this.repos.shortcutPreferences;
  }
  get quickActionPreferences() {
    return this.repos.quickActionPreferences;
  }
  get gitMultiCommitPreferences() {
    return this.repos.gitMultiCommitPreferences;
  }
  get skillInheritance() {
    return this.repos.skillInheritance;
  }
  get skillToolBindings() {
    return this.repos.skillToolBindings;
  }
  get githubPublicAuth() {
    return this.repos.githubPublicAuth;
  }
  get schedules() {
    return this.repos.schedules;
  }
  get channels() {
    return this.repos.channels;
  }
  get sideChats() {
    return this.repos.sideChats;
  }
  get projectSessionRefs() {
    return this.repos.projectSessionRefs;
  }
  get tickets() {
    return this.repos.tickets;
  }
  get plugins() {
    return this.repos.plugins;
  }
  readonly events = new EventEmitter();
  private pendingEvents: RunEvent[] | undefined;
  constructor(
    readonly directory: string,
    onMigration?: (records: number) => void,
  ) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    chmodSync(directory, 0o700);
    const connection = openWorkbenchDatabase(join(directory, 'atelier.sqlite'), onMigration);
    this.db = connection.db;
    this.readTransaction = connection.readTransaction;
    this.writeTransaction = connection.writeTransaction;
    this.flushTranscriptChanges = connection.flushTranscriptChanges;
    this.assertForeignKeyIntegrity = connection.assertForeignKeyIntegrity;
    this.repos = connection.repos;
    try {
      this.initialize(
        connection.migrations,
        connection.configurePragmas,
        connection.readUserVersion,
      );
    } catch (error) {
      this.db.close();
      throw error;
    }
  }
  private initialize(
    migrations: readonly SchemaMigration[],
    configurePragmas: () => void,
    readUserVersion: () => number,
  ): void {
    configurePragmas();
    let version = readUserVersion();
    if (version > LATEST_SCHEMA_VERSION)
      throw new Error('Database schema is newer than this application.');
    for (const migration of migrations) {
      if (version < migration.version) {
        this.transaction(() => {
          migration.apply();
          const after = readUserVersion();
          if (after !== migration.version) {
            throw new Error(
              `Database migration v${migration.version} did not advance PRAGMA user_version (got ${after}).`,
            );
          }
        });
        version = migration.version;
      }
    }
    const finalVersion = readUserVersion();
    if (finalVersion !== LATEST_SCHEMA_VERSION) {
      throw new Error(
        `Database schema version mismatch after initialization: expected ${LATEST_SCHEMA_VERSION}, got ${finalVersion}.`,
      );
    }
    this.events.setMaxListeners(100);
  }
  transaction<T>(work: () => T): T {
    const previous = this.pendingEvents;
    const pending: RunEvent[] = [];
    this.pendingEvents = pending;
    let result: T;
    let changed: readonly string[] = [];
    let revoked: readonly string[] = [];
    try {
      result = this.writeTransaction(() => {
        const value = work();
        if (!previous) ({ changed, revoked } = this.flushTranscriptChanges());
        return value;
      });
    } catch (error) {
      this.pendingEvents = previous;
      throw error;
    }
    this.pendingEvents = previous;
    if (previous) for (const event of pending) previous.push(event);
    else {
      for (const sessionId of revoked)
        this.events.emit('ephemeral', {
          type: 'transcript.authorization-changed',
          payload: { sessionId },
        });
      for (const event of pending) this.events.emit('event', event);
      if (changed.length) {
        const notified = new Set(pending.map((event) => event.sessionId));
        for (const sessionId of changed) {
          if (!notified.has(sessionId))
            this.events.emit('ephemeral', { type: 'transcript.changed', payload: { sessionId } });
        }
      }
    }
    return result;
  }
  get<K extends Table>(table: K, id: string): Tables[K] {
    if (table === 'sessions' && this.repos.sessionDeletion.contains(id))
      throw new AppError('NOT_FOUND', '记录不存在或已删除。', 404);
    const record = this.repos.documents.get(table, id);
    if (
      'sessionId' in record &&
      typeof record.sessionId === 'string' &&
      this.repos.sessionDeletion.contains(record.sessionId)
    )
      throw new AppError('NOT_FOUND', '记录不存在或已删除。', 404);
    return record;
  }
  list<K extends Table>(table: K): Tables[K][] {
    const rows = this.repos.documents.list(table);
    const pending = new Set(this.repos.sessionDeletion.pendingSessionIds());
    if (!pending.size) return rows;
    return rows.filter(
      (record) =>
        !pending.has(
          table === 'sessions'
            ? record.id
            : 'sessionId' in record && typeof record.sessionId === 'string'
              ? record.sessionId
              : '',
        ),
    );
  }
  put<K extends Table>(table: K, value: Tables[K]): Tables[K] {
    const id = table === 'sessions' ? value.id : 'sessionId' in value ? value.sessionId : undefined;
    if (typeof id === 'string' && this.repos.sessionDeletion.contains(id))
      throw new AppError('SESSION_DELETING', '会话正在删除或已删除。', 409);
    const write = () => this.repos.documents.put(table, value);
    return this.pendingEvents ? write() : this.transaction(write);
  }
  update<K extends Table>(table: K, id: string, changes: Partial<Tables[K]>): Tables[K] {
    return this.put(table, { ...this.get(table, id), ...changes, id });
  }
  delete(table: Table, id: string): void {
    const remove = () => this.repos.documents.delete(table, id);
    if (this.pendingEvents) remove();
    else this.transaction(remove);
  }
  cursor(): number {
    return this.repos.sessionEvents.cursor();
  }
  event(
    runId: string,
    sessionId: string,
    type: string,
    payload: Record<string, unknown> = {},
  ): RunEvent {
    if (sessionId && this.repos.sessionDeletion.contains(sessionId))
      throw new AppError('SESSION_DELETING', '会话正在删除或已删除。', 409);
    const event = this.repos.sessionEvents.append(runId, sessionId, type, now(), payload);
    if (this.pendingEvents) this.pendingEvents.push(event);
    else this.events.emit('event', event);
    return event;
  }
  since(cursor: number, limit = 1000): RunEvent[] {
    return this.repos.sessionEvents.since(cursor, limit);
  }
  history(sessionId: string): RunEvent[] {
    return this.repos.sessionEvents.history(sessionId);
  }
  runHistory(runId: string): { events: RunEvent[]; eventCount: number } {
    return this.repos.sessionEvents.runHistory(runId);
  }
  config(): AppConfig {
    return this.repos.appConfig.get();
  }
  setConfig(config: AppConfig): void {
    this.repos.appConfig.set(config);
  }
  startSubagent(value: Subagent): void {
    const parsed = subagentSchema.parse(value);
    if (parsed.status !== 'running' || parsed.endedAt !== null)
      throw new AppError('INVALID_SUBAGENT_STATE', '子任务必须以运行中状态开始。', 409);
    this.transaction(() => {
      if (this.repos.subagents.start(parsed))
        this.event(parsed.runId, parsed.sessionId, 'subagent.started', { subagent: parsed });
    });
  }
  finishSubagent(
    id: string,
    runId: string,
    status: Exclude<Subagent['status'], 'running'>,
    summary: string | null,
  ): void {
    const terminal = subagentSchema.shape.status.exclude(['running']).parse(status);
    const result = subagentSchema.shape.summary.parse(summary);
    this.transaction(() => {
      const subagent = this.repos.subagents.finish(id, runId, terminal, result, now());
      if (subagent)
        this.event(subagent.runId, subagent.sessionId, 'subagent.finished', { subagent });
    });
  }
  recover(): void {
    this.transaction(() => {
      this.interop.recoverInterrupted();
      recoverInterruptedRuntime(this);
    });
  }
  close(): void {
    this.db.close();
  }
}

/**
 * @file 提供外部消息通道绑定与会话路由的 SQLite 仓储实现。
 * @implementation 通过 Drizzle 操作 channel_bindings 与 channel_sessions，支持按通道查询、幂等绑定、解绑和会话映射更新。
 * @updated 2026-12-02T22:25:00-06:00
 */
import { and, asc, desc, eq, or } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  channelAssistantProjectId,
  channelIdSchema,
  channelSessionMappingSchema,
  type ChannelBinding,
  type ChannelId,
  type ChannelSessionMapping,
} from '../../../shared/channels.js';
import { channelBindings, channelSessions } from '../schema/channels.js';
import { settings } from '../schema/settings.js';

const mobileApprovalKey = (bindingId: string) => `channel-mobile-approval:${bindingId}`;
const effortKey = (bindingId: string) => `channel-effort:${bindingId}`;
const mirrorDesktopKey = (bindingId: string) => `channel-mirror-desktop:${bindingId}`;

function readSessionMapping(row: typeof channelSessions.$inferSelect): ChannelSessionMapping {
  return channelSessionMappingSchema.parse(
    row.targetKind === 'assistant' ? { ...row, projectId: null, workspacePath: '' } : row,
  );
}

export function channelRepository(orm: BetterSQLite3Database) {
  return {
    telegramSetting(key: string) {
      return orm
        .select({ value: settings.value })
        .from(settings)
        .where(eq(settings.key, `telegram-transport:${key}`))
        .get()?.value;
    },

    putTelegramSetting(key: string, value: string) {
      const storedKey = `telegram-transport:${key}`;
      orm
        .insert(settings)
        .values({ key: storedKey, value })
        .onConflictDoUpdate({ target: settings.key, set: { value } })
        .run();
    },

    mobileApprovalRevision(bindingId: string): string | undefined {
      return orm
        .select({ revision: settings.value })
        .from(settings)
        .where(eq(settings.key, mobileApprovalKey(bindingId)))
        .get()?.revision;
    },

    setMobileApprovalRevision(bindingId: string, revision?: string): void {
      const key = mobileApprovalKey(bindingId);
      if (revision === undefined) {
        orm.delete(settings).where(eq(settings.key, key)).run();
      } else {
        orm
          .insert(settings)
          .values({ key, value: revision })
          .onConflictDoUpdate({ target: settings.key, set: { value: revision } })
          .run();
      }
    },

    channelEffort(bindingId: string): 'low' | 'medium' | 'high' | 'max' | null {
      const value = orm
        .select({ value: settings.value })
        .from(settings)
        .where(eq(settings.key, effortKey(bindingId)))
        .get()?.value;
      return value === 'low' || value === 'medium' || value === 'high' || value === 'max'
        ? value
        : null;
    },

    setChannelEffort(bindingId: string, effort: 'low' | 'medium' | 'high' | 'max' | null): void {
      const key = effortKey(bindingId);
      if (!effort) {
        orm.delete(settings).where(eq(settings.key, key)).run();
      } else {
        orm
          .insert(settings)
          .values({ key, value: effort })
          .onConflictDoUpdate({ target: settings.key, set: { value: effort } })
          .run();
      }
    },

    mirrorDesktopReplies(bindingId: string): boolean {
      const value = orm
        .select({ value: settings.value })
        .from(settings)
        .where(eq(settings.key, mirrorDesktopKey(bindingId)))
        .get()?.value;
      return value === undefined ? true : value === '1';
    },

    setMirrorDesktopReplies(bindingId: string, enabled: boolean): void {
      const key = mirrorDesktopKey(bindingId);
      orm
        .insert(settings)
        .values({ key, value: enabled ? '1' : '0' })
        .onConflictDoUpdate({ target: settings.key, set: { value: enabled ? '1' : '0' } })
        .run();
    },

    listBindings(channel?: ChannelId): ChannelBinding[] {
      const rows = channel
        ? orm
            .select()
            .from(channelBindings)
            .where(eq(channelBindings.channel, channel))
            .orderBy(desc(channelBindings.createdAt))
            .all()
        : orm.select().from(channelBindings).orderBy(desc(channelBindings.createdAt)).all();
      return rows.map((row) => ({
        id: row.id,
        channel: row.channel as ChannelId,
        chatId: row.chatId,
        label: row.label,
        username: row.username ?? null,
        createdAt: row.createdAt,
      }));
    },

    findBinding(channel: ChannelId, chatId: string): ChannelBinding | undefined {
      const row = orm
        .select()
        .from(channelBindings)
        .where(and(eq(channelBindings.channel, channel), eq(channelBindings.chatId, chatId)))
        .get();
      if (!row) return undefined;
      return {
        id: row.id,
        channel: row.channel as ChannelId,
        chatId: row.chatId,
        label: row.label,
        username: row.username ?? null,
        createdAt: row.createdAt,
      };
    },

    upsertBinding(binding: ChannelBinding): ChannelBinding {
      orm
        .insert(channelBindings)
        .values({
          id: binding.id,
          channel: binding.channel,
          chatId: binding.chatId,
          label: binding.label,
          username: binding.username,
          createdAt: binding.createdAt,
        })
        .onConflictDoUpdate({
          target: [channelBindings.channel, channelBindings.chatId],
          set: {
            label: binding.label,
            username: binding.username,
          },
        })
        .run();
      return this.findBinding(binding.channel, binding.chatId) ?? binding;
    },

    deleteBinding(channel: ChannelId, chatId: string): boolean {
      const result = orm
        .delete(channelBindings)
        .where(and(eq(channelBindings.channel, channel), eq(channelBindings.chatId, chatId)))
        .run();
      return result.changes > 0;
    },

    getSession(channel: ChannelId, chatId: string): ChannelSessionMapping | undefined {
      const row = orm
        .select()
        .from(channelSessions)
        .where(and(eq(channelSessions.channel, channel), eq(channelSessions.chatId, chatId)))
        .get();
      return row && readSessionMapping(row);
    },

    listSessions(channel: ChannelId): ChannelSessionMapping[] {
      return orm
        .select()
        .from(channelSessions)
        .where(eq(channelSessions.channel, channel))
        .all()
        .map((row) => readSessionMapping(row));
    },

    listDeletionReferences(sessionId: string) {
      return orm
        .select({
          channel: channelSessions.channel,
          chatId: channelSessions.chatId,
          atelierSessionId: channelSessions.atelierSessionId,
          targetKind: channelSessions.targetKind,
          routeRevision: channelSessions.routeRevision,
          assistantSessionId: channelSessions.assistantSessionId,
          bindingId: channelBindings.id,
        })
        .from(channelSessions)
        .leftJoin(
          channelBindings,
          and(
            eq(channelBindings.channel, channelSessions.channel),
            eq(channelBindings.chatId, channelSessions.chatId),
          ),
        )
        .where(
          or(
            eq(channelSessions.atelierSessionId, sessionId),
            eq(channelSessions.assistantSessionId, sessionId),
          ),
        )
        .orderBy(asc(channelSessions.channel), asc(channelSessions.chatId))
        .all()
        .map((row) => ({ ...row, channel: channelIdSchema.parse(row.channel) }));
    },

    detachDeletedTarget(input: {
      channel: ChannelId;
      chatId: string;
      sessionId: string;
      expectedRevision: string;
      routeRevision: string;
      replacement?: string;
      clearAssistant: boolean;
      updatedAt: string;
    }): boolean {
      const {
        channel,
        chatId,
        sessionId,
        expectedRevision,
        routeRevision,
        replacement,
        clearAssistant,
        updatedAt,
      } = input;
      return (
        orm
          .update(channelSessions)
          .set({
            routeRevision,
            updatedAt,
            ...(replacement !== undefined ? { atelierSessionId: replacement } : {}),
            ...(clearAssistant ? { assistantSessionId: null } : {}),
          })
          .where(
            and(
              eq(channelSessions.channel, channel),
              eq(channelSessions.chatId, chatId),
              eq(channelSessions.routeRevision, expectedRevision),
              replacement !== undefined
                ? eq(channelSessions.atelierSessionId, sessionId)
                : undefined,
              clearAssistant ? eq(channelSessions.assistantSessionId, sessionId) : undefined,
            ),
          )
          .run().changes > 0
      );
    },

    upsertSession(mapping: ChannelSessionMapping): ChannelSessionMapping {
      const { channel, chatId, ...fields } = mapping;
      const target = { ...fields, projectId: mapping.projectId ?? channelAssistantProjectId };
      orm
        .insert(channelSessions)
        .values({ channel, chatId, ...target })
        .onConflictDoUpdate({
          target: [channelSessions.channel, channelSessions.chatId],
          set: target,
        })
        .run();
      return mapping;
    },

    deleteSession(channel: ChannelId, chatId: string): boolean {
      const result = orm
        .delete(channelSessions)
        .where(and(eq(channelSessions.channel, channel), eq(channelSessions.chatId, chatId)))
        .run();
      return result.changes > 0;
    },
  };
}

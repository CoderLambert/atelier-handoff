/**
 * @file 保存通道 Token 并迁移旧版 Electron 密文。
 * @implementation 钥匙环是新凭证的唯一写入位置。串行化读取、写入与删除，迁移成功后移除对应旧密文。
 * @updated 2026-11-29T01:52:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { ChannelId } from '#shared/channels/channels.js';
import type { CredentialStore } from '../credential-types.mjs';
import { settleForQueue } from '#shared/utils/async.js';

const legacyFile = z.object({
  formatVersion: z.literal(1),
  secrets: z.record(z.string(), z.string()),
});

export class ChannelSecretStore {
  private readonly legacyPath: string;
  private pending: Promise<unknown> = Promise.resolve();

  constructor(
    profileDir: string,
    private readonly credentials: CredentialStore,
    private readonly decryptLegacy: (ciphertext: Buffer) => Promise<string>,
  ) {
    this.legacyPath = join(profileDir, 'channel-secrets.json');
  }

  private async readLegacy(): Promise<z.infer<typeof legacyFile> | null> {
    try {
      return legacyFile.parse(JSON.parse(await readFile(this.legacyPath, 'utf8')));
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
      throw error;
    }
  }

  private async removeLegacy(channel: ChannelId): Promise<void> {
    const payload = await this.readLegacy();
    if (!payload || !Object.hasOwn(payload.secrets, channel)) return;
    delete payload.secrets[channel];
    if (!Object.keys(payload.secrets).length) {
      await rm(this.legacyPath, { force: true });
      return;
    }
    const temporary = `${this.legacyPath}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, JSON.stringify(payload), { mode: 0o600, flag: 'wx' });
      await rename(temporary, this.legacyPath);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const next = this.pending.then(work, work);
    this.pending = settleForQueue(next);
    return next;
  }

  getToken(channel: ChannelId): Promise<string | null> {
    return this.serialize(async () => {
      const stored = await this.credentials.read(channel);
      if (stored) return stored;
      const encoded = (await this.readLegacy())?.secrets[channel];
      if (!encoded) return null;
      const token = (await this.decryptLegacy(Buffer.from(encoded, 'base64'))).trim();
      if (!token) return null;
      await this.credentials.write(channel, token);
      await this.removeLegacy(channel);
      return token;
    });
  }

  setToken(channel: ChannelId, token: string): Promise<void> {
    return this.serialize(async () => {
      const trimmed = token.trim();
      if (!trimmed) throw new Error('Empty channel credential.');
      await this.credentials.write(channel, trimmed);
      await this.removeLegacy(channel);
    });
  }

  deleteToken(channel: ChannelId): Promise<void> {
    return this.serialize(async () => {
      await this.removeLegacy(channel);
      await this.credentials.delete(channel);
    });
  }
}

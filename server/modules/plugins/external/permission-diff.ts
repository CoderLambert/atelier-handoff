/**
 * @file Computes the permissions an external plugin installation adds.
 * @implementation Compares preview requests against the persisted approval for the existing installation.
 * @updated 2027-01-01T03:11:25+08:00
 */
import type { ExternalPluginPermission } from '#shared/plugins/index.js';
import type { InstalledExternalPluginRecord } from '../types.js';

export function diffAddedPermissions(
  requested: readonly ExternalPluginPermission[],
  existing?: InstalledExternalPluginRecord,
): ExternalPluginPermission[] {
  if (!existing) return [...requested];
  const granted = new Set(existing.grantedPermissions);
  return requested.filter((perm) => !granted.has(perm));
}

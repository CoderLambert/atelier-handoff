/**
 * @file Reviewed official Orca binary document editors.
 * @implementation Binds file associations to a fixed source, revision and sandboxed installation.
 * @updated 2027-01-01T16:51:18+08:00
 */
import type { InstalledExternalPlugin } from './external-manifest.js';

const initialCommit = '7052077d75e572688be3c7bc3d1e6826f88fc3ed';
const orcaEditors = [
  {
    kind: 'sqlite-browser',
    name: 'SQLite Browser',
    version: '2.0.1',
    commit: initialCommit,
    extensions: ['.db', '.sqlite', '.sqlite3', '.db3'],
    readOnly: true,
  },
  {
    kind: 'image-markup',
    name: 'Image Markup',
    version: '2.0.1',
    commit: initialCommit,
    extensions: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif'],
    readOnly: false,
  },
  {
    kind: 'spreadsheet',
    name: 'Spreadsheet',
    version: '2.0.3',
    commit: '6f10c477cc25689f9d213a7343dc39a3f036bd30',
    extensions: ['.xlsx', '.xlsm', '.xlsb', '.xls', '.ods'],
    readOnly: false,
  },
] as const;

export type OrcaEditorKind = (typeof orcaEditors)[number]['kind'];
export const reviewedOrcaEditors = orcaEditors.map((editor) => ({
  ...editor,
  pluginId: 'orca-converted.official-' + editor.kind,
  url: 'https://github.com/stablyai/orca-plugins/tree/' + editor.commit + '/plugins/' + editor.kind,
}));

export function reviewedOrcaEditor(
  record: Pick<
    InstalledExternalPlugin,
    'id' | 'source' | 'trustLevel' | 'manifest' | 'grantedPermissions'
  >,
) {
  const { source, manifest } = record;
  if (
    source.kind !== 'github' ||
    !source.orca ||
    source.owner !== 'stablyai' ||
    source.repo !== 'orca-plugins' ||
    record.trustLevel !== 'sandboxed' ||
    manifest.trustLevel !== 'sandboxed' ||
    manifest.permissions.length ||
    record.grantedPermissions.length ||
    manifest.serverEntry ||
    manifest.uiBundle ||
    manifest.uiEntry !== 'editor/index.html' ||
    manifest.id !== record.id
  )
    return undefined;
  return reviewedOrcaEditors.find(
    (editor) =>
      editor.pluginId === record.id &&
      source.commitSha === editor.commit &&
      source.subdir === 'plugins/' + editor.kind &&
      manifest.version === editor.version &&
      manifest.contributes.orcaEditor === editor.kind,
  );
}

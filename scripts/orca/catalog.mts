/**
 * @file Defines the three local Orca adapter package manifests.
 * @implementation Derives manifest contributions and build labels from the same fixed sample metadata.
 * @updated 2027-01-01T03:05:03+08:00
 */
import { orcaAgentTools } from '#shared/plugins/orca-tools.js';
import { orcaPackages } from '#shared/plugins/orca-catalog.js';
import { permissionsFor } from './sdk/policy.js';
export type Sample = (typeof orcaPackages)[number];
export function manifest(sample: Sample) {
  const { id, name, version, icon, description, zh, order } = sample;
  const permissions = permissionsFor(sample);
  return {
    id,
    name,
    version,
    description,
    icon,
    permissions,
    apiVersion: 1,
    trustLevel: 'trusted-host',
    defaultEnabled: true,
    engines: { atelier: '>=0.2.0' },
    activationEvents: [
      ...(id === 'orca.excalidraw' ? ['onStartup'] : []),
      'onSurface:panel',
      'onCommand:open',
    ],
    uiEntry: 'orca/index.html',
    uiBundle: 'dist/client/index.mjs',
    ...(!permissions.includes('backend-worker') ? {} : { serverEntry: 'worker/index.mjs' }),
    contributes: {
      workerTools: orcaAgentTools[sample.directory],
      rail: {
        group: 'workspace',
        order,
        icon,
        label: name,
      },
      surfaces: [{ id: 'panel', title: name, icon, singleton: true, supportsSplit: false }],
      commands: [{ id: 'open', title: 'Open ' + name, titleZh: '打开' + zh }],
    },
  };
}

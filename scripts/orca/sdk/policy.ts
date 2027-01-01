/**
 * @file Resolves a pinned Orca package's declared capabilities for both sides of the frame.
 * @implementation Derives the advertised host methods, allowed frame routes and manifest permissions from the shared catalog.
 * @updated 2027-01-01T02:33:55+08:00
 */
import { orcaPackages, orcaCapabilities } from '#shared/plugins/orca-catalog.js';

type Definition = (typeof orcaPackages)[number];
export function permissionsFor(definition: Definition) {
  const all = new Set<string>();
  for (const name of definition.capabilities)
    for (const permission of orcaCapabilities[name].permissions) all.add(permission);
  return [...all];
}

function methodMap(pluginId: string, channel: 'host' | 'bridge') {
  const map = new Map<string, keyof typeof orcaCapabilities>();
  for (const capability of orcaPackages.find((p) => p.id === pluginId)?.capabilities ?? [])
    for (const name of orcaCapabilities[capability][channel]) map.set(name, capability);
  return map;
}
export function hostMethodsFor(pluginId: string): readonly string[] {
  return [...methodMap(pluginId, 'host').keys()];
}
export function framePolicy(pluginId: string) {
  return {
    settings: orcaPackages.find((p) => p.id === pluginId)?.settings,
    bridge: methodMap(pluginId, 'bridge'),
    host: methodMap(pluginId, 'host'),
  };
}

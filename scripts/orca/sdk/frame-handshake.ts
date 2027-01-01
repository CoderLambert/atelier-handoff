/**
 * @file Derives the trusted frame handshake from the pinned catalog.
 * @implementation Emits only the host methods and available settings for the selected plugin.
 * @updated 2027-01-01T02:34:55+08:00
 */
import { framePolicy, hostMethodsFor } from './policy.js';
import { frameEnvironment, type FrameEnvironment } from './frame-environment.js';
export function handshakeFor(
  pluginId: string,
  current: Pick<FrameEnvironment, 'locale' | 'theme' | 'colors' | 'context'>,
) {
  return frameEnvironment.parse({
    ...current,
    methods: hostMethodsFor(pluginId),
    settings: framePolicy(pluginId).settings ?? undefined,
  });
}

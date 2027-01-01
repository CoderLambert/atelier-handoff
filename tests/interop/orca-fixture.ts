/**
 * @file Installs a reviewed Orca package and binds its compiled Worker to an isolated project.
 * @implementation Uses the ordinary installer, SQLite lifecycle, worker host and project filesystem for native and approval-path verification.
 * @updated 2027-01-01T03:08:55+08:00
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Store } from '#server/store.js';
import {
  createExternalPluginInstallerService,
  createExternalPluginWorkerHost,
  createPluginLifecycleService,
} from '#server/modules/plugins/index.js';
import { createHostServiceContainer } from '#server/modules/plugins/host-services/container.js';
import {
  createPluginHostFsAdapter,
  createPluginHostWorkspaceAdapter,
  createPluginHostCredentialsAdapter,
  createPluginHostGitAdapter,
} from '#server/runtime/plugin-host-services.js';
import type { TestContext } from 'node:test';
export async function installOrcaFixture(t: TestContext, root: string, packages: string) {
  const projectId = 'inventory';
  const path = join(root, 'workspace'),
    dataDir = join(root, 'atelier');
  await mkdir(path, { recursive: true });
  await writeFile(
    join(path, 'fixture.excalidraw'),
    JSON.stringify({
      type: 'excalidraw',
      version: 2,
      elements: [
        {
          id: 'native-proof',
          type: 'text',
          text: 'Orca scene from disk',
          x: 0,
          y: 0,
          width: 140,
          height: 24,
        },
      ],
    }),
  );
  const project = {
    id: projectId,
    path,
    name: 'Fixture',
    branch: '',
    available: true,
    createdAt: new Date().toISOString(),
  };
  const gitRoot = process.env.ATELIER_ORCA_TEST_GIT_PROJECT;
  const gitProject = gitRoot
    ? { ...project, id: 'git-fixture', name: 'Git fixture', path: gitRoot }
    : undefined;
  const projects = {
    getProject: (id: string) =>
      id === projectId ? project : id === gitProject?.id ? gitProject : undefined,
  };
  const store = new Store(dataDir);
  const deps = {
    repo: store.plugins,
    transaction: <T>(work: () => T) => store.transaction(work),
    emitEvent() {},
  };
  const pluginLifecycle = createPluginLifecycleService(deps);
  const installer = createExternalPluginInstallerService({
    ...deps,
    dataDir,
    lifecycle: pluginLifecycle,
    localAuth: { isEnvEnabled: () => true },
  });
  const credentials = createPluginHostCredentialsAdapter({
    dataDir,
    masterKey: Buffer.alloc(32, 1),
  });
  const forbidden = (): never => {
    throw new Error('Unexpected fixture write');
  };
  const bindings = {
    fs: createPluginHostFsAdapter({ projects, dataDir }),
    workspace: createPluginHostWorkspaceAdapter({ projects }),
    credentials,
    git: createPluginHostGitAdapter({
      projects,
      worktrees: {
        activeWriteSummary: () => ({ activeCount: 0, projectIds: [] }),
        writeCheckout: forbidden,
      },
    }),
  };
  const hostServices = createHostServiceContainer({ lifecycle: pluginLifecycle, bindings });
  const pluginWorkerHost = createExternalPluginWorkerHost({
    dataDir,
    lifecycle: pluginLifecycle,
    hostServices,
  });
  t.after(() => {
    pluginWorkerHost.terminateAll();
    hostServices.disposeAll();
    credentials.dispose();
    store.close();
  });
  await pluginLifecycle.updateTrustPolicy({ allowTrustedHostPlugins: true });
  async function install(directory: 'draw' | 'scripts' | 'git') {
    const source = 'local:' + join(packages, directory);
    const preview = await installer.preview(source);
    await installer.install({
      source,
      expectedDigest: preview.packageDigest,
      grantedPermissions: preview.manifest.permissions,
      confirmPermissions: true,
      confirmTrustedHost: true,
    });
  }
  await install('draw');
  return { records: store.plugins, install, pluginLifecycle, pluginWorkerHost, projectId, path };
}

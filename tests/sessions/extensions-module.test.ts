/**
 * @file 针对 server/modules/extensions 领域服务的行为单元测试。
 * @implementation 覆盖公开投影（publicExtension / publicPreviewEntries）、跨项目 MCP 权限收窄、browserPreview 筛选、GitHub 公开导入校验、MCP 变更关闭会话与外部配置解析。
 * @updated 2027-01-02T11:30:00+08:00
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createExtensionService,
  publicExtension,
  publicPreviewEntries,
  type ExtensionServiceOptions,
} from '../../server/modules/extensions/index.js';
import type { Extension } from '../../shared/types.js';
import type { SkillPublicEntry } from '../../server/infra/skills/public-extensions.js';

type SkillExtension = Extract<Extension, { kind: 'command' | 'skill' }>;

function makeSkill(overrides: Partial<SkillExtension> = {}): SkillExtension {
  return {
    id: 'skill-1',
    projectId: 'proj-a',
    kind: 'skill',
    name: 'demo-skill',
    description: 'Demo skill',
    source: 'local',
    enabled: true,
    version: 1,
    body: '# Demo\nHello world',
    supported: true,
    userInvocable: true,
    ...overrides,
  };
}

function makeMcp(overrides: Partial<Extract<Extension, { kind: 'mcp' }>> = {}): Extension {
  return {
    id: 'mcp-1',
    projectId: 'proj-a',
    kind: 'mcp',
    name: 'demo-mcp',
    description: 'Demo MCP',
    source: 'local',
    enabled: true,
    version: 1,
    transport: { type: 'http', url: 'https://example.com/mcp' },
    allowedTools: [{ name: 'read_doc', access: 'read' }],
    tools: [],
    ...overrides,
  };
}

function makeHarness(
  options: {
    list?: Extension[];
    selectionCatalog?: Extension[];
    byId?: Record<string, Extension>;
    saveResult?: (input: unknown, id?: string) => Extension;
    installedGlobal?: Extension | undefined;
    saveGlobalPublicResult?: { item: Extension; changed: boolean };
    savePublicResult?: { item: Extension; changed: boolean };
    githubLogin?: string | null;
  } = {},
) {
  const closedMcpIds: string[] = [];
  const removedIds: Array<{ projectId: string; id: string }> = [];
  let previewedCall: { projectId: string; ids: Set<string>; includeImage: boolean } | undefined;
  let savedGithubLogin: string | null | undefined;

  const extensions: ExtensionServiceOptions['extensions'] = {
    list: () => options.list ?? [],
    selectionCatalog: () => options.selectionCatalog ?? options.list ?? [],
    get: (_projectId, id) => {
      const found = options.byId?.[id];
      if (!found) throw new Error(`missing extension ${id}`);
      return found;
    },
    save: (_projectId, input, id) => {
      if (options.saveResult) return options.saveResult(input, id);
      return makeMcp({ id: id ?? 'mcp-1' });
    },
    remove: (projectId, id) => {
      removedIds.push({ projectId, id });
    },
    installedGlobalGithubVersion: () => options.installedGlobal,
    listGlobalSkills: () => [],
    saveGlobalSkill: () => makeSkill(),
    removeGlobalSkill: () => {},
    copyLegacySkill: () => ({ item: makeSkill(), changed: false }),
    saveGlobalPublic: () =>
      options.saveGlobalPublicResult ?? { item: makeSkill({ projectId: 'global' }), changed: true },
    savePublic: () => options.savePublicResult ?? { item: makeMcp(), changed: true },
    recordTest: (item) => item,
  };

  const mcpSessions: ExtensionServiceOptions['mcpSessions'] = {
    close: async (id) => {
      closedMcpIds.push(id);
    },
    preview: async (projectId, ids, includeImage) => {
      previewedCall = { projectId, ids, includeImage };
      return null;
    },
  };

  const service = createExtensionService({
    extensions,
    mcpSessions,
    getProject: (projectId) => ({ path: `/tmp/${projectId}` }),
    githubPublicAuth: {
      read: () => options.githubLogin ?? null,
      save: (login) => {
        savedGithubLogin = login;
      },
    },
  });

  return {
    service,
    closedMcpIds,
    removedIds,
    getPreviewedCall: () => previewedCall,
    getSavedGithubLogin: () => savedGithubLogin,
  };
}

describe('server/modules/extensions', () => {
  it('publicExtension strips package payload and exposes executables only for GitHub origin', () => {
    const localSkill = makeSkill({
      package: {
        digest: 'sha256:abc',
        files: [
          { path: 'SKILL.md', data: 'a' },
          { path: 'run.sh', data: 'b', executable: true },
        ],
      },
    });
    const projectedLocal = publicExtension(localSkill);
    assert.equal('package' in projectedLocal, false);
    assert.deepEqual(
      'packageManifest' in projectedLocal ? projectedLocal.packageManifest : undefined,
      {
        digest: 'sha256:abc',
        files: ['SKILL.md', 'run.sh'],
      },
    );

    const githubSkill = makeSkill({
      origin: {
        location: 'owner/repo',
        key: 'demo',
        revision: 'rev-1',
        github: { commit: 'a'.repeat(40), ref: 'main', path: 'skills/demo' },
      },
      package: {
        digest: 'sha256:def',
        files: [
          { path: 'SKILL.md', data: 'a' },
          { path: 'scripts/run.sh', data: 'b', executable: true },
        ],
      },
    });
    const projectedGithub = publicExtension(githubSkill);
    assert.deepEqual(
      'packageManifest' in projectedGithub ? projectedGithub.packageManifest : undefined,
      {
        digest: 'sha256:def',
        files: ['SKILL.md', 'scripts/run.sh'],
        executables: ['scripts/run.sh'],
      },
    );

    const mcp = makeMcp();
    assert.equal(publicExtension(mcp), mcp);
  });

  it('publicPreviewEntries converts package to packageManifest without mutating entries without package', () => {
    const entries = [
      {
        key: 'k1',
        kind: 'skill',
        name: 'With Pkg',
        description: '',
        revision: 'r1',
        package: { digest: 'd1', files: [{ path: 'SKILL.md', data: 'x' }] },
      },
      {
        key: 'k2',
        kind: 'skill',
        name: 'No Pkg',
        description: '',
        revision: 'r2',
      },
    ] as SkillPublicEntry[];

    const projected = publicPreviewEntries(entries);
    assert.equal('package' in projected[0]!, false);
    assert.deepEqual(
      'packageManifest' in projected[0]! ? projected[0]!.packageManifest : undefined,
      {
        digest: 'd1',
        files: ['SKILL.md'],
      },
    );
    assert.deepEqual(projected[1], entries[1]);
  });

  it('listPublicExtensions narrows cross-project MCP tool access to approval and derives modelInvocable for skills', () => {
    const sharedMcp = makeMcp({
      id: 'shared-mcp',
      projectId: 'proj-other',
      allowedTools: [{ name: 'search', access: 'read' }],
    });
    const ownMcp = makeMcp({
      id: 'own-mcp',
      projectId: 'proj-a',
      allowedTools: [{ name: 'search', access: 'read' }],
    });
    const skillWithoutFlag = makeSkill({
      id: 'skill-auto',
      modelInvocable: undefined,
      body: '---\ndisable-model-invocation: true\n---\nBody',
    });

    const { service } = makeHarness({
      list: [sharedMcp, ownMcp, skillWithoutFlag],
      selectionCatalog: [ownMcp],
    });

    const fullList = service.listPublicExtensions('proj-a', false);
    assert.equal(fullList.length, 3);
    assert.deepEqual(fullList[0]?.kind === 'mcp' ? fullList[0].allowedTools : [], [
      { name: 'search', access: 'approval' },
    ]);
    assert.deepEqual(fullList[1]?.kind === 'mcp' ? fullList[1].allowedTools : [], [
      { name: 'search', access: 'read' },
    ]);
    assert.equal(fullList[2]?.kind === 'skill' ? fullList[2].modelInvocable : undefined, false);

    const pickerList = service.listPublicExtensions('proj-a', true);
    assert.equal(pickerList.length, 1);
    assert.equal(pickerList[0]?.id, 'own-mcp');
  });

  it('browserPreview passes only enabled MCPs containing browser_navigate', () => {
    const browserMcp = makeMcp({
      id: 'browser-enabled',
      enabled: true,
      allowedTools: [{ name: 'browser_navigate', access: 'approval' }],
    });
    const disabledBrowserMcp = makeMcp({
      id: 'browser-disabled',
      enabled: false,
      allowedTools: [{ name: 'browser_navigate', access: 'approval' }],
    });
    const otherMcp = makeMcp({
      id: 'other-mcp',
      enabled: true,
      allowedTools: [{ name: 'read_doc', access: 'read' }],
    });

    const { service, getPreviewedCall } = makeHarness({
      list: [browserMcp, disabledBrowserMcp, otherMcp],
    });

    service.browserPreview('proj-a', true);
    const call = getPreviewedCall();
    assert.equal(call?.projectId, 'proj-a');
    assert.equal(call?.includeImage, true);
    assert.deepEqual([...(call?.ids ?? [])], ['browser-enabled']);
  });

  it('requireSkill and prepareMcpTest enforce extension kind guards', async () => {
    const { service } = makeHarness({
      byId: { 'skill-1': makeSkill(), 'mcp-1': makeMcp() },
    });

    assert.doesNotThrow(() => service.requireSkill('proj-a', 'skill-1'));
    assert.throws(() => service.requireSkill('proj-a', 'mcp-1'), { code: 'INVALID_INPUT' });
    await assert.rejects(() => service.prepareMcpTest('proj-a', 'skill-1'), { code: 'NOT_MCP' });
  });

  it('installedGlobalPublicImport validates GitHub fields and skips non-GitHub sources', () => {
    const installed = makeSkill({ id: 'global-1' });
    const { service } = makeHarness({ installedGlobal: installed });

    assert.equal(
      service.installedGlobalPublicImport({
        kind: 'skill',
        source: 'skillhub:demo/skill',
        key: 'k',
        revision: 'r1',
      }),
      undefined,
    );

    assert.throws(
      () =>
        service.installedGlobalPublicImport({
          kind: 'skill',
          source: 'https://github.com/owner/repo',
          key: 'k',
          revision: 'r1',
        }),
      { code: 'PUBLIC_SOURCE_CHANGED', status: 409 },
    );

    const existing = service.installedGlobalPublicImport({
      kind: 'skill',
      source: 'https://github.com/owner/repo',
      key: 'k',
      revision: 'r1',
      github: { commit: 'b'.repeat(40), ref: 'main', path: 'skills/demo' },
      packageDigest: 'sha256:abc',
    });
    assert.equal(existing?.changed, false);
    assert.equal(existing?.item.id, 'global-1');
  });

  it('installPublicImport rejects stale revision/digest and closes MCP session only when changed', async () => {
    const { service, closedMcpIds } = makeHarness({
      savePublicResult: { item: makeMcp({ id: 'mcp-updated' }), changed: true },
    });

    await assert.rejects(
      () =>
        service.installPublicImport(
          'proj-a',
          {
            kind: 'mcp',
            source: 'skillhub:demo/mcp',
            key: 'k1',
            revision: 'rev-2',
            packageDigest: 'sha256:match',
          },
          [
            {
              key: 'k1',
              kind: 'mcp',
              name: 'Demo',
              description: '',
              revision: 'rev-1',
              package: { digest: 'sha256:match', files: [] },
            } as unknown as SkillPublicEntry,
          ],
        ),
      { code: 'PUBLIC_SOURCE_CHANGED', status: 409 },
    );

    const installed = await service.installPublicImport(
      'proj-a',
      {
        kind: 'mcp',
        source: 'skillhub:demo/mcp',
        key: 'k1',
        revision: 'rev-1',
        packageDigest: 'sha256:match',
      },
      [
        {
          key: 'k1',
          kind: 'mcp',
          name: 'Demo',
          description: '',
          revision: 'rev-1',
          package: { digest: 'sha256:match', files: [] },
        } as unknown as SkillPublicEntry,
      ],
    );
    assert.equal(installed.changed, true);
    assert.deepEqual(closedMcpIds, ['mcp-updated']);
  });

  it('updateExtension closes MCP session on transport/enable/share change, removeExtension always closes', async () => {
    const baseMcp = makeMcp({ id: 'mcp-1', enabled: true, shareAcrossProjects: false });
    const unchanged = makeHarness({
      byId: { 'mcp-1': baseMcp },
      saveResult: () => ({ ...baseMcp, description: 'Updated desc' }),
    });
    await unchanged.service.updateExtension('proj-a', 'mcp-1', {});
    assert.deepEqual(unchanged.closedMcpIds, []);

    const disabled = makeHarness({
      byId: { 'mcp-1': baseMcp },
      saveResult: () => ({ ...baseMcp, enabled: false }),
    });
    await disabled.service.updateExtension('proj-a', 'mcp-1', {});
    assert.deepEqual(disabled.closedMcpIds, ['mcp-1']);

    const transportChanged = makeHarness({
      byId: { 'mcp-1': baseMcp },
      saveResult: () => ({
        ...baseMcp,
        transport: { type: 'http', url: 'https://other.example.com/mcp' },
      }),
    });
    await transportChanged.service.updateExtension('proj-a', 'mcp-1', {});
    assert.deepEqual(transportChanged.closedMcpIds, ['mcp-1']);

    await transportChanged.service.removeExtension('proj-a', 'mcp-1');
    assert.deepEqual(transportChanged.removedIds, [{ projectId: 'proj-a', id: 'mcp-1' }]);
    assert.deepEqual(transportChanged.closedMcpIds, ['mcp-1', 'mcp-1']);
  });

  it('setGithubConnection(false) clears stored login and parseExternalMcp parses standard JSON config', async () => {
    const { service, getSavedGithubLogin } = makeHarness({ githubLogin: 'octocat' });
    const login = await service.setGithubConnection(false);
    assert.equal(login, null);
    assert.equal(getSavedGithubLogin(), null);

    const parsed = service.parseExternalMcp(
      JSON.stringify({
        mcpServers: {
          docs: { url: 'https://example.com/mcp' },
        },
      }),
    );
    assert.ok(parsed.length >= 1);
    assert.equal(parsed[0]?.name, 'docs');
  });
});

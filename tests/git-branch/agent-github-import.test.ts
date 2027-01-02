/**
 * @file 验证顾问中文角色库收敛、智能体 GitHub 检索/解析与路由隔离。
 * @implementation 离线 mock fetch 测试路径匹配、Frontmatter 解析、SSRF 防护及 createAgentRoutes 端点。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { KNOWN_ADVISOR_REPOS, matchKnownGithubRepoPaths } from '#shared/advisors/index.js';
import {
  KNOWN_AGENT_REPOS,
  matchKnownGithubAgentPaths,
  parseGithubAgentMarkdown,
} from '#shared/agents/github-import.js';
import { previewGithubAgent, searchGithubAgents } from '#server/infra/agent/github-import.js';
import { clearGithubTreeCache } from '#server/infra/platform/github-markdown.js';

test('KNOWN_ADVISOR_REPOS prioritizes Chinese agency-agents-zh and includes curated advisor/skill repos', () => {
  assert.deepEqual(
    KNOWN_ADVISOR_REPOS.map((repo) => repo.id),
    ['agency-agents-zh', 'agency-agents', 'anthropics-skills', 'vercel-agent-skills'],
  );
  const zhRepo = KNOWN_ADVISOR_REPOS[0]!;
  const matched = matchKnownGithubRepoPaths(zhRepo, [
    'engineering/engineering-backend-architect.md',
    'finance/finance-risk-analyst.md',
    'scripts/build.md',
    'README.md',
  ]);
  assert.deepEqual(
    matched.map((item) => item.path),
    ['engineering/engineering-backend-architect.md', 'finance/finance-risk-analyst.md'],
  );
});

test('KNOWN_AGENT_REPOS indexes subagents/agents only and excludes skills', () => {
  const wshobson = KNOWN_AGENT_REPOS.find((repo) => repo.id === 'wshobson-agents');
  assert.ok(wshobson);
  const matched = matchKnownGithubAgentPaths(wshobson, [
    'plugins/backend/agents/api-reviewer.md',
    'plugins/backend/skills/tdd/SKILL.md',
    'plugins/backend/agents/README.md',
  ]);
  assert.deepEqual(
    matched.map((item) => item.path),
    ['plugins/backend/agents/api-reviewer.md'],
  );
  assert.equal(matched[0]?.title, 'Api Reviewer');
});

test('parseGithubAgentMarkdown extracts frontmatter, infers mode, and falls back cleanly', () => {
  const withFrontmatter = parseGithubAgentMarkdown(
    `---
name: Security Auditor
description: Audits API auth and input validation
tools: Read, Grep, Edit, Bash
---
# Security Auditor

Check every endpoint for SSRF and SQL injection.`,
    'categories/04-security/security-auditor.md',
  );
  assert.equal(withFrontmatter.name, 'Security Auditor');
  assert.equal(withFrontmatter.description, 'Audits API auth and input validation');
  assert.equal(withFrontmatter.mode, 'edit');
  assert.ok(withFrontmatter.capabilities.includes('write'));
  assert.ok(withFrontmatter.instructions.includes('Check every endpoint'));

  const readonlyAgent = parseGithubAgentMarkdown(
    `# Architecture Reviewer

Review module boundaries and coupling.`,
    'plugins/arch/agents/arch-reviewer.md',
  );
  assert.equal(readonlyAgent.name, 'Architecture Reviewer');
  assert.equal(readonlyAgent.description, 'Review module boundaries and coupling.');
  assert.equal(readonlyAgent.mode, 'readonly');
  assert.deepEqual(readonlyAgent.capabilities, ['read', 'search', 'context']);
});

test('searchGithubAgents and previewGithubAgent work end-to-end with SSRF guard', async () => {
  clearGithubTreeCache();
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('awesome-claude-code-subagents/git/trees/')) {
      return new Response(
        JSON.stringify({
          tree: [
            { path: 'categories/01-core-development/react-specialist.md', type: 'blob' },
            { path: 'README.md', type: 'blob' },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (url.includes('raw.githubusercontent.com/VoltAgent/awesome-claude-code-subagents')) {
      return new Response(
        '---\nname: React Specialist\ndescription: Builds React apps\n---\nFocus on clean hooks.',
        { status: 200 },
      );
    }
    return new Response('not found', { status: 404 });
  };

  const search = await searchGithubAgents(
    { repoId: 'awesome-subagents', query: 'react' },
    mockFetch,
  );
  assert.equal(search.items.length, 1);
  assert.equal(search.items[0]?.title, 'React Specialist');

  const preview = await previewGithubAgent(
    {
      url: 'https://github.com/VoltAgent/awesome-claude-code-subagents/blob/main/categories/01-core-development/react-specialist.md',
    },
    mockFetch,
  );
  assert.equal(preview.name, 'React Specialist');
  assert.equal(preview.description, 'Builds React apps');

  await assert.rejects(
    () => previewGithubAgent({ url: 'https://evil.example.com/agent.md' }, mockFetch),
    /仅支持 github\.com/,
  );
});

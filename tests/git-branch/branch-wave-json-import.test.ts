/**
 * @file 验证并行分支编排 JSON 批量导入解析与分支名分组逻辑。
 * @implementation 覆盖单波次、多波次包装与数组格式解析、非法分支名/重复分支/悬空依赖拦截、以及分支名分组与任务编号提取。
 * @updated 2027-01-01T19:07:00-08:00
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildAiTaskSplitPrompt,
  buildBranchWaveImportTemplate,
  DEFAULT_BRANCH_WAVE_DEV_STANDARDS,
  groupTasksByBranch,
  parseBranchNameGroup,
  parseBranchWaveImportJson,
} from '../../shared/branch-orchestration/import-json.js';

describe('parseBranchNameGroup', () => {
  it('extracts type, group, taskCode, and slug from 3-segment grouped branch names', () => {
    const info = parseBranchNameGroup('fix/w1/t01-terminal-api');
    assert.deepEqual(info, {
      branchName: 'fix/w1/t01-terminal-api',
      type: 'fix',
      group: 'w1',
      groupKey: 'fix/w1',
      taskCode: 'T01',
      slug: 'terminal-api',
    });

    const subTask = parseBranchNameGroup('fix/w1/t01b-terminal-hardening');
    assert.equal(subTask.groupKey, 'fix/w1');
    assert.equal(subTask.taskCode, 'T01B');
    assert.equal(subTask.slug, 'terminal-hardening');
  });

  it('extracts group and taskCode from 2-segment wave-prefixed branch names', () => {
    const info = parseBranchNameGroup('feat/w2-t05-plugin-policy');
    assert.deepEqual(info, {
      branchName: 'feat/w2-t05-plugin-policy',
      type: 'feat',
      group: 'w2',
      groupKey: 'feat/w2',
      taskCode: 'T05',
      slug: 'plugin-policy',
    });
  });

  it('falls back cleanly for standard 2-segment and ungrouped branch names', () => {
    const standard = parseBranchNameGroup('feat/auth-ui');
    assert.equal(standard.groupKey, 'feat');
    assert.equal(standard.taskCode, null);

    const plain = parseBranchNameGroup('hotfix-login');
    assert.equal(plain.groupKey, 'ungrouped');
    assert.equal(plain.type, null);
  });

  it('groups tasks preserving first-seen group order', () => {
    const buckets = groupTasksByBranch([
      { id: '1', branchName: 'fix/w1/t01-api' },
      { id: '2', branchName: 'feat/w2/t05-policy' },
      { id: '3', branchName: 'fix/w1/t02-security' },
    ]);
    assert.equal(buckets.length, 2);
    assert.equal(buckets[0]?.groupKey, 'fix/w1');
    assert.deepEqual(
      buckets[0]?.tasks.map((t) => t.id),
      ['1', '3'],
    );
    assert.equal(buckets[1]?.groupKey, 'feat/w2');
    assert.deepEqual(
      buckets[1]?.tasks.map((t) => t.id),
      ['2'],
    );
  });
});

describe('parseBranchWaveImportJson', () => {
  it('round-trips the built-in template cleanly with default cloud-web executor', () => {
    const template = buildBranchWaveImportTemplate('feat/terminal-hardening');
    const result = parseBranchWaveImportJson(template);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.waves.length, 1);
    assert.equal(result.totalTasks, 2);
    assert.equal(result.waves[0]?.parentBranch, 'feat/terminal-hardening');
    assert.deepEqual(result.waves[0]?.groups, ['fix/w1']);
    assert.equal(result.waves[0]?.tasks[0]?.executor, 'cloud-web');
  });

  it('supports single-wave object and top-level wave array formats with fallbackParentBranch', () => {
    const single = parseBranchWaveImportJson(
      JSON.stringify({
        title: 'Wave 1',
        tasks: [{ title: 'Task A', branchName: 'fix/w1/t01-a' }],
      }),
      { fallbackParentBranch: 'main' },
    );
    assert.equal(single.ok, true);
    if (single.ok) {
      assert.equal(single.waves[0]?.parentBranch, 'main');
    }

    const arrayRes = parseBranchWaveImportJson(
      JSON.stringify([
        {
          title: 'Wave 1',
          parentBranch: 'main',
          tasks: [{ id: 't1', title: 'Task 1', branchName: 'fix/w1/t01-a' }],
        },
        {
          title: 'Wave 2',
          parentBranch: 'main',
          tasks: [{ id: 't2', title: 'Task 2', branchName: 'feat/w2/t02-b' }],
        },
      ]),
    );
    assert.equal(arrayRes.ok, true);
    if (arrayRes.ok) {
      assert.equal(arrayRes.waves.length, 2);
      assert.equal(arrayRes.totalTasks, 2);
    }
  });

  it('rejects invalid JSON, invalid git branch names, duplicate branches, and missing dependency IDs', () => {
    const badSyntax = parseBranchWaveImportJson('{ broken json');
    assert.equal(badSyntax.ok, false);

    const badRef = parseBranchWaveImportJson(
      JSON.stringify({
        title: 'Wave Bad Ref',
        parentBranch: 'main',
        tasks: [{ title: 'Bad', branchName: 'fix/w1/bad..ref' }],
      }),
    );
    assert.equal(badRef.ok, false);

    const dupBranch = parseBranchWaveImportJson(
      JSON.stringify({
        title: 'Wave Dup',
        parentBranch: 'main',
        tasks: [
          { title: 'A', branchName: 'fix/w1/t01-same' },
          { title: 'B', branchName: 'fix/w1/t01-same' },
        ],
      }),
    );
    assert.equal(dupBranch.ok, false);

    const danglingDep = parseBranchWaveImportJson(
      JSON.stringify({
        title: 'Wave Dep',
        parentBranch: 'main',
        tasks: [
          {
            id: 't02',
            title: 'B',
            branchName: 'fix/w1/t02-b',
            dependsOnTaskIds: ['t01'],
          },
        ],
      }),
    );
    assert.equal(danglingDep.ok, false);
  });

  it('merges top-level and wave-level devStandards into every task promptText', () => {
    const res = parseBranchWaveImportJson(
      JSON.stringify({
        defaultParentBranch: 'main',
        devStandards: ['严格执行 TDD', '推送前通过 npm run check 门禁'],
        waves: [
          {
            title: 'Wave 1',
            devStandards: ['执行 agy review 独立代码审查'],
            tasks: [
              {
                title: 'T01',
                branchName: 'fix/w1/t01-sample',
                promptText: '实现核心修复。',
              },
            ],
          },
        ],
      }),
    );
    assert.equal(res.ok, true);
    if (res.ok) {
      const prompt = res.waves[0]?.tasks[0]?.promptText ?? '';
      assert.match(prompt, /实现核心修复。/);
      assert.match(prompt, /【强制开发与验收规范】/);
      assert.match(prompt, /严格执行 TDD/);
      assert.match(prompt, /执行 agy review 独立代码审查/);
    }
  });

  it('auto-injects DEFAULT_BRANCH_WAVE_DEV_STANDARDS when injectDefaultStandards is enabled and JSON omits devStandards', () => {
    const res = parseBranchWaveImportJson(
      JSON.stringify({
        title: 'Wave Auto Standards',
        parentBranch: 'main',
        tasks: [{ title: 'T01', branchName: 'fix/w1/t01-a', promptText: '修复接口。' }],
      }),
      { injectDefaultStandards: true },
    );
    assert.equal(res.ok, true);
    if (res.ok) {
      const prompt = res.waves[0]?.tasks[0]?.promptText ?? '';
      assert.ok(DEFAULT_BRANCH_WAVE_DEV_STANDARDS.length >= 6);
      assert.match(prompt, /【强制开发与验收规范】/);
      assert.match(prompt, /atelier-wave-bootstrap/);
      assert.match(prompt, /package-lock\.json SHA-256/);
      assert.match(prompt, /pre-push/);
      assert.match(prompt, /TDD/);
      assert.match(prompt, /agy review/);
      assert.match(prompt, /无头 Chrome/);
    }
    const aiPrompt = buildAiTaskSplitPrompt('feat/terminal-hardening', 'docs/plan.md');
    assert.match(aiPrompt, /feat\/terminal-hardening/);
    assert.match(aiPrompt, /docs\/plan\.md/);
    assert.match(aiPrompt, /atelier-wave-bootstrap/);
    assert.match(aiPrompt, /pre-push/);
    assert.match(aiPrompt, /agy review/);
  });

  it('ignores any extra status fields in input JSON so waves remain strictly draft-only', () => {
    const res = parseBranchWaveImportJson(
      JSON.stringify({
        title: 'Wave Draft Only',
        parentBranch: 'main',
        status: 'running',
        tasks: [
          {
            title: 'Task 1',
            branchName: 'fix/w1/t01-a',
            status: 'running',
          },
        ],
      }),
    );
    assert.equal(res.ok, true);
    if (res.ok) {
      const firstWave = res.waves[0];
      const firstTask = firstWave?.tasks[0];
      assert.ok(firstWave);
      assert.ok(firstTask);
      assert.equal('status' in firstWave, false);
      assert.equal('status' in firstTask, false);
    }
  });
});

/**
 * @file Declares the agent tools provided by the three reviewed Orca Workers.
 * @implementation Provides installer manifests and Worker dispatch with matching read and approval-only methods.
 * @updated 2027-01-01T03:05:03+08:00
 */
import type { ExternalPluginManifestFile } from './external-manifest.js';
type Tool = NonNullable<ExternalPluginManifestFile['contributes']['workerTools']>[number];
const string = (description: string) => ({ type: 'string' as const, description, required: true });
export const orcaAgentTools = {
  git: [
    {
      name: 'orca_git_status',
      method: 'agent.git.status',
      description: 'Read the active project Git status, including branch and changed files.',
      mcpOnly: true,
      access: 'read',
    },
    {
      name: 'orca_git_diff',
      method: 'agent.git.diff',
      description: 'Read the working-tree diff for one tracked project file.',
      mcpOnly: true,
      access: 'read',
      parameters: { path: string('Project-relative tracked file path.') },
    },
    {
      name: 'orca_git_history',
      method: 'agent.git.history',
      description: 'Read recent commits in the active project, with an optional 1–100 limit.',
      mcpOnly: true,
      access: 'read',
      parameters: {
        limit: { type: 'number', required: false, description: 'Number of commits (1–100).' },
      },
    },
  ],
  scripts: [
    {
      name: 'orca_scripts_list',
      method: 'agent.scripts.list',
      description: 'List current project npm scripts, exact commands and the owned active run.',
      mcpOnly: true,
      access: 'read',
    },
    {
      name: 'orca_script_run',
      method: 'agent.scripts.run',
      description:
        'Run one listed npm script in the active project after reviewing the exact command.',
      mcpOnly: true,
      access: 'approval',
      parameters: {
        script: string('Exact script name from orca_scripts_list.'),
        expectedCommand: string('Exact package.json command from the list, shown for approval.'),
      },
    },
    {
      name: 'orca_script_stop',
      method: 'agent.scripts.stop',
      description: 'Stop only the specified active run owned by this project script adapter.',
      mcpOnly: true,
      access: 'approval',
      parameters: {
        script: string('Exact running script name.'),
        terminalId: string('Owned run terminal ID from orca_scripts_list.'),
      },
    },
  ],
  draw: [
    {
      name: 'orca_scene_read',
      method: 'agent.scene.read',
      description: 'Read a bounded Excalidraw project file and its element geometry and text.',
      mcpOnly: true,
      access: 'read',
      parameters: { path: string('Project-relative .excalidraw or .excalidraw.json file.') },
    },
    {
      name: 'orca_scene_create',
      method: 'agent.scene.create',
      description:
        'Create a new Excalidraw project file with basic shapes or text. Existing files are preserved.',
      mcpOnly: true,
      access: 'approval',
      parameters: {
        path: string('New project-relative .excalidraw or .excalidraw.json file.'),
        elements: {
          type: 'array',
          required: false,
          description:
            'Optional list of rectangle, ellipse, diamond or text objects with x, y, width, height and optional text.',
        },
      },
    },
  ],
} satisfies Record<string, Tool[]>;

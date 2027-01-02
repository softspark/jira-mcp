// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 Lukasz Krzemien (biuro@softspark.eu)
// Source: https://github.com/softspark/jira-mcp

/**
 * Tests for the create_monthly_tasks tool handler.
 *
 * Uses a temp templates directory and mocked Jira dependencies, mirroring
 * the testing pattern of the underlying CLI handler.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { handleCreateMonthlyTasks } from '../../src/tools/create-monthly-tasks';
import type { CreateMonthlyDeps } from '../../src/cli/commands/create-monthly';
import type { BulkResult } from '../../src/bulk/types';
import { JiraConnectionError, type JiraConfig } from '@softspark/atlassian-mcp-core';
import { createMockConnector } from '../fixtures/mocks';

let tempDir: string;
let templatesDir: string;

beforeEach(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'jira-mcp-tool-monthly-'));
  templatesDir = join(tempDir, 'templates', 'tasks');
  await mkdir(templatesDir, { recursive: true });
});

afterEach(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

function buildJiraConfig(): JiraConfig {
  return {
    projects: {
      DEMO: {
        url: 'https://example.atlassian.net',
        username: 'u@example.com',
        api_token: 'tok',
      },
      DEMO2: {
        url: 'https://example-2.atlassian.net',
        username: 'u@example.com',
        api_token: 'tok',
      },
    },
    default_project: 'DEMO',
    credentials: { username: 'u@example.com', api_token: 'tok' },
  };
}

function buildBulkResult(dryRun: boolean): BulkResult {
  return {
    results: [
      {
        summary: 'Prace administracyjne DevOps 04.2026',
        issue_key: dryRun ? null : 'DEMO-100',
        action: dryRun ? 'preview' : 'created',
        error: null,
        url: null,
      },
    ],
    summary: {
      created: dryRun ? 0 : 1,
      updated: 0,
      failed: 0,
      skipped: 0,
      previewed: dryRun ? 1 : 0,
    },
    dry_run: dryRun,
    total_time_ms: 42,
  };
}

async function writeConfig(projectDir: string, epicKey: string): Promise<void> {
  const dir = join(templatesDir, projectDir);
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, 'monthly_admin.json'),
    JSON.stringify({
      epic_key: epicKey,
      tasks: [
        {
          summary: 'Prace administracyjne DevOps {MONTH}',
          type: 'Task',
          priority: 'Medium',
        },
      ],
      options: { dry_run: true },
    }),
  );
}

function buildDeps(dryRun: boolean): CreateMonthlyDeps {
  const mockExecute = vi.fn().mockResolvedValue(buildBulkResult(dryRun));

  return {
    templatesDir,
    loadConfig: vi.fn().mockResolvedValue(buildJiraConfig()),
    createPool: vi.fn().mockReturnValue({
      getConnector: vi.fn().mockReturnValue({}),
    }),
    createBulkCreator: vi.fn().mockReturnValue({ execute: mockExecute }),
  };
}

describe('handleCreateMonthlyTasks', () => {
  it('returns a structured success payload with per-project summaries', async () => {
    await writeConfig('demo', 'DEMO-2');
    await writeConfig('demo2', 'DEMO2-5');

    const result = await handleCreateMonthlyTasks(
      {},
      { createMonthlyDeps: buildDeps(true) },
    );

    expect(result.isError).toBeFalsy();
    const payload = JSON.parse(
      String(result.content[0]?.text ?? '{}'),
    ) as Record<string, unknown>;

    expect(payload['success']).toBe(true);
    expect(payload['execute']).toBe(false);
    expect(payload['total_processed']).toBe(2);
    expect(payload['total_failed']).toBe(0);
    expect(payload['total_succeeded']).toBe(2);

    const configs = payload['configs'] as Array<Record<string, unknown>>;
    expect(configs).toHaveLength(2);
    expect(configs[0]?.['project_key']).toBe('DEMO');
    expect(configs[0]?.['status']).toBe('success');
    expect(configs[0]?.['dry_run']).toBe(true);
  });

  it('passes execute=true through to the underlying handler', async () => {
    await writeConfig('demo', 'DEMO-2');

    const deps = buildDeps(false);
    const result = await handleCreateMonthlyTasks(
      { execute: true },
      { createMonthlyDeps: deps },
    );

    const payload = JSON.parse(
      String(result.content[0]?.text ?? '{}'),
    ) as Record<string, unknown>;

    expect(payload['execute']).toBe(true);
    const configs = payload['configs'] as Array<Record<string, unknown>>;
    expect(configs[0]?.['dry_run']).toBe(false);

    const summary = configs[0]?.['summary'] as Record<string, number>;
    expect(summary?.['created']).toBe(1);
  });

  it('respects --project filter (case-insensitive)', async () => {
    await writeConfig('demo', 'DEMO-2');
    await writeConfig('demo2', 'DEMO2-5');

    const result = await handleCreateMonthlyTasks(
      { project: 'demo' },
      { createMonthlyDeps: buildDeps(true) },
    );

    const payload = JSON.parse(
      String(result.content[0]?.text ?? '{}'),
    ) as Record<string, unknown>;

    expect(payload['total_processed']).toBe(1);
    const configs = payload['configs'] as Array<Record<string, unknown>>;
    expect(configs[0]?.['project_key']).toBe('DEMO');
  });

  it('returns an empty configs payload when no templates exist', async () => {
    const result = await handleCreateMonthlyTasks(
      {},
      { createMonthlyDeps: buildDeps(true) },
    );

    const payload = JSON.parse(
      String(result.content[0]?.text ?? '{}'),
    ) as Record<string, unknown>;

    expect(payload['total_processed']).toBe(0);
    expect((payload['configs'] as unknown[]).length).toBe(0);
  });

  it('reports per-config errors without failing the whole call', async () => {
    // Write a malformed config: empty tasks array fails BulkConfigSchema
    const dir = join(templatesDir, 'broken');
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, 'monthly_admin.json'),
      JSON.stringify({ epic_key: 'DEMO-2', tasks: [] }),
    );

    const result = await handleCreateMonthlyTasks(
      {},
      { createMonthlyDeps: buildDeps(true) },
    );

    const payload = JSON.parse(
      String(result.content[0]?.text ?? '{}'),
    ) as Record<string, unknown>;

    expect(payload['total_processed']).toBe(1);
    expect(payload['total_failed']).toBe(1);
    const configs = payload['configs'] as Array<Record<string, unknown>>;
    expect(configs[0]?.['status']).toBe('error');
    expect(String(configs[0]?.['error'])).toMatch(/Invalid config/);
  });
});

describe('errors in the answer', () => {
  const MARKER = 'marker-7f3a /srv/acme-app/private';
  const NEUTRAL = 'An unexpected error occurred.';
  const TYPED = 'Jira API error (400).';

  type Connector = ReturnType<typeof createMockConnector>;

  async function run(
    arrange: (connector: Connector, getConnector: ReturnType<typeof vi.fn>) => void,
  ): Promise<{ text: string; config: Record<string, unknown> }> {
    const connector = createMockConnector();
    connector.getFields.mockResolvedValue([
      { id: 'customfield_10014', name: 'Epic Link', custom: true },
    ]);
    connector.searchIssues.mockResolvedValue([]);
    connector.createIssue.mockResolvedValue({ key: 'DEMO-9', id: '9', url: 'https://example.atlassian.net/browse/DEMO-9' });
    connector.getTransitions.mockResolvedValue([{ id: '1', name: 'Finish', toStatus: 'Done' }]);
    const getConnector = vi.fn().mockReturnValue(connector);
    arrange(connector, getConnector);

    const result = await handleCreateMonthlyTasks(
      { execute: true },
      {
        createMonthlyDeps: {
          templatesDir,
          loadConfig: vi.fn().mockResolvedValue(buildJiraConfig()),
          createPool: vi.fn().mockReturnValue({ getConnector }),
        },
      },
    );
    const text = String((result.content[0] as { text: string }).text);
    const payload = JSON.parse(text) as { configs: Record<string, unknown>[] };
    return { text, config: payload.configs[0] ?? {} };
  }

  async function writeRaw(content: string): Promise<void> {
    await mkdir(join(templatesDir, 'demo'), { recursive: true });
    await writeFile(join(templatesDir, 'demo', 'monthly_admin.json'), content);
  }

  const PLACES: ReadonlyArray<
    readonly [
      string,
      (error: Error) => Parameters<typeof run>[0],
      (message: string) => Record<string, unknown>,
    ]
  > = [
    [
      'a failed task',
      (error) => (connector) => connector.createIssue.mockRejectedValue(error),
      (message) => ({ errors: [`Report: ${message}`] }),
    ],
    [
      'unreadable transitions',
      (error) => (connector) => connector.getTransitions.mockRejectedValue(error),
      (message) => ({
        warnings: [`DEMO-9: Could not read transitions while moving to "Done": ${message}`],
      }),
    ],
    [
      'a failed transition',
      (error) => (connector) => connector.doTransition.mockRejectedValue(error),
      (message) => ({ warnings: [`DEMO-9: Transition "Finish" to "Done" failed: ${message}`] }),
    ],
    [
      'the Epic Link lookup',
      (error) => (connector) => connector.getFields.mockRejectedValue(error),
      (message) => ({ status: 'error', error: `Failed to fetch fields from Jira: ${message}` }),
    ],
    [
      'a whole config',
      (error) => (_connector, getConnector) =>
        getConnector.mockImplementation(() => {
          throw error;
        }),
      (message) => ({ status: 'error', error: message }),
    ],
  ];

  beforeEach(async () => {
    await writeRaw(
      JSON.stringify({ epic_key: 'DEMO-2', tasks: [{ summary: 'Report', status: 'Done' }] }),
    );
  });

  it.each(PLACES)('hides an unexpected message from %s', async (_place, arrange, expected) => {
    const { text, config } = await run(arrange(new Error(MARKER)));

    expect(text).not.toContain('marker-7f3a');
    expect(config).toMatchObject(expected(NEUTRAL));
  });

  it.each(PLACES)('keeps a typed message from %s', async (_place, arrange, expected) => {
    const { config } = await run(arrange(new JiraConnectionError(TYPED)));

    expect(config).toMatchObject(expected(TYPED));
  });

  it('says that monthly_admin.json is not valid JSON', async () => {
    await writeRaw('{ "epic_key": "DEMO-2", }');

    const { config } = await run(() => undefined);

    expect(config['status']).toBe('error');
    expect(config['error']).toMatch(/^Invalid JSON in monthly_admin\.json: .*JSON/);
  });

  it('says that monthly_admin.json cannot be read, without the system message', async () => {
    await rm(join(templatesDir, 'demo', 'monthly_admin.json'));
    await mkdir(join(templatesDir, 'demo', 'monthly_admin.json'));

    const { text, config } = await run(() => undefined);

    expect(config['error']).toBe(
      'Could not read monthly_admin.json. Check that it is a file this user may read.',
    );
    expect(text).not.toContain('EISDIR');
  });
});

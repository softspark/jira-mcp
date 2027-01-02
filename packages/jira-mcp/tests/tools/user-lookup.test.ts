// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 Lukasz Krzemien (biuro@softspark.eu)
// Source: https://github.com/softspark/jira-mcp

/**
 * The user lookup seen through the tools that take an email.
 *
 * Runs the real connector and operations over a fake `fetch`, so the tests
 * see the answer a client gets and every request that would reach Jira.
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMergedConfig } from '@softspark/atlassian-mcp-core/test-fixtures';

import { JiraConnector } from '../../src/connector/jira-connector';
import { handleAddTaskComment } from '../../src/tools/add-task-comment';
import { handleAddTemplatedComment } from '../../src/tools/add-templated-comment';
import { handleCreateMonthlyTasks } from '../../src/tools/create-monthly-tasks';
import { handleCreateTask } from '../../src/tools/create-task';
import { handleGetTempoReport } from '../../src/tools/get-tempo-report';
import type { ToolResult } from '../../src/tools/helpers';
import { handleReassignTask } from '../../src/tools/reassign-task';
import { handleSearchTempoWorklogs } from '../../src/tools/search-tempo-worklogs';
import { handleUpdateTask } from '../../src/tools/update-task';
import {
  asCacheManager,
  asPool,
  asRegistry,
  asTaskRegistry,
  asTempoClient,
  createMockCacheManager,
  createMockInstancePool,
  createMockTaskTemplateRegistry,
  createMockTemplateRegistry,
  createMockTempoClient,
} from '../fixtures/mocks';

const EMAIL = 'dev@example.com';
const REFUSAL = {
  success: false,
  error:
    'The e-mail address could not be matched to exactly one Jira user. Check the address and call again.',
  code: 'INVALID_INPUT',
};

const SITE = { url: 'https://test.atlassian.net', username: 'me@example.com', api_token: 'test-token' };
const RANGE = { from: '2026-09-01', to: '2026-09-30' };

interface SentRequest {
  readonly method: string;
  readonly path: string;
  readonly body: unknown;
}

let users: unknown[];
let searchStatus: number;
let existingIssues: unknown[];
let writes: SentRequest[];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function fakeJira(input: unknown, init?: RequestInit): Promise<Response> {
  const path = new URL(String(input)).pathname;
  const method = init?.method ?? 'GET';
  if (path.endsWith('/user/search')) {
    return Promise.resolve(json(users, searchStatus));
  }
  if (path.includes('/search/jql')) {
    return Promise.resolve(json({ issues: existingIssues, isLast: true }));
  }
  if (path.endsWith('/field')) {
    return Promise.resolve(json([{ id: 'customfield_10014', name: 'Epic Link', custom: true }]));
  }
  if (path.includes('/project/')) {
    return Promise.resolve(json({ id: '100', key: 'PROJ', name: 'Project', projectTypeKey: 'software' }));
  }
  if (method === 'GET') {
    return Promise.resolve(json({ id: '1', key: 'PROJ-1', fields: { summary: 'Epic' } }));
  }
  writes.push({ method, path, body: JSON.parse(String(init?.body ?? 'null')) });
  return Promise.resolve(json({ id: '2', key: 'PROJ-2' }, 201));
}

let templatesDir: string;

beforeEach(async () => {
  users = [];
  searchStatus = 200;
  existingIssues = [];
  writes = [];
  vi.stubGlobal('fetch', vi.fn(fakeJira));
  templatesDir = await mkdtemp(join(tmpdir(), 'jira-mcp-user-lookup-'));
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(templatesDir, { recursive: true, force: true });
});

function setup() {
  const connector = new JiraConnector({ ...SITE, language: 'en' });
  const tempo = createMockTempoClient();
  tempo.getWorklogs.mockResolvedValue([]);
  const pool = createMockInstancePool();
  pool.getConnector.mockReturnValue(connector);
  pool.getConnectorForTask.mockReturnValue(connector);
  pool.getTempoClient.mockReturnValue(asTempoClient(tempo));
  const cache = createMockCacheManager();
  const deps = {
    pool: asPool(pool),
    cacheManager: asCacheManager(cache),
    config: createMergedConfig(),
    templateRegistry: asRegistry(createMockTemplateRegistry()),
    taskTemplateRegistry: asTaskRegistry(createMockTaskTemplateRegistry()),
  };
  return { deps, tempo, cache };
}

type Setup = ReturnType<typeof setup>;

function parse(result: ToolResult): Record<string, unknown> {
  return JSON.parse((result.content[0] as { text: string }).text) as Record<string, unknown>;
}

const MENTION = `Please look, @${EMAIL}`;

const CALLS: ReadonlyArray<readonly [string, (s: Setup) => Promise<ToolResult>]> = [
  [
    'create_task assignee',
    ({ deps }) =>
      handleCreateTask({ project_key: 'PROJ', summary: 'New', assignee_email: EMAIL }, deps),
  ],
  [
    'create_task mention',
    ({ deps }) =>
      handleCreateTask({ project_key: 'PROJ', summary: 'New', description: MENTION }, deps),
  ],
  [
    'update_task mention beside other fields',
    ({ deps }) =>
      handleUpdateTask({ task_key: 'PROJ-1', summary: 'Changed', description: MENTION }, deps),
  ],
  [
    'reassign_task',
    ({ deps }) => handleReassignTask({ task_key: 'PROJ-1', assignee_email: EMAIL }, deps),
  ],
  [
    'add_task_comment mention',
    ({ deps }) =>
      handleAddTaskComment({ task_key: 'PROJ-1', comment: MENTION, user_approved: true }, deps),
  ],
  [
    'add_templated_comment mention',
    ({ deps }) =>
      handleAddTemplatedComment({ task_key: 'PROJ-1', markdown: MENTION, user_approved: true }, deps),
  ],
  [
    'search_tempo_worklogs user filter',
    ({ deps }) =>
      handleSearchTempoWorklogs({ ...RANGE, project_key: 'PROJ', user_email: EMAIL }, deps),
  ],
  [
    'get_tempo_report user filter',
    ({ deps }) => handleGetTempoReport({ ...RANGE, project_key: 'PROJ', user_email: EMAIL }, deps),
  ],
];

const REFUSED_PAGES: ReadonlyArray<readonly [string, unknown[]]> = [
  ['no result', []],
  ['one other person', [{ accountId: 'acc-other', emailAddress: 'dev@example.com.test' }]],
  ['two hidden addresses', [{ accountId: 'acc-1' }, { accountId: 'acc-2' }]],
  [
    'two exact matches',
    [
      { accountId: 'acc-1', emailAddress: EMAIL },
      { accountId: 'acc-2', emailAddress: EMAIL },
    ],
  ],
];

describe.each(CALLS)('%s', (_name, call) => {
  it.each(REFUSED_PAGES)('answers the same refusal and writes nothing for %s', async (_case, page) => {
    users = page;
    const ctx = setup();

    const result = await call(ctx);

    expect(result.isError).toBe(true);
    expect(parse(result)).toEqual(REFUSAL);
    expect(writes).toEqual([]);
    expect(ctx.cache.updateTask).not.toHaveBeenCalled();
    expect(ctx.tempo.getWorklogs).not.toHaveBeenCalled();
  });

  it('keeps JIRA_PERMISSION when Jira refuses the search itself', async () => {
    searchStatus = 403;

    const result = await call(setup());

    expect(parse(result)['code']).toBe('JIRA_PERMISSION');
    expect(writes).toEqual([]);
  });
});

describe('the exact match wins over the first hit', () => {
  beforeEach(() => {
    users = [
      { accountId: 'acc-other', emailAddress: 'dev@example.com.test' },
      { accountId: 'acc-dev', emailAddress: EMAIL },
    ];
  });

  it('reassigns to the person with the address', async () => {
    const { deps } = setup();

    await handleReassignTask({ task_key: 'PROJ-1', assignee_email: EMAIL }, deps);

    expect(writes).toEqual([
      { method: 'PUT', path: '/rest/api/3/issue/PROJ-1/assignee', body: { accountId: 'acc-dev' } },
    ]);
  });

  it('filters Tempo by the person with the address', async () => {
    const { deps, tempo } = setup();

    await handleSearchTempoWorklogs({ ...RANGE, project_key: 'PROJ', user_email: EMAIL }, deps);

    expect(tempo.getWorklogs).toHaveBeenCalledWith(
      expect.objectContaining({ authorAccountId: 'acc-dev' }),
    );
  });
});

describe('create_monthly_tasks', () => {
  async function runMonthly(options: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    await mkdir(join(templatesDir, 'PROJ'));
    await writeFile(
      join(templatesDir, 'PROJ', 'monthly_admin.json'),
      JSON.stringify({
        epic_key: 'PROJ-1',
        tasks: [{ summary: 'For nobody', assignee: EMAIL }, { summary: 'Unassigned' }],
        options: { rate_limit_ms: 0, ...options },
      }),
    );
    const { deps } = setup();
    const result = await handleCreateMonthlyTasks(
      { execute: true },
      {
        createMonthlyDeps: {
          templatesDir,
          loadConfig: () => Promise.resolve(deps.config),
          createPool: () => deps.pool,
        },
      },
    );
    return (parse(result)['configs'] as Record<string, unknown>[])[0] ?? {};
  }

  it('reports why a task failed and still creates the others', async () => {
    const config = await runMonthly();

    expect(config['summary']).toMatchObject({ created: 1, failed: 1 });
    expect(config['errors']).toEqual([`For nobody: ${REFUSAL.error}`]);
    expect(writes.map((w) => (w.body as { fields: { summary: string } }).fields.summary)).toEqual([
      'Unassigned',
    ]);
  });

  it('leaves an existing task alone when its assignee is refused', async () => {
    existingIssues = [{ id: '7', key: 'PROJ-7', fields: { summary: 'For nobody' } }];

    const config = await runMonthly({ update_existing: true });

    expect(config['summary']).toMatchObject({ updated: 0, failed: 1 });
    expect(writes.filter((w) => w.path.includes('PROJ-7'))).toEqual([]);
  });
});

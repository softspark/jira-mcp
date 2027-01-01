// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 Lukasz Krzemien (biuro@softspark.eu)
// Source: https://github.com/softspark/jira-mcp

/**
 * Handler dispatch tests for the MCP server.
 *
 * Tests cover:
 *  - Unknown tool dispatch returns a failure response
 *  - requireString behavior (tested via CallTool with missing required param)
 *  - asOptionalString behavior (tested via CallTool with optional params)
 *
 * These tests mock the MCP SDK Server class with a FakeServer that captures
 * handler registrations. This requires a separate file from server.test.ts
 * because those tests need the real Server class for instanceof checks.
 */

import { describe, it, expect, vi, beforeAll } from 'vitest';

// ---------------------------------------------------------------------------
// FakeServer: captures handlers registered by startServer()
// ---------------------------------------------------------------------------

/** Handler map: schema method string -> handler function. */
const capturedHandlers = new Map<string, (...args: unknown[]) => unknown>();

/** Minimal Server stand-in that captures setRequestHandler calls. */
class FakeServer {
  setRequestHandler(
    schema: unknown,
    handler: (...args: unknown[]) => unknown,
  ): void {
    const s = schema as Record<string, unknown>;
    // MCP SDK schemas expose the method name directly or via zod shape
    const method =
      typeof s['method'] === 'string'
        ? s['method']
        : (
            (s['shape'] as Record<string, unknown> | undefined)?.['method'] as
              | Record<string, unknown>
              | undefined
          )?.['value'];
    if (typeof method === 'string') {
      capturedHandlers.set(method, handler);
    }
  }
  setNotificationHandler(): void {
    /* no-op */
  }
  connect(): Promise<void> {
    return Promise.resolve();
  }
}

// ---------------------------------------------------------------------------
// Module mocks (hoisted by vitest)
// ---------------------------------------------------------------------------

// Replace the MCP SDK Server with our FakeServer
vi.mock('@modelcontextprotocol/sdk/server/index.js', () => ({
  Server: FakeServer,
}));

vi.mock('@modelcontextprotocol/sdk/server/stdio.js', () => ({
  StdioServerTransport: vi.fn().mockImplementation(function (this: Record<string, unknown>) {
    // no-op transport
  }),
}));

// ListToolsRequestSchema and CallToolRequestSchema need to be available
// for handler registration. We provide minimal objects with method strings.
vi.mock('@modelcontextprotocol/sdk/types.js', () => ({
  ListToolsRequestSchema: { method: 'tools/list' },
  CallToolRequestSchema: { method: 'tools/call' },
}));

// __PKG_VERSION__ is injected at build time
vi.mock('../../src/version.js', () => ({
  VERSION: '1.0.0-test',
}));

// Config loader and global paths both live in the shared core package, so one
// factory covers them. The rest of core is spread through untouched.
vi.mock('@softspark/atlassian-mcp-core', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    loadConfig: vi.fn().mockResolvedValue({
      projects: {
        PROJ0: {
          url: 'https://test.atlassian.net',
          username: 'user@example.com',
          api_token: 'test-api-token-123',
          language: 'pl',
        },
      },
      default_project: 'PROJ0',
      default_language: 'pl',
      credentials: { username: 'user@example.com', api_token: 'test-api-token-123' },
      tempo_api_url: 'https://api.tempo.io/4',
    }),
    GLOBAL_CACHE_DIR: '/tmp/test-jira-mcp-cache',
    GLOBAL_CONFIG_DIR: '/tmp/test-jira-mcp-config',
    GLOBAL_CONFIG_PATH: '/tmp/test-jira-mcp-config/config.json',
    GLOBAL_CREDENTIALS_PATH: '/tmp/test-jira-mcp-config/credentials.json',
    GLOBAL_COMMENT_TEMPLATES_DIR: '/tmp/test-jira-mcp-config/templates/comments',
    GLOBAL_TASK_TEMPLATE_DEFINITIONS_DIR:
      '/tmp/test-jira-mcp-config/templates/task-templates',
  };
});

vi.mock('../../src/cache/manager.js', () => ({
  CacheManager: vi.fn().mockImplementation(function (this: Record<string, unknown>) {
    this.initialize = vi.fn().mockResolvedValue(undefined);
    this.load = vi.fn();
    this.save = vi.fn();
    this.getTask = vi.fn();
    this.getAllTasks = vi.fn().mockReturnValue([]);
    this.updateTask = vi.fn();
    this.deleteTask = vi.fn();
    this.getMetadata = vi.fn();
    this.cacheDir = '/tmp/test-jira-mcp-cache';
    this.jiraUser = 'user@example.com';
  }),
}));

vi.mock('../../src/connector/instance-pool.js', () => ({
  InstancePool: vi.fn().mockImplementation(function (this: Record<string, unknown>) {
    this.getConnector = vi.fn().mockReturnValue({
      instanceUrl: 'https://test.atlassian.net',
      searchIssues: vi.fn().mockResolvedValue([]),
    });
    this.getConnectorForTask = vi.fn().mockReturnValue({
      instanceUrl: 'https://test.atlassian.net',
      searchIssues: vi.fn().mockResolvedValue([]),
    });
    this.getInstances = vi.fn().mockReturnValue([]);
  }),
}));

vi.mock('../../src/cache/syncer.js', () => ({
  TaskSyncer: vi.fn().mockImplementation(function (this: Record<string, unknown>) {
    this.sync = vi.fn().mockResolvedValue(0);
  }),
}));

vi.mock('../../src/templates/catalog.js', () => ({
  loadTemplateCatalog: vi.fn().mockReturnValue({
    commentRegistry: {
      getTemplate: vi.fn(),
      listTemplates: vi.fn().mockReturnValue([]),
      listCategories: vi.fn().mockReturnValue([]),
    },
    taskRegistry: {
      getTemplate: vi.fn(),
      listTemplates: vi.fn().mockReturnValue([]),
    },
  }),
}));

// Stub all tool handlers with minimal success response
vi.mock('../../src/tools/sync-tasks.js', () => ({
  handleSyncTasks: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/read-cached-tasks.js', () => ({
  handleReadCachedTasks: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/update-task-status.js', () => ({
  handleUpdateTaskStatus: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/add-task-comment.js', () => ({
  handleAddTaskComment: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/delete-task.js', () => ({
  handleDeleteTask: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/delete-comment.js', () => ({
  handleDeleteComment: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/create-monthly-tasks.js', () => ({
  handleCreateMonthlyTasks: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/reassign-task.js', () => ({
  handleReassignTask: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/get-task-statuses.js', () => ({
  handleGetTaskStatuses: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/get-task-details.js', () => ({
  handleGetTaskDetails: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/get-project-language.js', () => ({
  handleGetProjectLanguage: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/log-task-time.js', () => ({
  handleLogTaskTime: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/get-task-time-tracking.js', () => ({
  handleGetTaskTimeTracking: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/list-comment-templates.js', () => ({
  handleListCommentTemplates: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/list-task-templates.js', () => ({
  handleListTaskTemplates: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/add-templated-comment.js', () => ({
  handleAddTemplatedComment: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/create-task.js', () => ({
  handleCreateTask: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/search-tempo-worklogs.js', () => ({
  handleSearchTempoWorklogs: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/get-tempo-report.js', () => ({
  handleGetTempoReport: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/update-task.js', () => ({
  handleUpdateTask: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/add-task-attachment.js', () => ({
  handleAddTaskAttachment: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));
vi.mock('../../src/tools/list-task-attachments.js', () => ({
  handleListTaskAttachments: vi.fn().mockResolvedValue({
    content: [{ type: 'text', text: '{"success":true}' }],
  }),
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function parseResult(
  result: { content: Array<{ type: string; text?: string }> },
): Record<string, unknown> {
  const first = result.content[0];
  return JSON.parse((first as { text: string }).text) as Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Handler type for CallTool dispatch
// ---------------------------------------------------------------------------

type CallToolHandler = (request: {
  params: {
    name: string;
    arguments?: Record<string, unknown>;
  };
}) => Promise<{
  content: Array<{ type: string; text?: string }>;
  isError?: boolean;
}>;

// ---------------------------------------------------------------------------
// Boot server once, capture handlers
// ---------------------------------------------------------------------------

let callToolHandler: CallToolHandler;

beforeAll(async () => {
  capturedHandlers.clear();
  const { startServer } = await import('../../src/server.js');
  await startServer();

  const handler = capturedHandlers.get('tools/call');
  if (!handler) {
    throw new Error('tools/call handler was not registered during startServer()');
  }
  callToolHandler = handler as CallToolHandler;
});

// ---------------------------------------------------------------------------
// Unknown tool dispatch
// ---------------------------------------------------------------------------

describe('Unknown tool dispatch', () => {
  it('returns failure response for unknown tool name', async () => {
    const result = await callToolHandler({
      params: { name: 'nonexistent_tool', arguments: {} },
    });

    expect(result.isError).toBe(true);
    const parsed = parseResult(result);
    expect(parsed['success']).toBe(false);
    expect(parsed['error']).toContain('Unknown tool');
    expect(parsed['error']).not.toContain('nonexistent_tool');
    expect(parsed['code']).toBe('INVALID_INPUT');
  });

  it('answers INVALID_INPUT when the call carries no arguments at all', async () => {
    const result = await callToolHandler({
      params: { name: 'does_not_exist' },
    });

    expect(result.isError).toBe(true);
    const parsed = parseResult(result);
    expect(parsed['code']).toBe('INVALID_INPUT');
  });
});

// ---------------------------------------------------------------------------
// Argument validation via CallTool dispatch
// ---------------------------------------------------------------------------

describe('malformed optional arguments', () => {
  it('rejects a string search limit instead of defaulting to 50', async () => {
    const result = await callToolHandler({
      params: { name: 'search_tasks', arguments: { jql: 'project = TEST', max_results: '1' } },
    });

    expect(parseResult(result)['code']).toBe('INVALID_INPUT');
  });

  it.each([
    ['create_monthly_tasks', { execute: true, project: 42 }],
    ['create_monthly_tasks', { execute: true, project: '' }],
    ['reassign_task', { task_key: 'TEST-1', assignee_email: null }],
    ['update_task', { task_key: 'TEST-1', labels: ['private-input', 1] }],
    ['add_templated_comment', { task_key: 'TEST-1', variables: { 'private-input': false } }],
    ['create_task', { project_key: 'TEST', variables: { name: 7 } }],
    ['create_task', { project_key: 'TEST', labels: false }],
    ['get_tempo_report', { from: '2026-01-01', to: '2026-01-31', group_by: ['task', 2] }],
  ] as const)('rejects %s with %j before dispatch', async (name, args) => {
    const handlers = [
      (await import('../../src/tools/create-monthly-tasks.js')).handleCreateMonthlyTasks,
      (await import('../../src/tools/reassign-task.js')).handleReassignTask,
      (await import('../../src/tools/update-task.js')).handleUpdateTask,
      (await import('../../src/tools/add-templated-comment.js')).handleAddTemplatedComment,
      (await import('../../src/tools/create-task.js')).handleCreateTask,
      (await import('../../src/tools/get-tempo-report.js')).handleGetTempoReport,
    ];
    vi.clearAllMocks();

    const result = await callToolHandler({ params: { name, arguments: args } });

    expect(result.isError).toBe(true);
    expect(parseResult(result)).toMatchObject({ success: false, code: 'INVALID_INPUT' });
    expect(JSON.stringify(result)).not.toContain('private-input');
    for (const handler of handlers) expect(handler).not.toHaveBeenCalled();
  });
});

describe('requireString via tool dispatch', () => {
  it.each([
    ['update_task_status', { status: 'Done' }, 'task_key'],
    ['get_task_details', { task_key: '' }, 'task_key'],
    ['get_task_details', { task_key: 12345 }, 'task_key'],
    ['get_task_statuses', { task_key: null }, 'task_key'],
    ['update_task_status', undefined, 'task_key'],
    ['update_task_status', { task_key: 'PROJ-1' }, 'status'],
    ['create_task', { summary: 'A task' }, 'project_key'],
    ['search_tasks', {}, 'jql'],
    ['search_tempo_worklogs', { to: '2026-09-30' }, 'from'],
    ['get_tempo_report', { from: '2026-09-01' }, 'to'],
    ['add_task_attachment', { task_key: 'PROJ0-1' }, 'file_path'],
  ] as const)('returns INVALID_INPUT for %s with %j', async (name, args, field) => {
    const result = await callToolHandler({ params: { name, arguments: args } });

    expect(result.isError).toBe(true);
    expect(parseResult(result)).toEqual({
      success: false,
      code: 'INVALID_INPUT',
      error: `Missing required parameter: ${field}`,
    });
  });
});

// ---------------------------------------------------------------------------
// Tempo argument coercion (via CallTool dispatch)
// ---------------------------------------------------------------------------

describe('Tempo tool dispatch', () => {
  it('passes group_by through as an array', async () => {
    const { handleGetTempoReport } = await import('../../src/tools/get-tempo-report.js');

    await callToolHandler({
      params: {
        name: 'get_tempo_report',
        arguments: { from: '2026-09-01', to: '2026-09-30', group_by: ['user'] },
      },
    });

    expect(vi.mocked(handleGetTempoReport)).toHaveBeenLastCalledWith(
      expect.objectContaining({ group_by: ['user'] }),
      expect.objectContaining({ pool: expect.anything(), config: expect.anything() }),
    );
  });

  it('splits a comma-separated group_by string', async () => {
    const { handleGetTempoReport } = await import('../../src/tools/get-tempo-report.js');

    await callToolHandler({
      params: {
        name: 'get_tempo_report',
        arguments: { from: '2026-09-01', to: '2026-09-30', group_by: 'user, task' },
      },
    });

    expect(vi.mocked(handleGetTempoReport)).toHaveBeenLastCalledWith(
      expect.objectContaining({ group_by: ['user', 'task'] }),
      expect.anything(),
    );
  });

  it('leaves group_by undefined when it is absent', async () => {
    const { handleGetTempoReport } = await import('../../src/tools/get-tempo-report.js');

    await callToolHandler({
      params: {
        name: 'get_tempo_report',
        arguments: { from: '2026-09-01', to: '2026-09-30' },
      },
    });

    const [args] = vi.mocked(handleGetTempoReport).mock.lastCall as [Record<string, unknown>];
    expect(args['group_by']).toBeUndefined();
  });

  it('forwards the optional filters and limit on search_tempo_worklogs', async () => {
    const { handleSearchTempoWorklogs } = await import('../../src/tools/search-tempo-worklogs.js');

    await callToolHandler({
      params: {
        name: 'search_tempo_worklogs',
        arguments: {
          from: '2026-09-01',
          to: '2026-09-30',
          project_key: 'PROJ0',
          task_key: 'PROJ0-1',
          user_email: 'a@example.com',
          limit: 5,
        },
      },
    });

    expect(vi.mocked(handleSearchTempoWorklogs)).toHaveBeenLastCalledWith(
      {
        from: '2026-09-01',
        to: '2026-09-30',
        project_key: 'PROJ0',
        task_key: 'PROJ0-1',
        user_email: 'a@example.com',
        limit: 5,
      },
      expect.anything(),
    );
  });
});

// ---------------------------------------------------------------------------
// Attachment tool dispatch
// ---------------------------------------------------------------------------

describe('Attachment tool dispatch', () => {
  it('forwards task_key, file_path and filename to add_task_attachment', async () => {
    const { handleAddTaskAttachment } = await import('../../src/tools/add-task-attachment.js');

    await callToolHandler({
      params: {
        name: 'add_task_attachment',
        arguments: { task_key: 'PROJ0-1', file_path: '/tmp/a.png', filename: 'b.png' },
      },
    });

    expect(vi.mocked(handleAddTaskAttachment)).toHaveBeenLastCalledWith(
      { task_key: 'PROJ0-1', file_path: '/tmp/a.png', filename: 'b.png' },
      expect.objectContaining({ pool: expect.anything() }),
    );
  });

  it('forwards task_key to list_task_attachments', async () => {
    const { handleListTaskAttachments } = await import('../../src/tools/list-task-attachments.js');

    await callToolHandler({
      params: { name: 'list_task_attachments', arguments: { task_key: 'PROJ0-2' } },
    });

    expect(vi.mocked(handleListTaskAttachments)).toHaveBeenLastCalledWith(
      { task_key: 'PROJ0-2' },
      expect.objectContaining({ pool: expect.anything() }),
    );
  });
});

// ---------------------------------------------------------------------------
// Visibility forwarding
// ---------------------------------------------------------------------------

describe('Visibility dispatch', () => {
  const visibility = { type: 'role', value: 'Administrators' };

  it('forwards visibility and internal untouched to add_task_comment', async () => {
    const { handleAddTaskComment } = await import('../../src/tools/add-task-comment.js');

    await callToolHandler({
      params: {
        name: 'add_task_comment',
        arguments: { task_key: 'PROJ0-1', comment: 'x', user_approved: true, visibility, internal: true },
      },
    });

    expect(vi.mocked(handleAddTaskComment)).toHaveBeenLastCalledWith(
      expect.objectContaining({ visibility, internal: true }),
      expect.anything(),
    );
  });

  it('forwards visibility and internal untouched to add_templated_comment', async () => {
    const { handleAddTemplatedComment } = await import('../../src/tools/add-templated-comment.js');

    await callToolHandler({
      params: {
        name: 'add_templated_comment',
        arguments: { task_key: 'PROJ0-1', markdown: 'x', user_approved: true, visibility, internal: 'yes' },
      },
    });

    // Validation is the handler's job, so a wrong type must reach it unchanged.
    expect(vi.mocked(handleAddTemplatedComment)).toHaveBeenLastCalledWith(
      expect.objectContaining({ visibility, internal: 'yes' }),
      expect.anything(),
    );
  });

  it('forwards visibility untouched to log_task_time', async () => {
    const { handleLogTaskTime } = await import('../../src/tools/log-task-time.js');

    await callToolHandler({
      params: {
        name: 'log_task_time',
        arguments: { task_key: 'PROJ0-1', time_spent: '1h', visibility },
      },
    });

    expect(vi.mocked(handleLogTaskTime)).toHaveBeenLastCalledWith(
      expect.objectContaining({ visibility }),
      expect.anything(),
    );
  });
});

// ---------------------------------------------------------------------------
// asOptionalString behavior (via CallTool dispatch)
//
// asOptionalString returns undefined for non-string values, which is
// valid for optional params. These tests verify that tool dispatch
// succeeds (delegates to the mocked handler) when optional params
// are omitted or have non-string types.
// ---------------------------------------------------------------------------

describe('asOptionalString via tool dispatch', () => {
  it('succeeds when optional params are omitted', async () => {
    const result = await callToolHandler({
      params: { name: 'sync_tasks', arguments: {} },
    });

    expect(result.isError).toBeUndefined();
    const parsed = parseResult(result);
    expect(parsed['success']).toBe(true);
  });

  it('succeeds when optional string param is provided', async () => {
    const result = await callToolHandler({
      params: { name: 'sync_tasks', arguments: { jql: 'project = TEST' } },
    });

    expect(result.isError).toBeUndefined();
    const parsed = parseResult(result);
    expect(parsed['success']).toBe(true);
  });

  it('succeeds when optional param is a non-string type (treated as undefined)', async () => {
    // read_cached_tasks has an optional task_key. Passing a number makes
    // asOptionalString return undefined, which is valid for optional params.
    const result = await callToolHandler({
      params: { name: 'read_cached_tasks', arguments: { task_key: 42 } },
    });

    expect(result.isError).toBeUndefined();
    const parsed = parseResult(result);
    expect(parsed['success']).toBe(true);
  });

  it('succeeds when optional param is null (treated as undefined)', async () => {
    const result = await callToolHandler({
      params: { name: 'list_comment_templates', arguments: { category: null } },
    });

    expect(result.isError).toBeUndefined();
    const parsed = parseResult(result);
    expect(parsed['success']).toBe(true);
  });
});

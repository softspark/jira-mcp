// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 Lukasz Krzemien (biuro@softspark.eu)
// Source: https://github.com/softspark/jira-mcp

/**
 * Tests for the create_task tool handler.
 */

import { describe, it, expect } from 'vitest';

import { createMergedConfig } from '@softspark/atlassian-mcp-core/test-fixtures';
import { InstancePool } from '../../src/connector/instance-pool.js';
import { TaskTemplateRegistry } from '../../src/templates/task-registry.js';
import { handleCreateTask } from '../../src/tools/create-task';
import {
  createMockInstancePool,
  createMockCacheManager,
  createMockConnector,
  createMockTaskTemplateRegistry,
  asPool,
  asCacheManager,
  asTaskRegistry,
} from '../fixtures/mocks';
import type { TaskTemplate } from '../../src/templates/task-types';

function parseResult(
  result: { content: Array<{ type: string; text?: string }> },
): Record<string, unknown> {
  const first = result.content[0];
  return JSON.parse((first as { text: string }).text) as Record<string, unknown>;
}

describe('handleCreateTask', () => {
  function setupDeps() {
    const pool = createMockInstancePool();
    const cache = createMockCacheManager();
    const connector = createMockConnector();
    const taskRegistry = createMockTaskTemplateRegistry();
    pool.getConnector.mockReturnValue(connector);
    return { pool, cache, connector, taskRegistry };
  }

  it('creates a task with minimal args (project_key + summary)', async () => {
    const { pool, cache, connector, taskRegistry } = setupDeps();
    connector.createIssue.mockResolvedValue({
      key: 'PROJ-42',
      id: '10042',
      url: 'https://test.atlassian.net/browse/PROJ-42',
    });

    const result = await handleCreateTask(
      { project_key: 'PROJ', summary: 'New task' },
      {
        pool: asPool(pool),
        cacheManager: asCacheManager(cache),
        taskTemplateRegistry: asTaskRegistry(taskRegistry),
      },
    );

    const parsed = parseResult(result);
    expect(parsed['success']).toBe(true);
    expect(parsed['issue_key']).toBe('PROJ-42');
    expect(parsed['url']).toBe('https://test.atlassian.net/browse/PROJ-42');
    expect(parsed['summary']).toBe('New task');

    // Verify fields passed to createIssue
    const fields = connector.createIssue.mock.calls[0][0] as Record<string, unknown>;
    expect(fields['project']).toEqual({ key: 'PROJ' });
    expect(fields['summary']).toBe('New task');
    expect(fields['issuetype']).toEqual({ name: 'Task' });
    expect(fields['priority']).toEqual({ name: 'Medium' });
  });

  it('creates a task with description (markdown converted to ADF)', async () => {
    const { pool, cache, connector, taskRegistry } = setupDeps();
    connector.createIssue.mockResolvedValue({
      key: 'PROJ-43',
      id: '10043',
      url: 'https://test.atlassian.net/browse/PROJ-43',
    });

    const result = await handleCreateTask(
      {
        project_key: 'PROJ',
        summary: 'Task with description',
        description: '# Heading\n\nSome **bold** text',
      },
      {
        pool: asPool(pool),
        cacheManager: asCacheManager(cache),
        taskTemplateRegistry: asTaskRegistry(taskRegistry),
      },
    );

    const parsed = parseResult(result);
    expect(parsed['success']).toBe(true);

    // Verify description field is an ADF document (not raw markdown)
    const fields = connector.createIssue.mock.calls[0][0] as Record<string, unknown>;
    const desc = fields['description'] as Record<string, unknown>;
    expect(desc['type']).toBe('doc');
    expect(desc['version']).toBe(1);
  });

  it('turns @email in the description into a mention node', async () => {
    const { pool, cache, connector, taskRegistry } = setupDeps();
    connector.findUser.mockResolvedValue('acc-jan');
    connector.createIssue.mockResolvedValue({
      key: 'PROJ-45',
      id: '10045',
      url: 'https://test.atlassian.net/browse/PROJ-45',
    });

    await handleCreateTask(
      { project_key: 'PROJ', summary: 'Mention', description: 'cc @jan@example.com' },
      {
        pool: asPool(pool),
        cacheManager: asCacheManager(cache),
        taskTemplateRegistry: asTaskRegistry(taskRegistry),
      },
    );

    expect(connector.findUser).toHaveBeenCalledWith('jan@example.com');
    const fields = connector.createIssue.mock.calls[0][0] as {
      description: { content: Array<{ content: unknown[] }> };
    };
    expect(fields.description.content[0]?.content).toEqual([
      { type: 'text', text: 'cc ' },
      { type: 'mention', attrs: { id: 'acc-jan' } },
    ]);
  });

  it('creates a task with assignee (resolves email via findUser)', async () => {
    const { pool, cache, connector, taskRegistry } = setupDeps();
    connector.findUser.mockResolvedValue('account-id-123');
    connector.createIssue.mockResolvedValue({
      key: 'PROJ-44',
      id: '10044',
      url: 'https://test.atlassian.net/browse/PROJ-44',
    });

    const result = await handleCreateTask(
      {
        project_key: 'PROJ',
        summary: 'Assigned task',
        assignee_email: 'dev@example.com',
      },
      {
        pool: asPool(pool),
        cacheManager: asCacheManager(cache),
        taskTemplateRegistry: asTaskRegistry(taskRegistry),
      },
    );

    const parsed = parseResult(result);
    expect(parsed['success']).toBe(true);

    expect(connector.findUser).toHaveBeenCalledWith('dev@example.com');
    const fields = connector.createIssue.mock.calls[0][0] as Record<string, unknown>;
    expect(fields['assignee']).toEqual({ accountId: 'account-id-123' });
  });

  it('creates a task with epic_key (discovers epic link field)', async () => {
    const { pool, cache, connector, taskRegistry } = setupDeps();
    connector.getFields.mockResolvedValue([
      { id: 'summary', name: 'Summary', custom: false },
      { id: 'customfield_10014', name: 'Epic Link', custom: true },
    ]);
    connector.createIssue.mockResolvedValue({
      key: 'PROJ-45',
      id: '10045',
      url: 'https://test.atlassian.net/browse/PROJ-45',
    });

    const result = await handleCreateTask(
      {
        project_key: 'PROJ',
        summary: 'Epic child',
        epic_key: 'PROJ-10',
      },
      {
        pool: asPool(pool),
        cacheManager: asCacheManager(cache),
        taskTemplateRegistry: asTaskRegistry(taskRegistry),
      },
    );

    const parsed = parseResult(result);
    expect(parsed['success']).toBe(true);

    expect(connector.getFields).toHaveBeenCalled();
    const fields = connector.createIssue.mock.calls[0][0] as Record<string, unknown>;
    expect(fields['customfield_10014']).toBe('PROJ-10');
  });

  it('preserves the configuration error for an unknown project', async () => {
    const { cache, taskRegistry } = setupDeps();

    const result = await handleCreateTask(
      { project_key: 'UNKNOWN', summary: 'Will fail' },
      {
        pool: new InstancePool(createMergedConfig()),
        cacheManager: asCacheManager(cache),
        taskTemplateRegistry: asTaskRegistry(taskRegistry),
      },
    );

    expect(result.isError).toBe(true);
    expect(parseResult(result)).toEqual({
      success: false,
      code: 'CONFIG_VALIDATION',
      error: "Project 'UNKNOWN' not found in configuration",
    });
  });

  it('preserves the template error before issue creation', async () => {
    const { pool, cache, connector } = setupDeps();

    const result = await handleCreateTask(
      { project_key: 'PROJ', summary: '', template_id: 'missing-template' },
      {
        pool: asPool(pool),
        cacheManager: asCacheManager(cache),
        taskTemplateRegistry: new TaskTemplateRegistry(),
      },
    );

    expect(parseResult(result)).toMatchObject({
      success: false,
      code: 'TEMPLATE_NOT_FOUND',
      error: expect.stringContaining('missing-template'),
    });
    expect(connector.createIssue).not.toHaveBeenCalled();
  });

  it('returns error when createIssue throws', async () => {
    const { pool, cache, connector, taskRegistry } = setupDeps();
    connector.createIssue.mockRejectedValue(new Error('Permission denied'));

    const result = await handleCreateTask(
      { project_key: 'PROJ', summary: 'Will fail' },
      {
        pool: asPool(pool),
        cacheManager: asCacheManager(cache),
        taskTemplateRegistry: asTaskRegistry(taskRegistry),
      },
    );

    expect(result.isError).toBe(true);
    const parsed = parseResult(result);
    expect(parsed['code']).toBe('UNKNOWN_ERROR');
    expect(parsed['error']).toBe('An unexpected error occurred.');
  });

  it('creates a task from a task template', async () => {
    const { pool, cache, connector, taskRegistry } = setupDeps();
    const template: TaskTemplate = {
      id: 'bug-task',
      name: 'Bug Task',
      description: 'Bug template',
      summary: 'Bug: {{title}}',
      issueType: 'Bug',
      priority: 'High',
      labels: ['bug'],
      variables: [
        { name: 'title', description: 'Bug title', required: true },
        { name: 'steps', description: 'Steps', required: true },
      ],
      body: '## Steps\n{{steps}}',
      source: 'user',
      filePath: '/tmp/bug-task.md',
    };
    taskRegistry.getTemplate.mockReturnValue(template);
    connector.createIssue.mockResolvedValue({
      key: 'PROJ-46',
      id: '10046',
      url: 'https://test.atlassian.net/browse/PROJ-46',
    });

    const result = await handleCreateTask(
      {
        project_key: 'PROJ',
        summary: '',
        template_id: 'bug-task',
        variables: {
          title: 'Save button fails',
          steps: '1. Open settings\n2. Click Save',
        },
      },
      {
        pool: asPool(pool),
        cacheManager: asCacheManager(cache),
        taskTemplateRegistry: asTaskRegistry(taskRegistry),
      },
    );

    const parsed = parseResult(result);
    expect(parsed['success']).toBe(true);
    expect(parsed['summary']).toBe('Bug: Save button fails');
    expect((parsed['template'] as Record<string, unknown>)['template_id']).toBe('bug-task');

    const fields = connector.createIssue.mock.calls[0][0] as Record<string, unknown>;
    expect(fields['summary']).toBe('Bug: Save button fails');
    expect(fields['issuetype']).toEqual({ name: 'Bug' });
    expect(fields['priority']).toEqual({ name: 'High' });
    expect(fields['labels']).toEqual(['bug']);
    expect(fields['description']).toBeDefined();
  });
  it('creates a sub-task with parent_key', async () => {
    const { pool, cache, connector, taskRegistry } = setupDeps();
    connector.createIssue.mockResolvedValue({
      key: 'PROJ-71',
      id: '10071',
      url: 'https://test.atlassian.net/browse/PROJ-71',
    });

    const result = await handleCreateTask(
      {
        project_key: 'PROJ',
        summary: 'Migrate storage',
        type: 'Sub-task',
        parent_key: 'PROJ-69',
      },
      {
        pool: asPool(pool),
        cacheManager: asCacheManager(cache),
        taskTemplateRegistry: asTaskRegistry(taskRegistry),
      },
    );

    expect(parseResult(result)['success']).toBe(true);
    const fields = connector.createIssue.mock.calls[0][0] as Record<string, unknown>;
    expect(fields['parent']).toEqual({ key: 'PROJ-69' });
    expect(fields['issuetype']).toEqual({ name: 'Sub-task' });
  });

  it('creates a task with original_estimate', async () => {
    const { pool, cache, connector, taskRegistry } = setupDeps();
    connector.createIssue.mockResolvedValue({
      key: 'PROJ-72',
      id: '10072',
      url: 'https://test.atlassian.net/browse/PROJ-72',
    });

    await handleCreateTask(
      { project_key: 'PROJ', summary: 'Estimated task', original_estimate: '2h 30m' },
      {
        pool: asPool(pool),
        cacheManager: asCacheManager(cache),
        taskTemplateRegistry: asTaskRegistry(taskRegistry),
      },
    );

    const fields = connector.createIssue.mock.calls[0][0] as Record<string, unknown>;
    expect(fields['timetracking']).toEqual({ originalEstimate: '2h 30m' });
  });

  it('rejects an original_estimate expressed in days', async () => {
    const { pool, cache, connector, taskRegistry } = setupDeps();

    const result = await handleCreateTask(
      { project_key: 'PROJ', summary: 'Bad estimate', original_estimate: '1d' },
      {
        pool: asPool(pool),
        cacheManager: asCacheManager(cache),
        taskTemplateRegistry: asTaskRegistry(taskRegistry),
      },
    );

    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain('Days (d) not supported');
    expect(result.content[0]?.text).toContain('"code": "INVALID_INPUT"');
    expect(connector.createIssue).not.toHaveBeenCalled();
  });

  it('omits parent and timetracking when not requested', async () => {
    const { pool, cache, connector, taskRegistry } = setupDeps();
    connector.createIssue.mockResolvedValue({
      key: 'PROJ-73',
      id: '10073',
      url: 'https://test.atlassian.net/browse/PROJ-73',
    });

    await handleCreateTask(
      { project_key: 'PROJ', summary: 'Plain task' },
      {
        pool: asPool(pool),
        cacheManager: asCacheManager(cache),
        taskTemplateRegistry: asTaskRegistry(taskRegistry),
      },
    );

    const fields = connector.createIssue.mock.calls[0][0] as Record<string, unknown>;
    expect(fields['parent']).toBeUndefined();
    expect(fields['timetracking']).toBeUndefined();
  });
});

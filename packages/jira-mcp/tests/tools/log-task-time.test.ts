// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 Lukasz Krzemien (biuro@softspark.eu)
// Source: https://github.com/softspark/jira-mcp

/**
 * Tests for the log_task_time tool handler.
 */

import { describe, it, expect, vi } from 'vitest';

import { InvalidInputError } from '@softspark/atlassian-mcp-core';
import { handleLogTaskTime } from '../../src/tools/log-task-time';
import {
  createMockInstancePool,
  createMockCacheManager,
  createMockConnector,
  asPool,
  asCacheManager,
} from '../fixtures/mocks';

vi.mock('../../src/operations/task-operations', () => ({
  TaskOperations: vi.fn().mockImplementation(function (this: Record<string, unknown>) {
    this.logTime = vi.fn();
  }),
}));

function parseResult(result: { content: Array<{ type: string; text?: string }> }): Record<string, unknown> {
  const first = result.content[0];
  return JSON.parse((first as { text: string }).text) as Record<string, unknown>;
}

describe('handleLogTaskTime', () => {
  function setupDeps() {
    const pool = createMockInstancePool();
    const cache = createMockCacheManager();
    pool.getConnectorForTask.mockReturnValue(createMockConnector());
    return { pool, cache };
  }

  it('returns worklog details on success with comment', async () => {
    const { pool, cache } = setupDeps();

    const { TaskOperations } = await import('../../src/operations/task-operations');
    vi.mocked(TaskOperations).mockImplementation(function (this: Record<string, unknown>) {
      this.logTime = vi.fn().mockResolvedValue({
        taskKey: 'PROJ-1',
        worklogId: 'wl-100',
        timeSpent: '2h 30m',
        timeSpentSeconds: 9000,
      });
    });

    const result = await handleLogTaskTime(
      { task_key: 'PROJ-1', time_spent: '2h 30m', comment: 'Did some work' },
      { pool: asPool(pool), cacheManager: asCacheManager(cache) },
    );

    const parsed = parseResult(result);
    expect(parsed['success']).toBe(true);
    expect(parsed['worklog_id']).toBe('wl-100');
    expect(parsed['time_spent']).toBe('2h 30m');
    expect(parsed['time_spent_seconds']).toBe(9000);
    expect(parsed['message']).toBe('Logged 2h 30m to PROJ-1');
  });

  it('works without optional comment', async () => {
    const { pool, cache } = setupDeps();

    const { TaskOperations } = await import('../../src/operations/task-operations');
    vi.mocked(TaskOperations).mockImplementation(function (this: Record<string, unknown>) {
      this.logTime = vi.fn().mockResolvedValue({
        taskKey: 'PROJ-1',
        worklogId: 'wl-200',
        timeSpent: '1h',
        timeSpentSeconds: 3600,
      });
    });

    const result = await handleLogTaskTime(
      { task_key: 'PROJ-1', time_spent: '1h' },
      { pool: asPool(pool), cacheManager: asCacheManager(cache) },
    );

    const parsed = parseResult(result);
    expect(parsed['success']).toBe(true);
    expect(parsed['time_spent_seconds']).toBe(3600);
  });

  it('returns failure for invalid time format', async () => {
    const { pool, cache } = setupDeps();

    const { TaskOperations } = await import('../../src/operations/task-operations');
    vi.mocked(TaskOperations).mockImplementation(function (this: Record<string, unknown>) {
      this.logTime = vi.fn().mockRejectedValue(
        new InvalidInputError("Invalid time format: 'abc'"),
      );
    });

    const result = await handleLogTaskTime(
      { task_key: 'PROJ-1', time_spent: 'abc' },
      { pool: asPool(pool), cacheManager: asCacheManager(cache) },
    );

    expect(result.isError).toBe(true);
    const parsed = parseResult(result);
    expect(parsed['code']).toBe('INVALID_INPUT');
    expect(parsed['error']).toContain('Invalid time format');
  });

  it('returns failure on API error', async () => {
    const { pool, cache } = setupDeps();

    const { TaskOperations } = await import('../../src/operations/task-operations');
    vi.mocked(TaskOperations).mockImplementation(function (this: Record<string, unknown>) {
      this.logTime = vi.fn().mockRejectedValue(new Error('API timeout'));
    });

    const result = await handleLogTaskTime(
      { task_key: 'PROJ-1', time_spent: '2h' },
      { pool: asPool(pool), cacheManager: asCacheManager(cache) },
    );

    expect(result.isError).toBe(true);
  });

  it('passes comment and visibility to logTime and returns the restriction', async () => {
    const { pool, cache } = setupDeps();
    const visibility = { type: 'role', value: 'Developers' };
    const logTime = vi.fn().mockResolvedValue({
      taskKey: 'PROJ-1',
      worklogId: 'wl-300',
      timeSpent: '1h',
      timeSpentSeconds: 3600,
      visibility,
    });

    const { TaskOperations } = await import('../../src/operations/task-operations');
    vi.mocked(TaskOperations).mockImplementation(function (this: Record<string, unknown>) {
      this.logTime = logTime;
    });

    const result = await handleLogTaskTime(
      { task_key: 'PROJ-1', time_spent: '1h', comment: 'Review', visibility },
      { pool: asPool(pool), cacheManager: asCacheManager(cache) },
    );

    expect(logTime).toHaveBeenCalledWith('PROJ-1', '1h', { comment: 'Review', visibility });
    expect(parseResult(result)['visibility']).toEqual(visibility);
  });

  it('rejects an unknown visibility type before calling Jira', async () => {
    const { pool, cache } = setupDeps();
    const logTime = vi.fn();

    const { TaskOperations } = await import('../../src/operations/task-operations');
    vi.mocked(TaskOperations).mockImplementation(function (this: Record<string, unknown>) {
      this.logTime = logTime;
    });

    const result = await handleLogTaskTime(
      { task_key: 'PROJ-1', time_spent: '1h', visibility: { type: 'user', value: 'x' } },
      { pool: asPool(pool), cacheManager: asCacheManager(cache) },
    );

    expect(result.isError).toBe(true);
    expect(parseResult(result)['code']).toBe('INVALID_INPUT');
    expect(logTime).not.toHaveBeenCalled();
  });
});

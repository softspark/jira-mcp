// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 Lukasz Krzemien (biuro@softspark.eu)
// Source: https://github.com/softspark/jira-mcp

/**
 * Formatters for bulk operation results.
 *
 * Produces human-readable text for the terminal. It names hidden causes, so
 * it must not feed an MCP tool response.
 */

import { JiraMcpError } from '@softspark/atlassian-mcp-core';

import type { BulkResult, TaskResult } from './types.js';

/**
 * Name the cause that an error's public message leaves out.
 *
 * @param error - The thrown value behind a message.
 * @returns ` (cause: ...)` to append to the message, or an empty string when
 *          the message already says it all.
 */
export function formatHiddenCause(error: unknown): string {
  const hidden = error instanceof JiraMcpError ? error.cause : error;
  return hidden instanceof Error && !(hidden instanceof JiraMcpError)
    ? ` (cause: ${hidden.message})`
    : '';
}

/**
 * Format a complete bulk result into multi-line CLI output.
 *
 * @param result - The bulk operation result to format.
 * @returns Human-readable text representation.
 */
export function formatBulkResult(result: BulkResult): string {
  const lines: string[] = [];

  // Header
  lines.push(result.dry_run ? '=== DRY RUN ===' : '=== EXECUTION RESULTS ===');
  lines.push('');

  // Individual task results
  for (const task of result.results) {
    const status = task.action.toUpperCase();
    const key = task.issue_key ?? '(no key)';
    const cause = formatHiddenCause(task.cause);
    const errMsg = task.error ? ` - ${task.error}${cause}` : '';
    lines.push(`  [${status}] ${key}: ${task.summary}${errMsg}`);
    if (task.warning) {
      lines.push(`    ! ${task.warning}${cause}`);
    }
  }

  // Summary section
  lines.push('');
  lines.push('--- Summary ---');
  const { summary } = result;
  if (result.dry_run) {
    lines.push(`  Previewed: ${summary.previewed}`);
  } else {
    lines.push(`  Created:  ${summary.created}`);
    lines.push(`  Updated:  ${summary.updated}`);
    lines.push(`  Skipped:  ${summary.skipped}`);
    lines.push(`  Failed:   ${summary.failed}`);
  }
  lines.push(`  Time:     ${result.total_time_ms}ms`);

  return lines.join('\n');
}

/**
 * Format a single task result for inline display.
 *
 * @param result - Individual task result.
 * @returns Single-line formatted string.
 */
export function formatTaskResult(result: TaskResult): string {
  const key = result.issue_key ?? '(preview)';
  return `[${result.action.toUpperCase()}] ${key}: ${result.summary}`;
}

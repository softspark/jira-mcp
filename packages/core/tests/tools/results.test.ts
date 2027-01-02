// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 Lukasz Krzemien (biuro@softspark.eu)
// Source: https://github.com/softspark/jira-mcp

/**
 * Tests for the failure envelope and the rule behind its message.
 */

import { describe, it, expect } from 'vitest';

import { ConfigValidationError, toPublicError } from '../../src/errors/index';
import { failure } from '../../src/tools/results';

describe('toPublicError', () => {
  const cause = new Error('marker-7f3a');

  it.each([
    [
      'keeps a typed error, but not its cause',
      new ConfigValidationError('Fix the file.', { cause }),
      { message: 'Fix the file.', code: 'CONFIG_VALIDATION' },
    ],
    ['hides an unexpected error', cause, { message: 'An unexpected error occurred.', code: 'UNKNOWN_ERROR' }],
    [
      'hides a thrown string',
      'marker-7f3a',
      { message: 'An unexpected error occurred.', code: 'UNKNOWN_ERROR' },
    ],
  ])('%s', (_case, error, expected) => {
    expect(toPublicError(error)).toEqual(expected);
    expect(JSON.parse((failure(error).content[0] as { text: string }).text)).toEqual({
      success: false,
      error: expected.message,
      code: expected.code,
    });
  });

  it('leaves the cause on the typed error', () => {
    expect(new ConfigValidationError('Fix the file.', { cause }).cause).toBe(cause);
  });
});

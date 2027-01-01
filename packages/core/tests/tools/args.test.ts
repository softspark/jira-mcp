// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 Lukasz Krzemien (biuro@softspark.eu)
// Source: https://github.com/softspark/jira-mcp

import { describe, expect, it } from 'vitest';

import { InvalidInputError } from '../../src/errors/index.js';
import { asOptionalRecord, asOptionalStringArray } from '../../src/tools/args.js';

describe('optional string collections', () => {
  it('distinguishes omitted values from empty collections', () => {
    expect(asOptionalRecord(undefined)).toBeUndefined();
    expect(asOptionalStringArray(undefined)).toBeUndefined();
    expect(asOptionalRecord({})).toEqual({});
    expect(asOptionalStringArray([])).toEqual([]);
  });

  it('rejects invalid arrays and elements', () => {
    expect(() => asOptionalStringArray('label')).toThrow(InvalidInputError);
    expect(() => asOptionalStringArray(['label', null])).toThrow(InvalidInputError);
  });

  it('rejects invalid records and values', () => {
    expect(() => asOptionalRecord(null)).toThrow(InvalidInputError);
    expect(() => asOptionalRecord({ count: 1 })).toThrow(InvalidInputError);
  });
});

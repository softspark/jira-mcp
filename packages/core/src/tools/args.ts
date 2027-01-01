// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 Lukasz Krzemien (biuro@softspark.eu)
// Source: https://github.com/softspark/jira-mcp

/**
 * Argument extraction helpers for MCP tool dispatch.
 *
 * Optional collections may be omitted. Reject malformed collections before
 * a handler can interpret them as missing.
 *
 * @module
 */

import { z } from 'zod';

import { InvalidInputError } from '../errors/index.js';

/**
 * Validate tool arguments against a Zod schema.
 *
 * A schema failure is the caller's to fix, so it surfaces as
 * {@link InvalidInputError} (`INVALID_INPUT`) with every issue named by its
 * argument, never as the `ZodError` itself, which `failure()` would answer
 * with `UNKNOWN_ERROR`.
 */
export function parseToolArgs<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) {
    return result.data;
  }
  const problems = result.error.issues.map((issue) => {
    const where = issue.path.map(String).join('.');
    return where.length > 0 ? `${where}: ${issue.message}` : issue.message;
  });
  throw new InvalidInputError(`Invalid arguments. ${problems.join('; ')}`);
}

/**
 * Extract a string value or return undefined.
 */
export function asOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/**
 * Extract a required string value, throwing on missing or wrong type.
 */
export function requireString(value: unknown, paramName: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new InvalidInputError(`Missing required parameter: ${paramName}`);
  }
  return value;
}

/**
 * Extract an optional number value or return undefined.
 */
export function asOptionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

/**
 * Extract an optional boolean value or return undefined.
 */
export function asOptionalBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

/**
 * Extract an optional string array from an unknown value.
 */
export function asOptionalStringArray(value: unknown): readonly string[] | undefined {
  return parseToolArgs(z.array(z.string()).optional(), value);
}

/**
 * Extract an optional Record<string, string> from an unknown value.
 */
export function asOptionalRecord(
  value: unknown,
): Readonly<Record<string, string>> | undefined {
  const result = z.record(z.string(), z.string()).optional().safeParse(value);
  if (!result.success) {
    throw new InvalidInputError('Expected an object with string values for variables.');
  }
  return result.data;
}

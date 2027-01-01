// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 Lukasz Krzemien (biuro@softspark.eu)
// Source: https://github.com/softspark/jira-mcp

/**
 * Shared filesystem utilities.
 *
 * @module
 */

import { randomUUID } from 'node:crypto';
import { access, lstat, open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { ConfigValidationError } from '../errors/index.js';

/**
 * Check if a file or directory exists at the given path.
 */
export async function pathExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Write a file with owner-only permissions (0o600).
 * Use for credential files and other sensitive data.
 */
export async function writeSecureFile(
  filePath: string,
  content: string,
): Promise<void> {
  const existing = await lstat(filePath).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (existing && !existing.isFile()) {
    throw new ConfigValidationError('The destination must be a regular file.');
  }

  // A fresh inode keeps new data out of previously opened descriptors.
  const temporary = join(dirname(filePath), `.write-${randomUUID()}.tmp`);
  const file = await open(temporary, 'wx', 0o600);
  try {
    try {
      await file.writeFile(content, 'utf-8');
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, filePath);
  } catch (error: unknown) {
    await unlink(temporary);
    throw error;
  }
}

/**
 * Load and parse a JSON file.
 */
export async function loadJsonFile<T>(filePath: string): Promise<T> {
  const raw = await readFile(filePath, 'utf-8');
  return JSON.parse(raw) as T;
}

/**
 * Save a JSON file with pretty formatting.
 *
 * @security Uses default file permissions (0o644). Do NOT use for sensitive
 * data such as credentials or API tokens — use {@link writeSecureFile} instead.
 */
export async function saveJsonFile(
  filePath: string,
  data: unknown,
): Promise<void> {
  await writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

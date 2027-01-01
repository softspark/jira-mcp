// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 Lukasz Krzemien (biuro@softspark.eu)
// Source: https://github.com/softspark/jira-mcp

import {
  chmod, lstat, mkdtemp, open, readFile, readdir, rename, rm, symlink, writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { writeSecureFile } from '../../src/utils/fs.js';

vi.mock(import('node:fs/promises'), async (importOriginal) => {
  const fs = await importOriginal();
  return { ...fs, rename: vi.fn(fs.rename) };
});

describe('writeSecureFile', () => {
  let dir: string;
  let path: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'secure-write-'));
    path = join(dir, 'example.json');
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('refuses a symlink without changing its target or permissions', async () => {
    const target = join(dir, 'target');
    await writeFile(target, 'original');
    await chmod(target, 0o644);
    await symlink(target, path);

    await expect(writeSecureFile(path, 'updated')).rejects.toMatchObject({
      code: 'CONFIG_VALIDATION',
    });

    expect(await readFile(target, 'utf8')).toBe('original');
    expect((await lstat(target)).mode & 0o777).toBe(0o644);
    expect((await lstat(path)).isSymbolicLink()).toBe(true);
  });

  it('keeps new data out of previously opened descriptors', async () => {
    await writeFile(path, 'old content');
    const old = await open(path, 'r');
    try {
      await writeSecureFile(path, 'new');

      expect(await old.readFile('utf8')).toBe('old content');
      expect(await readFile(path, 'utf8')).toBe('new');
      expect((await lstat(path)).mode & 0o777).toBe(0o600);
    } finally {
      await old.close();
    }
  });

  it('preserves the original and cleans up if replacement fails', async () => {
    await writeFile(path, 'original');
    vi.mocked(rename).mockRejectedValueOnce(new Error('rename failed'));

    await expect(writeSecureFile(path, 'new')).rejects.toThrow('rename failed');

    expect(await readFile(path, 'utf8')).toBe('original');
    expect(await readdir(dir)).toEqual(['example.json']);
  });
});

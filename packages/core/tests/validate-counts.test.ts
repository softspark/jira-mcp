// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 Lukasz Krzemien (biuro@softspark.eu)
// Source: https://github.com/softspark/jira-mcp

/**
 * Workspace invariant: `validate_counts.py --full` never passes unchecked.
 *
 * scripts/release.sh uses it as a gate. It used to print "OK: Test count
 * (could not parse vitest output -- skipped)" and exit 0 whenever vitest could
 * not run, which is what a checkout without node_modules produces. A run with
 * a failing test has no "Tests N passed" line in that shape either, so it was
 * skipped the same way.
 *
 * The script is driven with a fake `npx` first on PATH, so no test here
 * starts a second vitest.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WORKSPACE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const SCRIPTS_DIR = join(WORKSPACE_ROOT, 'scripts');
const PYTHON = execFileSync('sh', ['-c', 'command -v python3'], { encoding: 'utf-8' }).trim();

const README_WITH_COUNT = 'Strict TypeScript, 12 tests across 3 test files.';

/** Calls check_test_count() alone, so the other README checks stay out of it. */
const DRIVER = [
  'import sys',
  'sys.path.insert(0, sys.argv[1])',
  'import validate_counts as v',
  'v.VITEST_TIMEOUT_SECONDS = 1',
  'v.check_test_count(sys.argv[2])',
  'sys.exit(1 if v.errors else 0)',
].join('\n');

interface FakeVitest {
  readonly output?: string;
  readonly exitCode?: number;
  readonly sleepSeconds?: number;
}

interface RunResult {
  readonly status: number | null;
  readonly stdout: string;
}

let binDir: string;
let invokedMarker: string;

function installFakeNpx(fake: FakeVitest): void {
  const script = [
    '#!/bin/sh',
    `: > "${invokedMarker}"`,
    fake.sleepSeconds === undefined ? '' : `exec /bin/sleep ${fake.sleepSeconds}`,
    `printf '%s\\n' "$FAKE_VITEST_OUTPUT"`,
    `exit ${fake.exitCode ?? 0}`,
  ].join('\n');
  const path = join(binDir, 'npx');
  writeFileSync(path, script);
  chmodSync(path, 0o755);
}

function run(args: readonly string[], fake: FakeVitest): RunResult {
  const result = spawnSync(PYTHON, args, {
    encoding: 'utf-8',
    env: { PATH: binDir, FAKE_VITEST_OUTPUT: fake.output ?? '' },
  });
  return { status: result.status, stdout: result.stdout };
}

function checkTestCount(readme: string, fake?: FakeVitest): RunResult {
  if (fake !== undefined) {
    installFakeNpx(fake);
  }
  return run(['-B', '-c', DRIVER, SCRIPTS_DIR, readme], fake ?? {});
}

describe('validate_counts.py --full test count', () => {
  beforeEach(() => {
    binDir = mkdtempSync(join(tmpdir(), 'validate-counts-'));
    invokedMarker = join(binDir, 'npx-was-invoked');
  });

  afterEach(() => {
    rmSync(binDir, { recursive: true, force: true });
  });

  it('passes when vitest succeeds and the count matches the README', () => {
    const result = checkTestCount(README_WITH_COUNT, {
      output: ' Test Files  3 passed (3)\n      Tests  12 passed (12)',
    });

    expect(result.stdout).toContain('OK: Test count (12)');
    expect(result.status).toBe(0);
  });

  it('fails when the count differs from the README', () => {
    const result = checkTestCount(README_WITH_COUNT, {
      output: '      Tests  11 passed (11)',
    });

    expect(result.stdout).toContain('README says 12, actual is 11');
    expect(result.status).toBe(1);
  });

  it('fails when npx is not on PATH', () => {
    const result = checkTestCount(README_WITH_COUNT);

    expect(result.stdout).toContain('FAIL: Test count — not checked: npx was not found');
    expect(result.status).toBe(1);
  });

  it('fails when vitest does not finish in time', () => {
    const result = checkTestCount(README_WITH_COUNT, { sleepSeconds: 5 });

    expect(result.stdout).toContain('FAIL: Test count — not checked: vitest did not finish');
    expect(result.status).toBe(1);
  });

  it('fails when the vitest output has no summary line', () => {
    const result = checkTestCount(README_WITH_COUNT, { output: 'nothing useful' });

    expect(result.stdout).toContain('FAIL: Test count — not checked: could not parse');
    expect(result.status).toBe(1);
  });

  it('fails when a test fails', () => {
    const result = checkTestCount(README_WITH_COUNT, {
      output: '      Tests  1 failed | 11 passed (12)',
      exitCode: 1,
    });

    expect(result.stdout).toContain('FAIL: Test count — not checked: vitest exited with code 1');
    expect(result.status).toBe(1);
  });

  it('fails when a test file fails although the passed count matches', () => {
    const result = checkTestCount(README_WITH_COUNT, {
      output: ' Test Files  1 failed | 3 passed (4)\n      Tests  12 passed (12)',
      exitCode: 1,
    });

    expect(result.stdout).toContain('FAIL: Test count — not checked: vitest exited with code 1');
    expect(result.status).toBe(1);
  });

  it('fails when the README states no test count', () => {
    const result = checkTestCount('Strict TypeScript.', {
      output: '      Tests  12 passed (12)',
    });

    expect(result.stdout).toContain("FAIL: Test count — no 'N tests across' claim");
    expect(result.status).toBe(1);
  });

  it('exits non-zero from the script itself when --full cannot check', () => {
    const fake = { output: 'nothing useful' };
    installFakeNpx(fake);

    const result = run([join(SCRIPTS_DIR, 'validate_counts.py'), '--full'], fake);

    expect(result.stdout).toContain('FAIL: Test count — not checked');
    expect(result.stdout).not.toContain('All counts match');
    expect(result.status).toBe(1);
  });

  it('does not run vitest without --full', () => {
    const fake = { output: 'nothing useful', exitCode: 1 };
    installFakeNpx(fake);

    const result = run([join(SCRIPTS_DIR, 'validate_counts.py')], fake);

    expect(result.stdout).not.toContain('Test count');
    expect(existsSync(invokedMarker)).toBe(false);
  });
});

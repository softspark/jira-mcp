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
 * The count comes from the JSON report vitest writes to a file, never from
 * what the run prints: a test that logs "Tests 12 passed" must not be able to
 * supply it.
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

/**
 * Python starts slowly when the full suite loads the machine. No case may
 * fail for that reason, so vitest's 5 s default is replaced here and only the
 * timeout case shortens the script's own limit.
 */
const CASE_TIMEOUT_MS = 120_000;
const SHORT_VITEST_LIMIT_SECONDS = 1;

/**
 * Calls check_test_count() alone, so the other README checks stay out of it.
 * The script's vitest limit is changed only when a third argument is given.
 */
const DRIVER = [
  'import sys',
  'sys.path.insert(0, sys.argv[1])',
  'import validate_counts as v',
  'if len(sys.argv) > 3:',
  '    v.VITEST_TIMEOUT_SECONDS = float(sys.argv[3])',
  'v.check_test_count(sys.argv[2])',
  'sys.exit(1 if v.errors else 0)',
].join('\n');

/** The fields of vitest's JSON report the script reads. */
interface VitestReport {
  readonly success: boolean;
  readonly numPassedTests: number;
  readonly numFailedTests?: number;
  readonly numPendingTests?: number;
  readonly numTodoTests?: number;
}

interface FakeVitest {
  /** Written to the `--outputFile` path; a string is written as it is. */
  readonly report?: VitestReport | string;
  /** What the run prints, as a test's own console output would appear. */
  readonly printed?: string;
  readonly exitCode?: number;
  readonly sleepSeconds?: number;
}

interface RunResult {
  readonly status: number | null;
  readonly stdout: string;
}

let binDir: string;
let invokedMarker: string;

function passed(count: number): VitestReport {
  return { success: true, numPassedTests: count, numFailedTests: 0, numPendingTests: 0, numTodoTests: 0 };
}

function installFakeNpx(fake: FakeVitest): void {
  const script = [
    '#!/bin/sh',
    `: > "${invokedMarker}"`,
    fake.sleepSeconds === undefined ? '' : `exec /bin/sleep ${fake.sleepSeconds}`,
    'for arg in "$@"; do',
    '  case "$arg" in --outputFile=*) report_path="${arg#--outputFile=}" ;; esac',
    'done',
    'if [ -n "$FAKE_VITEST_REPORT" ] && [ -n "$report_path" ]; then',
    `  printf '%s' "$FAKE_VITEST_REPORT" > "$report_path"`,
    'fi',
    `printf '%s\\n' "$FAKE_VITEST_PRINTED"`,
    `exit ${fake.exitCode ?? 0}`,
  ].join('\n');
  const path = join(binDir, 'npx');
  writeFileSync(path, script);
  chmodSync(path, 0o755);
}

function run(args: readonly string[], fake: FakeVitest): RunResult {
  const report = typeof fake.report === 'string' ? fake.report : JSON.stringify(fake.report ?? '');
  const result = spawnSync(PYTHON, args, {
    encoding: 'utf-8',
    env: {
      PATH: binDir,
      FAKE_VITEST_REPORT: fake.report === undefined ? '' : report,
      FAKE_VITEST_PRINTED: fake.printed ?? '',
    },
  });
  return { status: result.status, stdout: result.stdout };
}

function checkTestCount(readme: string, fake?: FakeVitest, limitSeconds?: number): RunResult {
  if (fake !== undefined) {
    installFakeNpx(fake);
  }
  const limit = limitSeconds === undefined ? [] : [String(limitSeconds)];
  return run(['-B', '-c', DRIVER, SCRIPTS_DIR, readme, ...limit], fake ?? {});
}

describe('validate_counts.py --full test count', { timeout: CASE_TIMEOUT_MS }, () => {
  beforeEach(() => {
    binDir = mkdtempSync(join(tmpdir(), 'validate-counts-'));
    invokedMarker = join(binDir, 'npx-was-invoked');
  });

  afterEach(() => {
    rmSync(binDir, { recursive: true, force: true });
  });

  it('passes when vitest succeeds and the count matches the README', () => {
    const result = checkTestCount(README_WITH_COUNT, { report: passed(12) });

    expect(result.stdout).toContain('OK: Test count (12)');
    expect(result.status).toBe(0);
  });

  it('fails when the count differs from the README', () => {
    const result = checkTestCount(README_WITH_COUNT, { report: passed(11) });

    expect(result.stdout).toContain('README says 12, actual is 11');
    expect(result.status).toBe(1);
  });

  it('ignores a summary-like line printed by the run when there is no report', () => {
    const result = checkTestCount(README_WITH_COUNT, { printed: 'Tests 12 passed' });

    expect(result.stdout).toContain('FAIL: Test count — not checked: vitest wrote no report');
    expect(result.status).toBe(1);
  });

  it('takes the count from the report, not from a line printed before the summary', () => {
    const result = checkTestCount(README_WITH_COUNT, {
      printed: 'Tests 12 passed\n Test Files  3 passed (3)\n      Tests  11 passed (11)',
      report: passed(11),
    });

    expect(result.stdout).toContain('README says 12, actual is 11');
    expect(result.status).toBe(1);
  });

  it('counts passed tests only and names the skipped and todo ones', () => {
    const result = checkTestCount(README_WITH_COUNT, {
      report: { success: true, numPassedTests: 12, numFailedTests: 0, numPendingTests: 2, numTodoTests: 1 },
    });

    expect(result.stdout).toContain('OK: Test count, 3 skipped or todo not counted (12)');
    expect(result.status).toBe(0);
  });

  it('fails when the README counts a skipped test as a test', () => {
    const result = checkTestCount(README_WITH_COUNT, {
      report: { success: true, numPassedTests: 11, numFailedTests: 0, numPendingTests: 1, numTodoTests: 0 },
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
    const result = checkTestCount(README_WITH_COUNT, { sleepSeconds: 60 }, SHORT_VITEST_LIMIT_SECONDS);

    expect(result.stdout).toContain('FAIL: Test count — not checked: vitest did not finish');
    expect(result.status).toBe(1);
  });

  it('fails when the report is not JSON', () => {
    const result = checkTestCount(README_WITH_COUNT, { report: 'nothing useful' });

    expect(result.stdout).toContain('FAIL: Test count — not checked: the vitest report is not valid');
    expect(result.status).toBe(1);
  });

  it('fails when the report has no passed count', () => {
    const result = checkTestCount(README_WITH_COUNT, { report: '{"success": true}' });

    expect(result.stdout).toContain('FAIL: Test count — not checked: the vitest report is not valid');
    expect(result.status).toBe(1);
  });

  it('fails when a test fails', () => {
    const result = checkTestCount(README_WITH_COUNT, {
      report: { success: false, numPassedTests: 11, numFailedTests: 1 },
      exitCode: 1,
    });

    expect(result.stdout).toContain('FAIL: Test count — not checked: vitest exited with code 1');
    expect(result.status).toBe(1);
  });

  it('fails when a test file fails although the passed count matches', () => {
    const result = checkTestCount(README_WITH_COUNT, {
      report: { success: false, numPassedTests: 12, numFailedTests: 0 },
      exitCode: 1,
    });

    expect(result.stdout).toContain('FAIL: Test count — not checked: vitest exited with code 1');
    expect(result.status).toBe(1);
  });

  it('fails when the report says the run failed although vitest exited 0', () => {
    const result = checkTestCount(README_WITH_COUNT, {
      report: { ...passed(12), success: false },
    });

    expect(result.stdout).toContain('FAIL: Test count — not checked: the vitest report says the run failed');
    expect(result.status).toBe(1);
  });

  it('fails when the README states no test count', () => {
    const result = checkTestCount('Strict TypeScript.', { report: passed(12) });

    expect(result.stdout).toContain("FAIL: Test count — no 'N tests across' claim");
    expect(result.status).toBe(1);
  });

  it('exits non-zero from the script itself when --full cannot check', () => {
    const fake = { printed: 'Tests 12 passed' };
    installFakeNpx(fake);

    const result = run([join(SCRIPTS_DIR, 'validate_counts.py'), '--full'], fake);

    expect(result.stdout).toContain('FAIL: Test count — not checked');
    expect(result.stdout).not.toContain('All counts match');
    expect(result.status).toBe(1);
  });

  it('does not run vitest without --full', () => {
    const fake = { exitCode: 1 };
    installFakeNpx(fake);

    const result = run([join(SCRIPTS_DIR, 'validate_counts.py')], fake);

    expect(result.stdout).not.toContain('Test count');
    expect(existsSync(invokedMarker)).toBe(false);
  });
});

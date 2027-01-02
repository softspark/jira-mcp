---
title: "SOP: Post-Release Testing"
category: procedures
service: jira-mcp
tags: [sop, verification, release, smoke-test, install, qa, post-release, jira-api, confluence-api, provenance, supply-chain]
version: "1.16.0"
created: "2026-04-13"
last_updated: "2027-01-02"
description: "End-to-end smoke test after publishing a release of the Atlassian MCP workspace — npm install verification, CLI smoke tests, MCP server verification, live Jira API tests against KAN, live Confluence API tests against the default space, supply-chain verification (provenance, npm audit signatures), and cleanup."
---

# SOP: Post-Release Testing

End-to-end smoke test after publishing a release. One tag ships both
`@softspark/jira-mcp` and `@softspark/confluence-mcp`, so both are verified
here. Covers all critical paths from the user's perspective, including live
Jira and Confluence API operations.

**Run this SOP after:**
- The [Release Creation SOP](sop-release.md) completes and CI publishes to npm
- `npm view @softspark/jira-mcp version` returns the expected version

**Prerequisites:**
- Node.js >= 18
- npm CLI access
- The target version has been published to npm
- Access to the test Jira instance (see below)

**Test Jira Instance:**
- **Project:** `KAN`
- **URL:** `https://softspark.atlassian.net`
- **Board:** `https://softspark.atlassian.net/jira/software/projects/KAN/boards/1`
- **Language:** `pl`
- **Purpose:** Dedicated sandbox for smoke tests. Safe to create/modify/delete tasks.

**Time:** 10-15 minutes

---

## Quick Checklist (TL;DR)

```bash
VERSION="X.Y.Z"

# Phase 1: Install
npm install -g @softspark/jira-mcp@$VERSION @softspark/confluence-mcp@$VERSION
jira-mcp --version && confluence-mcp --version

# Phase 2: CLI
jira-mcp config list-projects  # KAN should be listed

# Phase 3: MCP Server
echo '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | jira-mcp serve 2>/dev/null

# Phase 4: Live Jira API (via MCP tools against KAN project)
# → create_task → get_task_details → update_task → add_task_comment
# → add_templated_comment → get_task_statuses → update_task_status
# → reassign_task → log_task_time → get_task_time_tracking
# → sync_tasks → read_cached_tasks → search_tasks
# → get_project_language → list_comment_templates

# Phase 5: Supply-chain verification (provenance + audit signatures)
npm view "@softspark/jira-mcp@$VERSION" --json | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['dist']['attestations']['provenance']['predicateType']=='https://slsa.dev/provenance/v1'; print('PROVENANCE OK')"
# Use the temporary project and lockfile from Step 5.2 for signature verification.

# Phase 4b: Live Confluence API (read-only plus one comment; never edits a page)
# → get_space_language → list_page_templates → search_pages → get_page
# → get_page (body_format: storage) → update_page with markdown MUST be refused
# → get_page_comments → add_page_comment → inline anchor check → labels/attachments

# Phase 6: Cleanup (test task to Done in KAN, keep both binaries installed)
```

---

## Phase 1: npm Install Verification

### Step 1.1: Install/Update the Published Version

```bash
npm install -g @softspark/jira-mcp@X.Y.Z
```

- [ ] Installation completes without errors
- [ ] No `WARN` messages about peer dependencies
- [ ] No `ERR!` messages

> **Note:** The global install is kept permanently for ad-hoc CLI usage. Do NOT uninstall after testing.

### Step 1.2: Verify Installed Version

```bash
jira-mcp --version
```

- [ ] Output shows `X.Y.Z` (the exact version just released)

### Step 1.3: Verify Binary Location

```bash
which jira-mcp
```

- [ ] Output points to the global npm bin path (e.g., `~/.nvm/versions/node/vNN/bin/jira-mcp`)

### Step 1.4: Verify Package Contents

```bash
npm list -g @softspark/jira-mcp
```

- [ ] Shows `@softspark/jira-mcp@X.Y.Z`
- [ ] No `MISSING` or `INVALID` markers

---

## Phase 2: CLI Smoke Tests

### Step 2.1: Help Output

```bash
jira-mcp --help
```

- [ ] Help text is displayed without errors
- [ ] All subcommands are listed (serve, config, create, create-monthly, cache)
- [ ] No stack traces or unhandled errors

### Step 2.2: Verify KAN Project Configuration

```bash
jira-mcp config list-projects
```

- [ ] Output includes the `KAN` project
- [ ] URL shows `https://softspark.atlassian.net`
- [ ] Language shows `pl`
- [ ] No errors or stack traces

---

## Phase 3: MCP Server Verification

### Step 3.1: Start Server (Brief)

Test that the MCP server starts without crashing:

```bash
echo '{}' | timeout 5 jira-mcp serve || true
```

- [ ] Server starts without immediate crash
- [ ] No unhandled exception or stack trace on startup
- [ ] Process exits cleanly after timeout (or after processing the empty input)

### Step 3.2: Verify Tool List

If the server supports a tool listing command:

```bash
echo '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | jira-mcp serve 2>/dev/null
```

- [ ] Response contains a JSON-RPC result
- [ ] Tool list matches the full set registered in `src/tools/definitions.ts` (compare names, not a hardcoded count; includes `sync_tasks`, `create_task`, `delete_task`, `delete_comment`, `create_monthly_tasks`, `list_task_templates`, and the rest)
- [ ] No error response

> **Note:** the plain `tools/list` echo only works after the MCP initialize
> handshake. Send three lines: `initialize`, `notifications/initialized`,
> then `tools/list` (see the v1.6.0 test run for a working snippet).

---

## Phase 4: Live Jira API Tests

All tests run against the **KAN** project (`https://softspark.atlassian.net`).
Use MCP tools (via Claude or direct JSON-RPC). A single test task is created and used throughout.

### Step 4.1: Get Project Language

```
get_project_language({ project_key: "KAN" })
```

- [ ] Returns `language: "pl"`
- [ ] No errors

### Step 4.2: List Comment Templates

```
list_comment_templates()
```

- [ ] Returns template list with IDs: `status-update`, `blocker-notification`, `handoff-transition`, etc.
- [ ] Each template shows required variables

### Step 4.3: Create Test Task

```
create_task({
  project_key: "KAN",
  summary: "[SMOKE TEST] Test task vX.Y.Z (do usunięcia)",
  description: "Automatyczny test po wydaniu wersji X.Y.Z.\n\nMożna bezpiecznie usunąć.",
  type: "Task",
  priority: "Low",
  labels: ["smoke-test"]
})
```

- [ ] Task created successfully, returns task key (e.g. `KAN-42`)
- [ ] No errors

> **Save the returned `task_key`** — it is used in all subsequent steps as `KAN-XX`.

### Step 4.4: Get Task Details

```
get_task_details({ task_key: "KAN-XX" })
```

- [ ] Returns full task with summary, description (as markdown), status, priority, labels
- [ ] Description matches what was set in Step 4.3
- [ ] Language field shows `pl`

### Step 4.5: Update Task Fields

```
update_task({
  task_key: "KAN-XX",
  summary: "[SMOKE TEST] Zaktualizowany task vX.Y.Z",
  priority: "Medium",
  labels: ["smoke-test", "updated"]
})
```

- [ ] Returns success with `updated_fields` listing changed fields
- [ ] No errors

### Step 4.6: Add Markdown Comment

```
add_task_comment({
  task_key: "KAN-XX",
  comment: "## Smoke test\n\nKomentarz testowy z **markdown**.\n\n- Punkt 1\n- Punkt 2",
  user_approved: true
})
```

- [ ] Comment added, returns comment ID
- [ ] No ADF conversion errors

Since 1.19.0, also post one comment with a mention: `@<your-email>` plus the
same address in backticks.

- [ ] The returned `body` shows `[@Name|~accountid:...]` for the first one and
  the code span unchanged
- [ ] An unknown `@address` fails the call and no comment is created

### Step 4.7: Add Templated Comment

```
add_templated_comment({
  task_key: "KAN-XX",
  template_id: "status-update",
  variables: {
    "completed": "Smoke test faz 1-3",
    "next_steps": "Weryfikacja API",
    "blockers": "Brak"
  },
  user_approved: true
})

> The comment guard rejects both calls without `user_approved: true`. Running
> this SOP is the approval: the comment text is fixed by the procedure and the
> target is a sandbox project.
```

- [ ] Templated comment added successfully
- [ ] No missing variable errors

> **The built-in comment templates are English-only.** On KAN, whose configured
> language is `pl`, this step posts a comment headed "Status Update /
> Completed / Next Steps / Blockers". That is expected here, because the step
> is testing template rendering rather than producing content anyone reads.
> Outside a smoke test, prefer `markdown` over `template_id` on a project whose
> language is not English, or the language-first rule is broken by the
> template itself.

### Step 4.8: Get Available Statuses

```
get_task_statuses({ task_key: "KAN-XX" })
```

- [ ] Returns list of valid transitions from current status
- [ ] At least one transition is available (e.g. "In Progress")

### Step 4.9: Change Task Status

Using a valid transition from Step 4.8:

```
update_task_status({ task_key: "KAN-XX", status: "In Progress" })
```

- [ ] Status changed successfully
- [ ] No "invalid transition" error

### Step 4.10: Reassign Task

```
reassign_task({ task_key: "KAN-XX", assignee_email: "<your-email>" })
```

- [ ] Task reassigned successfully
- [ ] No `INVALID_INPUT` error about the e-mail address

Then unassign:

```
reassign_task({ task_key: "KAN-XX" })
```

- [ ] Task unassigned successfully

### Step 4.11: Log Time

```
log_task_time({
  task_key: "KAN-XX",
  time_spent: "15m",
  comment: "Smoke test po wydaniu"
})
```

- [ ] Time logged, returns worklog ID
- [ ] No errors

### Step 4.12: Get Time Tracking

```
get_task_time_tracking({ task_key: "KAN-XX" })
```

- [ ] Returns time tracking info with `time_spent` showing at least `15m`
- [ ] No errors

### Step 4.13: Sync Tasks

```
sync_tasks({ project_key: "KAN", jql: "project = KAN ORDER BY updated DESC" })
```

The `jql` is required here. Without it `sync_tasks` pulls `assignee = <me>`,
and step 4.10 has just unassigned the test task, so the sync reports 0 tasks
and step 4.14 fails with "not found in cache".

- [ ] Sync completes, reports number of synced tasks (at least 1)
- [ ] No authentication or connection errors

### Step 4.14: Read Cached Tasks

```
read_cached_tasks({ task_key: "KAN-XX" })
```

- [ ] Returns the test task from cache
- [ ] Status reflects the change from Step 4.9
- [ ] `creator` and `reporter` are set (v1.16.0+)

### Step 4.15: Search Tasks

```
search_tasks({
  jql: "project = KAN AND labels = smoke-test ORDER BY created DESC",
  max_results: 5,
  project_key: "KAN"
})
```

- [ ] Returns results including the test task
- [ ] No errors

---

## Phase 4b: Live Confluence API Tests

The workspace publishes two packages and one tag releases both, so a release is
not verified until both have been exercised against a live site. These steps
mirror Phase 4 for `@softspark/confluence-mcp`.

**Test space:** whichever space is configured as `default_space`. Unlike KAN
there is no dedicated sandbox, so **every step below is non-destructive**: the
only write is a comment, and the refusal checks deliberately fail before
touching anything. Do not create or edit pages in a real space as a smoke test.

### Step 4b.1: Space language and format

```
get_space_language({})
```

- [ ] Returns the configured `language` and `body_format`
- [ ] `body_format` matches what `confluence-mcp space list` shows

### Step 4b.2: List page templates

```
list_page_templates({ all_formats: true })
```

- [ ] Returns the shipped templates with their ids, formats and variables
- [ ] Without `all_formats`, the list is filtered to the space's own format

### Step 4b.3: Search

```
search_pages({ text: "<a word that exists in the space>" })
```

- [ ] Returns hits with absolute URLs under `/wiki/`
- [ ] Excerpts carry no raw HTML tags

### Step 4b.4: Read a page

```
get_page({ page_id: "<an existing page>" })
```

- [ ] Returns the body, the version number and `page.hasStorageMarkup`
- [ ] A page authored in the Confluence editor reports `page.hasStorageMarkup: true`

### Step 4b.5: Read the same page as storage

```
get_page({ page_id: "<same page>", body_format: "storage" })
```

- [ ] Returns Confluence XHTML, not markdown
- [ ] The explicit `body_format` overrides the space setting

### Step 4b.6: The markup guard refuses a destructive write

```
update_page({ page_id: "<a page with macros>", content: "# overwrite" })
```

- [ ] Fails with `MARKUP_LOSS_REFUSED`
- [ ] The message names storage as the alternative
- [ ] **Re-read the page and confirm its version number did not change**

This is the most important assertion in this phase. The guard exists because a
markdown round-trip keeps the prose and silently deletes every macro, page link
and attachment reference. A release where this refusal stops working can
destroy a space.

### Step 4b.7: Comments

```
get_page_comments({ page_id: "<the same page>" })
add_page_comment({ page_id: "...", comment: "Smoke test po wydaniu vX.Y.Z", user_approved: true })
```

- [ ] Existing comments come back as markdown
- [ ] The new comment is created and returns an id

### Step 4b.8: Inline comment anchor check

```
add_page_inline_comment({ page_id: "...", comment: "x", text_selection: "<text not on the page>", user_approved: true })
```

- [ ] Fails, saying the text does not appear in the page
- [ ] No comment is created

### Step 4b.9: Labels and attachments

```
get_page_labels({ page_id: "..." })
list_attachments({ page_id: "..." })
```

- [ ] Both return without error
- [ ] Attachment entries carry absolute download URLs

### Step 4b.10: Cleanup

- [ ] Delete the comment added in 4b.7, or leave it if the space tolerates it
- [ ] No page was created, edited or deleted by this phase

---

## Phase 5: Supply-Chain Verification (v2.8.0+)

Every public `@softspark/*` release MUST ship with a SLSA provenance attestation
and pass npm signature verification. An unsigned release is a regression and
MUST be deprecated + re-published.

### Step 5.1: Provenance Attestation (SLSA v1)

```bash
npm view "@softspark/jira-mcp@X.Y.Z" --json \
  | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['dist']['attestations']['provenance']['predicateType']=='https://slsa.dev/provenance/v1'; print('PROVENANCE OK')"
```

- [ ] Output: `PROVENANCE OK`
- [ ] Exit code 0
- [ ] No `AssertionError` or `KeyError` (missing attestation block)

### Step 5.2: npm Audit Signatures

Verify the chain of trust in a temporary project that installs the release
as a dependency. The global package directory has no consumer lockfile and
cannot prove that the release itself was audited:

```bash
JIRA_AUDIT_DIR=$(mktemp -d)
cd "$JIRA_AUDIT_DIR"
npm init -y
npm install "@softspark/jira-mcp@X.Y.Z" --ignore-scripts
npm audit signatures --registry https://registry.npmjs.org
```

- [ ] Exit code 0
- [ ] Report lists `@softspark/jira-mcp@X.Y.Z` with `verified` status
- [ ] No `invalid` or `missing` entries for the new release

### Step 5.3: Provenance on npm Web UI (Optional Cross-Check)

Open `https://www.npmjs.com/package/@softspark/jira-mcp` and verify the
"Provenance" badge appears next to the new version.

- [ ] "Provenance" badge visible for vX.Y.Z

**If any step fails:** Deprecate the release, fix `.github/workflows/publish.yml`,
bump the patch version, and re-run the [Release Creation SOP](sop-release.md).

```bash
npm deprecate "@softspark/jira-mcp@X.Y.Z" "Missing provenance attestation. Use vA.B.C instead."
```

---

## Phase 6: Cleanup

### Step 6.1: Move Test Task to Done

```
update_task_status({ task_key: "KAN-XX", status: "Done" })
```

- [ ] Task moved to Done

### Step 6.2: Delete Test Task from Jira

Go to `https://softspark.atlassian.net/browse/KAN-XX` and delete the task manually, or leave it in Done with the `smoke-test` label for audit trail.

- [ ] Test task cleaned up or marked as Done with `smoke-test` label

### Step 6.3: Verify No Side Effects

```
jira-mcp config list-projects
```

- [ ] KAN project still configured
- [ ] No other projects affected

> **Do NOT uninstall `jira-mcp`** — the global install is kept for ad-hoc usage.

---

## Failures and Escalation

### Phase 1 Failures (Install)

| Symptom | Likely Cause | Action |
|---------|-------------|--------|
| `npm ERR! 404 Not Found` | Package not published yet | Wait for CI to complete; check workflow status |
| `npm ERR! code EACCES` | Permission issue | Use `sudo` or fix npm prefix permissions |
| Version mismatch | Stale npm cache | Run `npm cache clean --force` and retry |
| Peer dependency warnings | Incompatible Node.js version | Verify Node.js >= 18 |

### Phase 2 Failures (CLI)

| Symptom | Likely Cause | Action |
|---------|-------------|--------|
| `jira-mcp: command not found` | Binary not in PATH | Check `npm config get prefix` and add `bin/` to PATH |
| `--help` shows error | Missing `commander` dependency | Check `package.json` files array includes `dist/` |
| KAN not in project list | Config was reset or removed | Re-add: `jira-mcp config add-project KAN https://softspark.atlassian.net` |

### Phase 3 Failures (MCP Server)

| Symptom | Likely Cause | Action |
|---------|-------------|--------|
| Immediate crash on `serve` | Missing dependency at runtime | Run `npm ls` in install path to check for missing deps |
| No tool list in response | MCP SDK initialization error | Check `@modelcontextprotocol/sdk` version compatibility |
| Timeout with no response | Server hangs on stdin | Check stdio transport configuration |

### Phase 4 Failures (Live Jira API)

| Symptom | Likely Cause | Action |
|---------|-------------|--------|
| `JIRA_AUTH` error | Invalid or expired credentials | Run `jira-mcp config set-credentials` and re-enter API token |
| `JIRA_PERMISSION` on create | No create permission in KAN | Check project permissions in Jira admin |
| `JIRA_CONNECTION` error | Network issue or wrong URL | Verify `https://softspark.atlassian.net` is reachable |
| Invalid transition error | Workflow changed in KAN | Run `jira-mcp cache sync-workflows` and check available transitions |
| `INVALID_INPUT` about the e-mail address on reassign | Address does not match exactly one Jira user, or the account lacks *Browse users and groups* | Check the address and the global permission |
| Task not in cache after sync | Sync filtered it out | Check JQL filter in `sync_tasks` call |

### Phase 5 Failures (Supply-Chain)

| Symptom | Likely Cause | Action |
|---------|-------------|--------|
| `KeyError: 'attestations'` | `--provenance` not passed in publish workflow | Fix `.github/workflows/publish.yml`, deprecate bad version, re-release |
| `predicateType` mismatch | Non-SLSA attestation | Same as above — only SLSA v1 is accepted |
| `id-token` permission error in CI logs | Missing `id-token: write` in `permissions:` block | Add permission, deprecate, re-release |
| `npm audit signatures` reports `invalid` | Tampered payload or wrong registry | Investigate npm registry status, deprecate if compromised |
| No Provenance badge on npmjs.com | Publishing account not enrolled or network delay | Wait 5 min, refresh; if still missing, check publisher trust settings |

### Escalation

If any phase fails and the cause is not listed above:

1. Check CI publish workflow logs: `gh run list --workflow=publish.yml --repo softspark/jira-mcp`
2. Check npm package contents: `npm pack @softspark/jira-mcp@X.Y.Z --dry-run`
3. Open an issue: `gh issue create --repo softspark/jira-mcp --title "Release vX.Y.Z verification failure" --body "<details>"`
4. If critical: follow the Rollback section in the [Release Creation SOP](sop-release.md)

---

## Success Criteria

| Phase | Criterion |
|-------|-----------|
| Install | `npm install -g` succeeds, `--version` shows correct version |
| CLI | `--help` displays commands, `config list-projects` shows KAN |
| MCP Server | `serve` starts without crash, tool list matches `src/tools/definitions.ts` |
| Live Jira API | Every task-management MCP tool executes successfully against KAN project |
| Live Confluence API | Reads, templates and the markup guard verified against the default space, with no page created or edited |
| Supply-chain | Provenance attestation present (SLSA v1), `npm audit signatures` passes |
| Cleanup | Test task in Done/deleted, both binaries still installed globally |

All seven phases must pass for the release to be considered verified.

## Notes from executed runs

Two things the literal commands above get wrong on the real instance:

- **Workflow status names are localised.** Step 4.9 shows `"In Progress"`, but
  KAN's workflow is Polish: `Do zrobienia`, `W toku`, `In Review`, `Gotowe`.
  Always take the name from `get_task_statuses` rather than the example.
- **A fresh tarball can 404 for several minutes.** Phase 1 installs the version
  just published, and on 1.14.2 that failed with `404 tarball, folder, http url,
  or git url` for about seven minutes while `npm view` already reported the
  version, its `fileCount`, its signature and its provenance, and `dist-tags`
  already pointed `latest` at it. It is npm CDN propagation, not the package.
  Poll the tarball URL rather than re-publishing or rolling back, and check that
  the previous version still serves 200 to confirm the problem is not local.
- **Both packages must be installed globally.** Phase 1 covers
  `@softspark/jira-mcp`; since v1.12.0 it must also install
  `@softspark/confluence-mcp` at the same version. A smoke test run from a
  temporary directory validates the tarball, not the global install the CLI
  actually uses.
- **`create_task` answers `issue_key`, not `task_key`.** A script that reads
  the wrong field sees no key after a successful create; search for the task
  before creating it again.
- **KAN can be down for billing.** On 2026-10-27 softspark.atlassian.net
  answered 503 (subscription deactivated). Phase 4 waits for KAN; it is not
  moved to a client project.

## Verification on 2026-11-06 (1.19.0)

Published 1.19.0 (user mentions via `@email` and `[~accountid:ID]`, reads
that keep the account id). Full run on KAN-160, including the mention checks
added to Step 4.6; Confluence read-only on DemoShop. A notification to another
user is still unverified, KAN has one account. See
[the executed record](release-verification-20261106.md).

## Verification on 2026-10-27 (1.18.0, 1.18.1 and 1.18.2)

Published 1.18.0 (comment and worklog `visibility`, Service Management
`internal` notes, `default_comment`). Phase 4 ran on KAN after the outage
above, including the new parameters. The run found that `get_page` docs named
`has_storage_markup` while the response carries `page.hasStorageMarkup`;
1.18.1 fixes the docs. The `ai-toolkit update` that followed exposed a 404 on
the documented hook URL and a comment-approval preview without the audience;
1.18.2 fixes both. When a release changes who can read a comment, check the
hook output too: pipe a tool call into `jira-mcp hook comment-approval`.
Internal notes are still unverified on a real service project. See
[the executed record](release-verification-20261027.md).

## Verification on 2026-09-18 (1.16.0)

Published 1.16.0 (`creator` and `reporter` on every task read). Full run
against KAN and DemoShop from a configured machine. It caught the step 4.13
ordering problem fixed above: a default sync after the unassign in 4.10 finds
nothing. See [the executed record](release-verification-20260918.md).

Published 1.16.1 the same day (argument checks answer `INVALID_INPUT` instead
of `UNKNOWN_ERROR`). The run added four calls built to be rejected after step
4.15 and checked both their `code` and that the test task's comment count had
not moved. Worth repeating whenever a release touches validation: a rejected
call that still writes is the failure that matters, and only a live run shows
it. See [the executed record](release-verification-20260918-v1161.md).

## Verification on 2026-09-09 (1.14.0, 1.14.1 and 1.14.2)

Published 1.14.0 (translated comment templates and the locale installer), then
1.14.1 for what this run caught: `jira-mcp --help` did not list either new
command, because the listing is a hand-written epilogue that nothing checked.
A test now walks the registered command tree and fails on that drift. The run
also found the Confluence tool count stale in `CLAUDE.md` (30 against 31 live).
1.14.2 extends the same guard to `confluence-mcp`, which has the same
hand-written listing, and is where the tarball 404 above was observed.
See [the executed record](release-verification-20260909-v1141.md).

## Verification on 2026-09-09 (1.12.0 and 1.13.0)

Published 1.12.0 (workspace split) and 1.13.0. First full post-release run
since 1.6.0; it is what exposed the three drift items above. See
[the executed record](release-verification-20260909.md).

## Verification on 2026-09-06

Published 1.11.0: exact release-head CI and publish workflow passed;
registry version, provenance, cryptographic signatures and installed CLI smoke
were verified. See [the executed publication record](release-verification-20260906.md#published-1110).

The published 1.10.0 package was checked separately from the unshipped
1.11.0 candidate. See [the execution record](release-verification-20260906.md)
for completed checks and remaining release checks.

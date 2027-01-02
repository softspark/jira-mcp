# jira-mcp

## Overview
Stdio MCP server (`@softspark/jira-mcp`) that lets AI agents and MCP clients (Claude Code, Cursor) drive Jira across multiple instances: sync, read, search, comment, transition status, log time, reassign, create, and delete tasks, with markdown to ADF conversion and a local task cache.

**This repo is an npm workspace with three packages:**

| Path | Package | Published |
|---|---|---|
| `packages/core` | `@softspark/atlassian-mcp-core` | no, bundled into both servers |
| `packages/jira-mcp` | `@softspark/jira-mcp` | yes, bin `jira-mcp` |
| `packages/confluence-mcp` | `@softspark/confluence-mcp` | yes, bin `confluence-mcp` |

Both servers share config.json, credentials.json, the ADF layer, the HTTP client and the error hierarchy via `core`, and keep separate tool lists on purpose: merging them would put near-homonyms (`search_tasks`/`search_pages`) in one list and degrade tool selection. `packages/core/tests/tool-name-collisions.test.ts` asserts they never overlap. See `kb/reference/confluence.md`.

## Tech Stack
- **Language**: TypeScript, strict mode, ESM, Node >= 18. No `any`, `import type` for types, `.js` import specifiers, `moduleResolution: bundler`.
- **Framework**: `@modelcontextprotocol/sdk` (server) and `commander` (CLI). Zod for schema validation, tsup for build, Vitest for tests, ESLint for lint.
- **Database**: none. Config, credentials, cache, and templates are JSON files under `~/.softspark/jira-mcp/`. The Jira REST API is the system of record; the cache is a local read mirror.

## Commands
```bash
npm run dev          # run the CLI from source (tsx src/cli.ts)
npm test             # vitest run     (test:coverage for the 70% gate, test:watch to iterate)
npm run lint         # eslint src/ tests/   (lint:fix to autofix)
npm run typecheck    # tsc --noEmit
npm run build        # tsup, flat-bundles src into dist/
# pre-commit gate:
npm run typecheck && npm run lint && npm test && npm run build
```

## Key Conventions
Only the non-obvious rules live here. Full agent rules in `rules/jira-mcp.md` and `AGENTS.md`; deep docs in `kb/`.

- **Fixed config path**: everything persistent is under `~/.softspark/jira-mcp/` via `GLOBAL_CONFIG_DIR` (src/config/paths.ts). No env vars and no manual paths in MCP client setup.
- **Project key routes the instance**: the Jira project key selects which instance and credentials are used (multi-instance map in `config.json`). One key maps to exactly one instance.
- **Space key routes Confluence**: a page id carries no space, so `space_key` routes instead, falling back to `default_space` then to the only configured space. Several spaces with no default is an error, never a guess.
- **Confluence space keys are not Jira project keys**: they keep the case they were created with (`DemoShop`, `DemoDocs`, `DEMOapp`) and personal spaces start with `~`. Never apply the uppercase-only project-key rule to them.
- **Page templates**: `templates-system/pages/*.md`, same JSON-frontmatter format as Jira's, plus a `format` field. `list_page_templates` filters to the space format, because a storage template cannot render into a markdown space.
- **Config writers spread, never rebuild**: config.json holds both `projects` and `spaces`. A command that lists its fields explicitly when saving deletes the other product's section. Always `{ ...config, <field> }`.
- **Confluence uses two API versions**: v2 for CRUD, v1 for CQL search, label writes, restrictions, multipart upload and cross-space moves. v2 does not expose those. Do not consolidate.
- **One HTTP client for both products**: `src/http/atlassian-client.ts` owns auth, retry, backoff and empty bodies. Connectors inject only a status-to-error mapper. Do not reintroduce a private `fetch` loop in a connector.
- **Restrictions replace, they never merge**: an empty `set_page_restrictions` clears them and exposes the page, so it is guarded. Clearing needs DELETE; an empty PUT leaves the records in place.
- **Inline comments verify their anchor**: the passage is counted in the page body before the write, because a wrong match count silently anchors to the wrong text.
- **Whiteboard content is not reachable over REST**: only the container. Never report having written whiteboard content.
- **Confluence body format is per space**: `format: "markdown" | "storage"` in config.json (`confluence-mcp space set-format`), with `default_format` as fallback. `storage` means the space's pages are Confluence XHTML: reads default to storage and markdown writes are refused. ADF (`atlas_doc_format`, `body.value` is a JSON *string*) backs the markdown path.
- **Only the destructive direction is blocked**: storage into a markdown space is fine, markdown into a storage space is not. An explicit `body_format` on a read still wins over the setting. `update_page` also reads storage first, writes an untouched body back verbatim, and refuses markdown over a macro-bearing page (`MARKUP_LOSS_REFUSED`). Never "simplify" those guards away: a real space is mostly storage.
- **Path constants belong to the package that owns the files**: `PACKAGE_ROOT_DIR` walks up to the nearest package.json, so resolving it from `core` finds the wrong package and `templates-system/` goes missing. Shared roots live in `core/src/config/paths.ts`; Jira's live in `jira-mcp/src/paths.ts`, which re-exports the shared ones so the package has exactly one paths module to mock in tests.
- **Confluence updates are read-modify-write**: an update must carry the full title, body and `version + 1`. A stale version raises `VersionConflictError`; re-read and reapply rather than retrying.
- **Language first**: call `get_project_language(projectKey)` (or read `language` from `get_task_details`) before writing any comment, description, or task. Write content in the project's configured language. Never assume Polish or English.
- **ADF round-trip never throws**: `markdownToAdf()` on writes, `adfToMarkdown()` on reads. Malformed input degrades gracefully instead of raising.
- **A user search hit is not a match**: `/rest/api/3/user/search` also matches prefixes and display names. `JiraConnector.findUser` accepts only one exact address, or a sole result with a hidden address, and answers every refusal with the same `InvalidInputError` sentence. Callers pass it on unchanged and never add the address.
- **Dual-write**: after a Jira mutation, update the local cache, then return the API result.
- **Guarded destructive ops**: dry-run is the default and the CLI needs `--execute`. `delete_task` (creator only) and `delete_comment` (author only) also require `user_approved=true`.
- **Time format**: `"2h 30m"`, hours and minutes only, never days.
- **Status transitions**: call `get_task_statuses` first; only the offered transitions are valid for that issue.
- **Tempo speaks ids, people speak keys**: Tempo REST API v4 returns only `issue.id` and `author.accountId`, so `TempoOperations` joins every result against Jira (`issue/bulkfetch`, `user/bulk`) and resolves filters the other way before asking Tempo. The Tempo token lives in credentials.json as `tempo_token` beside the Jira token it belongs to and is never inherited across entries; `InstancePool.getTempoClient` raises `TEMPO_NOT_CONFIGURED` before any network call. `TempoClient` reuses `AtlassianHttpClient` with a Bearer header, and its paths are relative without a leading slash so the `/4` version segment survives URL resolution.
- **Supply-chain hygiene**: `commander` is the only runtime dependency; everything else (Zod included) is bundled into `dist/` by tsup. No install scripts (`ignore-scripts`).
- **`ignore-scripts=true` kills every npm lifecycle hook here, not just install ones**: a `prebuild` or `pretest` in package.json looks correct and never runs. Chain the step into the script itself (`"test": "node scripts/x.mjs && vitest run"`).
- **`files` patterns resolve inside the package directory, and a pattern matching nothing is dropped silently**: that is why the root CHANGELOG.md is copied into each package by `scripts/sync-changelog.mjs` rather than merely listed. A symlink does not work, `npm pack` skips it. `packages/core/tests/packaging.test.ts` guards both. See `kb/reference/build-and-packaging.md`.
- **Layered, deps point down only**: types/config, then infrastructure (`connector`, `cache`, `adf`, `templates`), then business logic (`operations`, `bulk`), then entry points (`tools`, `cli`, `server.ts`).
- **DI for tests**: handlers take an optional `deps` parameter so tests inject fakes (`packages/jira-mcp/tests/fixtures/mocks.ts`). Tests never hit real Jira and never write to `~/.softspark/`.
- **A `vi.mock` path that does not resolve is a silent no-op**: the real config loader then reads the developer's own `~/.softspark/jira-mcp/credentials.json`, and a failing assertion prints their live API token. This has happened twice. After moving a module, grep every `vi.mock` that referenced it.
- **A bare `Error` in a tool path answers `UNKNOWN_ERROR`**: `failure()` reads `code` only from a `JiraMcpError`. An argument check that throws `new Error(...)` tells the client something broke when it only has to fix its call, and an agent that reads that stops or works around the server. Use `InvalidInputError` (`INVALID_INPUT`), or `TemplateMissingVariableError` for a render failure. `packages/core/tests/typed-errors.test.ts` rejects a bare `new Error(` outside `src/cli/`.
- **Prose style for generated content**: plain, workmanlike tone, no em dash and no `--` separator in comments, descriptions, or docs.

## MCP Tools
23 tools registered in `src/tools/definitions.ts`:
- **Read**: `sync_tasks`, `read_cached_tasks`, `search_tasks`, `get_task_details`, `get_task_statuses`, `get_project_language`, `get_task_time_tracking`, `search_tempo_worklogs`, `get_tempo_report`, `list_task_attachments`
- **Mutate**: `update_task`, `update_task_status`, `reassign_task`, `add_task_comment`, `add_templated_comment`, `log_task_time`, `create_task`, `create_monthly_tasks`, `add_task_attachment`
- **Delete (guarded)**: `delete_task`, `delete_comment`
- **Templates**: `list_comment_templates`, `list_task_templates`

31 Confluence tools registered in `packages/confluence-mcp/src/confluence/tools/definitions.ts` (server: `packages/confluence-mcp/src/server.ts`, bin: `confluence-mcp`):
- **Read**: `list_spaces`, `get_space_language`, `search_pages`, `get_page`, `list_space_pages`, `get_page_children`, `get_page_comments`, `get_page_inline_comments`, `list_blog_posts`, `get_blog_post`, `get_page_restrictions`, `get_whiteboard`, `get_page_labels`, `list_attachments`
- **Mutate**: `create_page`, `update_page`, `move_page`, `add_page_comment`, `add_page_inline_comment`, `create_blog_post`, `update_blog_post`, `create_whiteboard`, `add_page_labels`, `remove_page_label`, `upload_attachment`
- **Guarded**: `delete_page`, `delete_page_comment`, `delete_blog_post`, `delete_whiteboard`, `set_page_restrictions`

## MCP Servers
This repo *is* an MCP server (stdio, bin `jira-mcp`), so there is no `.mcp.json` to consume. When working in this repo the team relies on two servers:
- **rag-mcp**: search the KB before answering technical questions (`smart_query` or `hybrid_search_kb`) and cite `[PATH: kb/...]`.
- **jira**: the installed jira-mcp build itself, used for live smoke tests against the KAN project (see `kb/procedures/sop-post-release-testing.md`).

## Docs
- `README.md`: install, configuration, full tool and CLI reference.
- `kb/reference/`: architecture, api, adf, caching, configuration, templates, confluence, build-and-packaging.
- `kb/decisions/`: ADR-0001 hardening priorities, ADR-0002 one version across both published packages.
- `kb/howto/`: setup, multi-instance, cli-usage.
- `kb/procedures/`: sop-pre-commit, sop-release, sop-post-release-testing.
- `AGENTS.md`: shared ai-toolkit policy, auto-generated between the `TOOLKIT:` markers. Do not hand-edit.
- `rules/jira-mcp.md`, `rules/confluence-mcp.md`: agent rules for each server. **Hand-maintained**, and the source `ai-toolkit add-rule` publishes. `scripts/validate_counts.py` checks the Jira one names every tool, so update it when the tool surface changes.

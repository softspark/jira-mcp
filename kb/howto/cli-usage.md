---
title: "Jira MCP CLI Reference"
category: howto
service: jira-mcp
tags: [cli, commands, reference, config, cache, bulk-create, tempo]
version: "1.15.0"
created: "2026-04-13"
last_updated: "2026-09-17"
description: "Complete reference for all jira-mcp CLI commands, options, and usage examples."
---

# Jira MCP CLI Reference

The `jira-mcp` binary exposes commands for configuration management, cache maintenance, and bulk task creation. Running `jira-mcp` with no subcommand starts the MCP server.

## Top-level usage

For a local audit, run `jira-mcp audit --json` or `jira-mcp audit --sarif`.
This inspects permissions and the shipped hook definition without contacting
Jira or reading credential/cache contents. It returns 0 with no findings and
1 when findings exist. See [audit formats and rules](../reference/audit.md).

```
jira-mcp [command] [options]
```

| Invocation | Effect |
|------------|--------|
| `jira-mcp` | Start the MCP server (default) |
| `jira-mcp serve` | Start the MCP server (explicit alias) |
| `jira-mcp --version` | Print version number |
| `jira-mcp --help` | List all commands |
| `jira-mcp <command> --help` | Show help for a specific command |

---

## Config commands

All `config` subcommands read and write `~/.softspark/jira-mcp/config.json` and `credentials.json`.

### `config init`

Create the global config directory with skeleton files. Safe to run multiple times — existing files are never overwritten.

```bash
jira-mcp config init
```

Creates:

```
~/.softspark/jira-mcp/
  config.json
  credentials.json
  state.json
  cache/
  templates/comments/
  templates/task-templates/
  templates/tasks/
```

Output shows `+` for created items and `=` for skipped items.

---

### `config add-project`

Add a project key-to-URL mapping. The first project added becomes the default.

```bash
jira-mcp config add-project <KEY> <URL>
```

| Argument | Description |
|----------|-------------|
| `KEY` | Uppercase project key (letters and digits, starts with letter). Example: `PROJ`, `DEMO2` |
| `URL` | Jira instance URL, must start with `https://` |

```bash
# Add a project
jira-mcp config add-project PROJ https://my-org.atlassian.net

# Add a second project on a different instance
jira-mcp config add-project CLIENT https://client.atlassian.net
```

---

### `config remove-project`

Remove a project mapping from `config.json`.

```bash
jira-mcp config remove-project <KEY>
```

---

### `config list-projects`

Display all configured projects and which one is the default.

```bash
jira-mcp config list-projects
```

---

### `config set-credentials`

Write email and API token to `credentials.json`.

```bash
jira-mcp config set-credentials <EMAIL> <API_TOKEN>
```

```bash
jira-mcp config set-credentials user@example.com ATATT3xFfGF0...
```

The credentials file is stored at `~/.softspark/jira-mcp/credentials.json`. Never commit this file to version control.

---

### `config set-tempo-token`

Store the Tempo API token next to the Jira credential in `credentials.json`. Needed only for `search_tempo_worklogs` and `get_tempo_report`.

```bash
jira-mcp config set-tempo-token --token <TEMPO_TOKEN> [--url <JIRA_URL>]
```

| Option | Description |
|--------|-------------|
| `--token` | Tempo API token. Falls back to the `TEMPO_API_TOKEN` environment variable. |
| `--url` | Jira instance URL whose credential gets the token. Omit for the default credential. |

```bash
# Default site
jira-mcp config set-tempo-token --token tmp_...

# One instance of several. The entry is created from the default credential when it does not exist yet.
jira-mcp config set-tempo-token --token tmp_... --url https://other.atlassian.net
```

Requires Jira credentials to exist already, because the site a Tempo call goes to is resolved through the Jira project map. A Tempo token is bound to one site and an instance override never inherits the default's token, so a multi-site install sets one per instance. Rotating the Jira token with `config set-credentials` keeps the stored Tempo token.

---

### `config set-default`

Set the default project key. The default project is used by commands and tools that operate without an explicit project argument.

```bash
jira-mcp config set-default <KEY>
```

| Argument | Description |
|----------|-------------|
| `KEY` | An existing project key already present in `config.json` |

```bash
jira-mcp config set-default PROJ
```

---

### `config set-language`

Set the global default language for task titles and descriptions produced by bulk-create commands.

```bash
jira-mcp config set-language <lang>
```

| Argument | Description |
|----------|-------------|
| `lang` | Language code: `pl`, `en`, `de`, `es`, `fr`, `pt`, `it`, `nl` |

```bash
jira-mcp config set-language en
```

The global language can be overridden per project with `config set-project-language`.

---

### `config set-project-language`

Set a language override for a specific project. When set, this takes precedence over the global language configured with `config set-language`.

```bash
jira-mcp config set-project-language <KEY> <lang>
```

| Argument | Description |
|----------|-------------|
| `KEY` | An existing project key already present in `config.json` |
| `lang` | Language code: `pl`, `en`, `de`, `es`, `fr`, `pt`, `it`, `nl` |

```bash
jira-mcp config set-project-language CLIENT en
jira-mcp config set-project-language PROJ pl
```

---

### `config set-comment-default`

Jira Service Management projects only. Sets the global `default_comment`: what a comment posted without an explicit `internal` flag becomes in every service project that has no setting of its own. Unset means `public`, Jira's own behaviour.

```bash
jira-mcp config set-comment-default <internal|public>
```

---

### `config set-project-comment-default`

Jira Service Management projects only. Sets what a comment posted without an explicit `internal` flag becomes in one project: an internal note or a public reply to the customer. It overrides the global value from `config set-comment-default`; with neither set, `public`. An explicit `internal: true` or `internal: false` in the tool call always wins.

```bash
jira-mcp config set-project-comment-default <KEY> <internal|public>
```

| Argument | Description |
|----------|-------------|
| `KEY` | An existing project key already present in `config.json` |
| `value` | `internal` or `public` |

```bash
jira-mcp config set-project-comment-default SUPPORT internal
```

Restart the MCP client afterwards; the server reads `config.json` at startup.

---

## Cache commands

Cache commands populate local JSON files under `~/.softspark/jira-mcp/cache/`.

### `cache sync-workflows`

Fetch workflow status definitions for every configured project and write them to `~/.softspark/jira-mcp/cache/workflows.json`.

```bash
jira-mcp cache sync-workflows
```

Run this after:
- Adding a new project
- Workflows change in Jira (new statuses, transitions)

---

### `cache sync-users`

Fetch users from every unique Jira instance and write them to `~/.softspark/jira-mcp/cache/users.json`. Results are deduplicated by instance URL.

```bash
jira-mcp cache sync-users
```

Run this when:
- Team members join or leave
- `reassign_task` cannot resolve a user by email

---

### `cache list-workflows`

Print cached workflow statuses.

```bash
jira-mcp cache list-workflows
```

---

### `cache list-users`

Print cached users.

```bash
jira-mcp cache list-users
```

---

## Template commands

### `template add`

Install a template override from a local file. There are three template kinds:

- `comment`: markdown comment template with metadata header.
- `task`: markdown single-task template with metadata header (used by `create_task`).
- `bulk`: JSON bulk task config (e.g. `monthly_admin.json`), keyed by project under `templates/tasks/<KEY>/`.

```bash
# Comment / task templates (id taken from file metadata)
jira-mcp template add <comment|task> <source-file>

# Bulk templates (id is the project key, validated against BulkConfigSchema)
jira-mcp template add bulk <source-file> --project <KEY>
```

| Option | Description |
|--------|-------------|
| `--project <KEY>` | **Required for `bulk`** — uppercase project key. The file is copied to `~/.softspark/jira-mcp/templates/tasks/<KEY>/monthly_admin.json` |

```bash
jira-mcp template add comment ./my-status-update.md
jira-mcp template add task ./bug-task.md
jira-mcp template add bulk ./demo-monthly.json --project DEMO
```

### `template list`

List active templates. User overrides replace system templates with the same `id`. Bulk templates are listed by project key.

```bash
jira-mcp template list [comment|task|bulk]
```

### `template show`

Show the active template file content. For `bulk`, the `id` is the project key.

```bash
jira-mcp template show <comment|task|bulk> <id>
```

### `template remove`

Remove a user-installed override. If a system template with the same `id` exists, it becomes active again automatically. For `bulk`, the project subdirectory is pruned when empty.

```bash
jira-mcp template remove <comment|task|bulk> <id>
```

### `template list-locales`

List the languages the package ships translated comment templates for, with a count per language.

```bash
jira-mcp template list-locales
```

### `template install-locale`

Install those translations as user overrides. Each one keeps the English `id` and the English variable names of the template it replaces, so it overrides the shipped original and no existing `add_templated_comment` call breaks.

```bash
jira-mcp template install-locale <lang> [--keep-english]
```

The choice is global, because a template carries no language and cannot pick one at render time. `--keep-english` additionally installs the originals under `<id>-en`, which an installation with projects in more than one language needs: an override replaces the shipped template rather than sitting beside it.

```bash
# Polish everywhere
jira-mcp template install-locale pl

# Polish by default, English still reachable as status-update-en and friends
jira-mcp template install-locale pl --keep-english
```

Restart the MCP client afterwards. The server reads the template catalog once at startup, so a running one keeps serving what it loaded.

---

## Task creation commands

### `create`

Create tasks from a bulk configuration JSON file. Runs in **dry-run mode by default** — no Jira tasks are created until `--execute` is passed.

```bash
jira-mcp create <config-path> [--execute]
```

| Option | Description |
|--------|-------------|
| `--execute` | Execute for real (default is dry-run) |

Config path resolution order:
1. Exact path if it ends with `.json` and exists
2. Input with `.json` appended (relative to `cwd`)
3. `~/.softspark/jira-mcp/templates/tasks/<input>.json`

```bash
# Dry-run preview
jira-mcp create sprint-tasks.json

# Actually create tasks
jira-mcp create sprint-tasks.json --execute

# Use a named template from ~/.softspark/jira-mcp/templates/tasks/
jira-mcp create onboarding --execute
```

---

### `create-monthly`

Scan `~/.softspark/jira-mcp/templates/tasks/` for subdirectories containing `monthly_admin.json` and run each one. Runs in **dry-run mode by default**.

```bash
jira-mcp create-monthly [--execute] [--project <KEY>]
```

| Option | Description |
|--------|-------------|
| `--execute` | Execute for real (default is dry-run) |
| `--project <KEY>` | Filter to a single project subdirectory (case-insensitive) |

Expected directory structure:

```
~/.softspark/jira-mcp/templates/tasks/
  demo/
    monthly_admin.json
  demo2/
    monthly_admin.json
```

```bash
# Preview all monthly configs
jira-mcp create-monthly

# Execute for a single project
jira-mcp create-monthly --project DEMO2 --execute

# Execute all
jira-mcp create-monthly --execute
```

---

## Server command

### `serve`

Start the MCP server explicitly (equivalent to running `jira-mcp` with no subcommand).

```bash
jira-mcp serve
```

The server communicates over stdio using the Model Context Protocol. It is normally started by your MCP client (e.g. Claude Code), not invoked directly.

---

## Environment variable overrides

All path resolution can be overridden with environment variables, bypassing the default `~/.softspark/jira-mcp/` location:

| Variable | Default | Purpose |
|----------|---------|---------|
| `JIRA_CONFIG_PATH` | `~/.softspark/jira-mcp/config.json` | Path to `config.json` |
| `JIRA_CREDENTIALS_PATH` | `~/.softspark/jira-mcp/credentials.json` | Path to `credentials.json` |

Path resolution order (highest priority first):

1. CLI `--config` / `--credentials` options (where applicable)
2. `JIRA_CONFIG_PATH` / `JIRA_CREDENTIALS_PATH` environment variables
3. `config.json` / `credentials.json` in the current working directory
4. `~/.softspark/jira-mcp/` global fallback

---

## Common workflows

**Initial setup:**

```bash
jira-mcp config init
jira-mcp config set-credentials me@company.com MY_TOKEN
jira-mcp config add-project PROJ https://company.atlassian.net
jira-mcp cache sync-workflows
jira-mcp cache sync-users
```

**Add a new project and refresh caches:**

```bash
jira-mcp config add-project NEWPROJ https://company.atlassian.net
jira-mcp cache sync-workflows
```

**Preview then execute a bulk creation:**

```bash
jira-mcp create tasks/sprint-42.json
# Review output, then:
jira-mcp create tasks/sprint-42.json --execute
```

## Related Documentation

- [Setup guide](../howto/setup.md)
- [Multi-instance configuration](../howto/multi-instance.md)
- [Common issues](../troubleshooting/common-issues.md)

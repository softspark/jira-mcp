---
title: "Jira MCP Common Issues"
category: troubleshooting
service: jira-mcp
tags: [troubleshooting, errors, authentication, cache, configuration, npm, release]
version: "1.0.0"
created: "2026-04-13"
last_updated: "2027-01-02"
description: "Diagnosis and resolution for the most common errors encountered with the Jira MCP server."
---

# Jira MCP Common Issues

## ConfigNotFoundError

**Symptoms:**
```
ConfigNotFoundError: configuration file not found: /Users/you/.softspark/jira-mcp/config.json
```

**Cause:** The config directory has not been initialized, or the file was deleted. The server looks for `config.json` in this order:
1. `JIRA_CONFIG_PATH` environment variable
2. `config.json` in the current working directory
3. `~/.softspark/jira-mcp/config.json`

**Resolution:**
```bash
jira-mcp config init
jira-mcp config add-project PROJ https://your-org.atlassian.net
```

If using environment variables, verify the path is correct:
```bash
echo $JIRA_CONFIG_PATH
ls -la $JIRA_CONFIG_PATH
```

**Prevention:** Run `config init` once after installation and do not delete the config directory.

**Security note:** If a `config.json` or `credentials.json` is loaded from the current working directory instead of the global config, a warning is logged to stderr. This is intentional — running the server from an untrusted directory (e.g., a cloned repository) could redirect requests to a malicious Jira instance.

---

## JiraAuthenticationError (HTTP 401)

**Symptoms:**
```
JiraAuthenticationError: Authentication failed. Check the configured credentials.
```

**Cause:** The API token or email in `credentials.json` is invalid or the token has been revoked.

**Resolution:**
1. Generate a new token at [https://id.atlassian.com/manage-profile/security/api-tokens](https://id.atlassian.com/manage-profile/security/api-tokens).
2. Update credentials:
   ```bash
   jira-mcp config set-credentials your@email.com NEW_API_TOKEN
   ```
3. Verify the email matches your Atlassian account exactly (case-sensitive).

**Common mistakes:**
- Using a password instead of an API token
- Copying the token with leading/trailing whitespace
- Using an email that is different from the Atlassian account login

---

## JiraPermissionError (HTTP 403)

**Symptoms:**
```
JiraPermissionError: Permission denied. Check access to the requested resource.
```

**Cause:** The authenticated user does not have the required role or project access for the requested operation.

**Resolution:**
1. Verify the user has at least **Browse Projects** permission for read operations.
2. For status transitions, the user needs the **Transition Issues** permission.
3. For reassignment, the user needs the **Assign Issues** permission.
4. Contact your Jira administrator to grant the appropriate role.

**Diagnosis:** Use `get_task_statuses` to check which transitions are available for your user — if the list is empty or missing expected states, it is a permissions issue.

---

## TaskNotFoundError

**Symptoms:**
```
TaskNotFoundError: Task 'PROJ-123' not found in cache
```

**Cause:** The task has not been synced to the local cache. The cache is only populated by `sync_tasks`.

**Resolution:**
```
# Sync the specific project
sync_tasks(project_key="PROJ")

# Or sync with a JQL filter that includes the task
sync_tasks(jql="project=PROJ AND updated >= -7d")
```

**Note:** `read_cached_tasks` only reads data that was previously fetched. If a task was created after the last sync, it will not be in the cache.

---

## CacheCorruptionError

**Symptoms:**
```
CacheCorruptionError: Invalid JSON in cache file
```
or
```
CacheCorruptionError: Truncated file
```

**Cause:** The cache JSON file was corrupted, typically from an interrupted write operation (e.g. power loss, process kill during sync).

**Resolution:**
```bash
# Delete the corrupted task cache
rm ~/.softspark/jira-mcp/cache/tasks.json

# Re-sync from Jira
# (use sync_tasks tool in your MCP client)
```

For workflow or user cache corruption:
```bash
rm ~/.softspark/jira-mcp/cache/workflows.json
jira-mcp cache sync-workflows

rm ~/.softspark/jira-mcp/cache/users.json
jira-mcp cache sync-users
```

---

## ADF Conversion Warnings

**Symptoms:**
Comments appear with missing formatting, or you see log output like:
```
AdfConversionError: Unsupported ADF node type: 'inlineCard'
```

**Cause:** The Jira description or comment contains an ADF node type not supported by the built-in ADF-to-markdown converter. This typically occurs with embedded Jira smart links, inline cards, or custom panel types.

**Resolution:**
- For `get_task_details`: the description text is returned with best-effort conversion; unsupported nodes are omitted. The raw ADF is not surfaced.
- For `add_task_comment`: the markdown input is converted to ADF via the built-in parser. Standard markdown (headings, lists, code blocks, bold, italic) is fully supported. Avoid Jira-specific macros in comment input.

**Prevention:** Keep comments in standard markdown. Do not paste content copied from rich Jira editors that may include smart links.

---

## Status Transition Not Available

**Symptoms:**
```
Error: Transition to 'Done' not available for PROJ-123
```

**Cause:** Jira workflows define which transitions are valid from each status. Not every status can transition to every other status directly.

**Resolution:**
1. Check available transitions for the task:
   ```
   get_task_statuses(task_key="PROJ-123")
   ```
2. Use a valid intermediate status if a direct transition does not exist. For example, move to `In Review` before `Done`.
3. If the expected transition is missing, a Jira administrator may need to update the workflow.

---

## E-mail Address Not Matched to One Jira User

**Symptoms:**
```
INVALID_INPUT: The e-mail address could not be matched to exactly one Jira user. Check the address and call again.
```

**Cause:** An assignee, a mention or a Tempo `user_email` did not point to exactly one account. The message is the same for every reason, and nothing was written to Jira.

**Resolution:**
1. Check the spelling of the address. With several mentions in one text, check each of them.
2. Search for the person in Jira's user picker. A deactivated account cannot be found by email.
3. Check that the account in `credentials.json` has the **Browse users and groups** global permission. Without it Jira answers every user search with an empty list.
4. If the person hides their address and the search returns other people too, the server cannot tell them apart. For a mention, use `[~accountid:<id>]`. For an assignee, set the person in Jira.

See [User lookup by email](../reference/api.md#user-lookup-by-email) for the exact rules.

---

## "Epic Link field not found" During Bulk Creation

**Symptoms:**
```
Error: Epic Link field not found for project PROJ
```

**Cause:** Jira Next-gen (team-managed) projects do not use the classic `Epic Link` custom field. They use a parent-child issue hierarchy instead.

**Resolution:**
In your bulk config JSON, use the `parent` field instead of `epic_key` for team-managed projects:
```json
{
  "epic_key": "PROJ-10",
  "tasks": [...]
}
```

Ensure `epic_key` refers to an actual Epic issue in a company-managed project. If the project uses Next-gen boards, contact your Jira administrator to confirm the issue hierarchy configuration.

---

## Rate Limiting (HTTP 429)

**Symptoms:**
```
Error: Request rate limited (429)
```

**Cause:** Jira Cloud enforces API rate limits per user. Heavy `sync_tasks` calls or rapid sequential tool calls can trigger throttling.

**Resolution:**
1. Wait 60 seconds and retry.
2. Use more targeted JQL filters to reduce the number of tasks fetched:
   ```
   sync_tasks(jql="assignee=currentUser() AND updated >= -1d")
   ```
3. Use `read_cached_tasks` for subsequent reads instead of re-syncing.
4. Avoid running `sync_tasks` more than once per minute.

**Prevention:** Sync once at the start of a session with a scoped JQL filter. Use the cache for all subsequent reads.

---

## Multi-Instance: Wrong Instance for Project

**Symptoms:**
```
ConfigValidationError: Project 'CLIENT' not found in configuration
```
or a task returns data from the wrong Jira instance.

**Cause:** The project key is not registered in `config.json`, or was registered with the wrong URL.

**Resolution:**
```bash
# Check current mappings
jira-mcp config list-projects

# Add the missing project key
jira-mcp config add-project CLIENT https://client-org.atlassian.net
```

Task routing is based solely on the project key prefix of the task key (the part before the `-`). A task key of `CLIENT-42` will always route to the connector registered for the `CLIENT` project key. If `CLIENT` is not in `config.json`, the lookup fails.

See [multi-instance setup guide](../howto/multi-instance.md) for full configuration details.

---

## API errors without response details

For example, Jira can return `JiraConnectionError: Jira API error (400).`
The connectors omit provider response bodies and request paths because they
can contain private details. Check the tool arguments against the API
reference. For a failed search, check the JQL in Jira.

---

## npm 404 on a version that was just published

**Symptoms:**
```
npm error 404 tarball, folder, http url, or git url.
```
`npm install -g @softspark/jira-mcp` fails, while the registry insists the
version exists:

```bash
npm view @softspark/jira-mcp version            # 1.14.2
npm view @softspark/jira-mcp dist-tags --json   # {"latest": "1.14.2"}
curl -sIL -o /dev/null -w '%{http_code}\n' \
  "$(npm view @softspark/jira-mcp@1.14.2 dist.tarball | tr -d '[:space:]')"   # 404
```

The metadata is complete and correct: `fileCount`, `shasum`, `integrity`, the
registry signature and the SLSA provenance attestation are all there. Only the
tarball is missing, and `latest` already points at the version nobody can
install.

**Cause:** npm CDN propagation. The packument updates before the tarball is
served from every edge, so there is a window where the version is discoverable
but not downloadable. Observed on 2026-09-09 for 1.14.2, roughly seven minutes,
on both `@softspark/jira-mcp` and `@softspark/confluence-mcp`. It is not
something the publish workflow did wrong: the same workflow run reported
"Publish" green for both packages and emitted valid provenance.

The packument can lag as well. On 2026-09-17 for 1.15.0, `npm view
@softspark/jira-mcp version` kept answering the previous version for nine
minutes after the publish step went green, while the sibling package already
showed the new one, and the jira-mcp tarball answered 200 only after thirteen.
A stale `version` right after a green run is the same propagation, not a
failed publish.

**Resolution:** wait and poll. Do not re-publish, do not `npm deprecate`, and do
not roll the tag back.

```bash
for i in $(seq 1 10); do
  code=$(curl -sIL -o /dev/null -w '%{http_code}' \
    "https://registry.npmjs.org/@softspark/jira-mcp/-/jira-mcp-1.14.2.tgz")
  echo "attempt $i: HTTP $code"
  [ "$code" = "200" ] && break
  sleep 45
done
```

Confirm the problem is npm's and not local by requesting the **previous**
version's tarball. If that answers 200 while the new one 404s, nothing on your
machine or in the package is at fault:

```bash
curl -sIL -o /dev/null -w '%{http_code}\n' \
  "https://registry.npmjs.org/@softspark/jira-mcp/-/jira-mcp-1.14.1.tgz"
```

The two packages propagate independently, so expect one to come back before the
other. Escalate only if the 404 outlives fifteen minutes of polling, or if the
previous version 404s too, which points at the registry or the network rather
than at propagation.

Note that a direct `curl` of the tarball URL can return `{"error":"Not found"}`
as JSON with a 404 status. A `tar` reading that body reports
`Unrecognized archive format`, which looks like a corrupt package and is not one.

---

## Related Documentation

- [Setup guide](../howto/setup.md)
- [CLI reference](../howto/cli-usage.md)
- [Multi-instance configuration](../howto/multi-instance.md)
- [Post-release testing SOP](../procedures/sop-post-release-testing.md)

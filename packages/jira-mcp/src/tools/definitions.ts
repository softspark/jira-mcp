// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 Lukasz Krzemien (biuro@softspark.eu)
// Source: https://github.com/softspark/jira-mcp

/**
 * MCP tool definitions for the Jira MCP server.
 *
 * Each definition describes a tool's name, description, and JSON Schema
 * input. These are returned verbatim by the ListTools handler.
 *
 * @module
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Appended to every markdown field that becomes ADF on a Jira write. */
const MENTION_HINT =
  ' Mention a user with @email (e.g. @jan.kowalski@example.com, looked up in Jira; an address that does not match exactly one user fails the call) or [~accountid:ID]. Plain @Name is not a mention.';

export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: {
    readonly type: 'object';
    readonly properties: Readonly<Record<string, unknown>>;
    readonly required?: readonly string[];
  };
}

// ---------------------------------------------------------------------------
// Shared properties
// ---------------------------------------------------------------------------

/** Jira's visibility object, shared by the comment and worklog tools. */
const VISIBILITY_PROPERTY = {
  type: 'object',
  description:
    'Optional restriction. Omit it and everyone who can browse the issue sees the item. ' +
    'Role: {"type": "role", "value": "Administrators"}. ' +
    'Group by name: {"type": "group", "value": "jira-developers"}, ' +
    'or by group id, which survives a rename: {"type": "group", "identifier": "<groupId>"}.',
  properties: {
    type: { type: 'string', enum: ['group', 'role'] },
    value: { type: 'string', description: 'Role name, or group name.' },
    identifier: { type: 'string', description: 'Group id.' },
  },
  required: ['type'],
  additionalProperties: false,
} as const;

/** Service Management internal note flag, shared by both comment tools. */
const INTERNAL_PROPERTY = {
  type: 'boolean',
  description:
    'Jira Service Management only. true posts an internal note that agents see and the customer does not; ' +
    'false posts a public reply that reaches the customer by e-mail. Omitted, the project\'s configured ' +
    'default applies, which is public unless the project is set to internal. Pass it explicitly whenever ' +
    'you know which one the user wants. true is refused with INVALID_INPUT outside a service project; ' +
    'use visibility there. The result says which one was posted.',
} as const;

// ---------------------------------------------------------------------------
// Definitions
// ---------------------------------------------------------------------------

export const TOOL_DEFINITIONS: readonly ToolDefinition[] = [
  {
    name: 'sync_tasks',
    description:
      'Sync tasks from Jira to local cache. By default syncs from all configured instances. Optionally scope to a single project or provide a custom JQL query.',
    inputSchema: {
      type: 'object',
      properties: {
        project_key: {
          type: 'string',
          description:
            'Optional project key to sync from a single instance.',
        },
        jql: {
          type: 'string',
          description:
            'Optional JQL query. If omitted, fetches tasks assigned to the current user.',
        },
      },
    },
  },
  {
    name: 'read_cached_tasks',
    description:
      'Read tasks from local cache without hitting the Jira API. Returns a single task when task_key is provided, or all cached tasks otherwise.',
    inputSchema: {
      type: 'object',
      properties: {
        task_key: {
          type: 'string',
          description:
            'Optional task key (e.g. "PROJ-123"). If omitted, returns all cached tasks.',
        },
      },
    },
  },
  {
    name: 'update_task_status',
    description:
      'Change a task status via Jira workflow transition and update the local cache.',
    inputSchema: {
      type: 'object',
      properties: {
        task_key: {
          type: 'string',
          description: 'Task key (e.g. "PROJ-123").',
        },
        status: {
          type: 'string',
          description:
            'Target status name (e.g. "In Progress", "Done"). Use get_task_statuses first to check valid transitions.',
        },
      },
      required: ['task_key', 'status'],
    },
  },
  {
    name: 'add_task_comment',
    description:
      'Add a markdown comment to a Jira task. The markdown is automatically converted to ADF format.',
    inputSchema: {
      type: 'object',
      properties: {
        task_key: {
          type: 'string',
          description: 'Task key (e.g. "PROJ-123").',
        },
        comment: {
          type: 'string',
          description: 'Comment text in markdown format.' + MENTION_HINT,
        },
        user_approved: {
          type: 'boolean',
          description:
            'Must be true only after the user explicitly approves posting this comment.',
        },
        visibility: VISIBILITY_PROPERTY,
        internal: INTERNAL_PROPERTY,
      },
      required: ['task_key', 'comment'],
    },
  },
  {
    name: 'delete_task',
    description:
      'Delete a Jira task, but only when the authenticated user is the task creator.',
    inputSchema: {
      type: 'object',
      properties: {
        task_key: {
          type: 'string',
          description: 'Task key (e.g. "PROJ-123").',
        },
        user_approved: {
          type: 'boolean',
          description:
            'Must be true only after the user explicitly approves deleting this task.',
        },
      },
      required: ['task_key'],
    },
  },
  {
    name: 'delete_comment',
    description:
      'Delete a Jira comment, but only when the authenticated user is the comment author.',
    inputSchema: {
      type: 'object',
      properties: {
        task_key: {
          type: 'string',
          description: 'Task key (e.g. "PROJ-123").',
        },
        comment_id: {
          type: 'string',
          description: 'Comment ID to delete.',
        },
        user_approved: {
          type: 'boolean',
          description:
            'Must be true only after the user explicitly approves deleting this comment.',
        },
      },
      required: ['task_key', 'comment_id'],
    },
  },
  {
    name: 'reassign_task',
    description:
      'Reassign a task to a different user by email, or unassign by providing an empty string or omitting assignee_email.',
    inputSchema: {
      type: 'object',
      properties: {
        task_key: {
          type: 'string',
          description: 'Task key (e.g. "PROJ-123").',
        },
        assignee_email: {
          type: 'string',
          description:
            'Email of the new assignee. Empty string or omit to unassign.',
        },
      },
      required: ['task_key'],
    },
  },
  {
    name: 'get_task_statuses',
    description:
      'Get available workflow transitions for a task. Call this before update_task_status to see valid target statuses.',
    inputSchema: {
      type: 'object',
      properties: {
        task_key: {
          type: 'string',
          description: 'Task key (e.g. "PROJ-123").',
        },
      },
      required: ['task_key'],
    },
  },
  {
    name: 'get_task_details',
    description:
      'Get full task details from Jira including creator, reporter, description and all comments, with ADF content converted to markdown.',
    inputSchema: {
      type: 'object',
      properties: {
        task_key: {
          type: 'string',
          description: 'Task key (e.g. "PROJ-123").',
        },
      },
      required: ['task_key'],
    },
  },
  {
    name: 'log_task_time',
    description:
      'Log work time to a Jira task. Uses hours and minutes format only (no days). Invalidates cache after logging.',
    inputSchema: {
      type: 'object',
      properties: {
        task_key: {
          type: 'string',
          description: 'Task key (e.g. "PROJ-123").',
        },
        time_spent: {
          type: 'string',
          description:
            'Time in format "2h", "30m", or "2h 30m". Days are not supported.',
        },
        comment: {
          type: 'string',
          description: 'Optional work description.',
        },
        visibility: VISIBILITY_PROPERTY,
      },
      required: ['task_key', 'time_spent'],
    },
  },
  {
    name: 'get_task_time_tracking',
    description:
      'Get time tracking information for a Jira task (original estimate, time spent, remaining estimate).',
    inputSchema: {
      type: 'object',
      properties: {
        task_key: {
          type: 'string',
          description: 'Task key (e.g. "PROJ-123").',
        },
      },
      required: ['task_key'],
    },
  },
  {
    name: 'list_comment_templates',
    description:
      'List all available comment templates with optional category filter. Returns template metadata including required variables.',
    inputSchema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          description:
            'Optional category filter: "workflow", "communication", "reporting", or "development".',
          enum: ['workflow', 'communication', 'reporting', 'development'],
        },
      },
    },
  },
  {
    name: 'add_templated_comment',
    description:
      'Add a comment using a registered template (with variable substitution) or raw markdown. Provide exactly one of template_id or markdown.',
    inputSchema: {
      type: 'object',
      properties: {
        task_key: {
          type: 'string',
          description: 'Task key (e.g. "PROJ-123").',
        },
        template_id: {
          type: 'string',
          description:
            'Template identifier. Use list_comment_templates to see available templates.',
        },
        variables: {
          type: 'object',
          description:
            'Key-value map of template variables. Required when using template_id.',
          additionalProperties: { type: 'string' },
        },
        markdown: {
          type: 'string',
          description:
            'Raw markdown comment. Use instead of template_id for freeform comments.' +
            MENTION_HINT,
        },
        user_approved: {
          type: 'boolean',
          description:
            'Must be true only after the user explicitly approves posting this comment.',
        },
        visibility: VISIBILITY_PROPERTY,
        internal: INTERNAL_PROPERTY,
      },
      required: ['task_key'],
    },
  },
  {
    name: 'create_task',
    description:
      'Create a new Jira issue with either explicit fields or a registered task template, plus optional assignee, labels, epic link, sub-task parent, and original estimate.',
    inputSchema: {
      type: 'object',
      properties: {
        project_key: {
          type: 'string',
          description: 'Project key (e.g. "DEMO"). Determines which Jira instance to use.',
        },
        summary: {
          type: 'string',
          description: 'Issue title / summary. Do not provide when using template_id.',
        },
        description: {
          type: 'string',
          description:
            'Optional issue description in markdown format. Automatically converted to ADF. Do not provide when using template_id.' +
            MENTION_HINT,
        },
        template_id: {
          type: 'string',
          description:
            'Task template identifier. Use list_task_templates to see available templates.',
        },
        variables: {
          type: 'object',
          description:
            'Key-value map of template variables. Required when using template_id.',
          additionalProperties: { type: 'string' },
        },
        type: {
          type: 'string',
          description: 'Issue type name (default "Task"). E.g. "Bug", "Story", "Epic".',
        },
        priority: {
          type: 'string',
          description: 'Priority name (default "Medium"). E.g. "High", "Low", "Critical".',
        },
        assignee_email: {
          type: 'string',
          description: 'Email of the assignee. Resolved to Jira account ID.',
        },
        labels: {
          type: 'array',
          items: { type: 'string' },
          description: 'Array of label strings to apply to the issue.',
        },
        epic_key: {
          type: 'string',
          description:
            'Epic issue key to link this issue under (e.g. "PROJ-100").',
        },
        parent_key: {
          type: 'string',
          description:
            'Parent issue key (e.g. "PROJ-69"). Required when type is a sub-task; Jira rejects sub-task creation without it.',
        },
        original_estimate: {
          type: 'string',
          description:
            'Original estimate in format "2h", "30m", or "2h 30m". Days are not supported.',
        },
      },
      required: ['project_key'],
    },
  },
  {
    name: 'list_task_templates',
    description:
      'List all available single-task templates used by create_task. Returns template metadata including required variables.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_project_language',
    description:
      'Get the configured language for a project. Use before writing comments or descriptions to determine the correct language.',
    inputSchema: {
      type: 'object',
      properties: {
        project_key: {
          type: 'string',
          description: 'Project key (e.g. "DEMO"). Inferred from task key prefix.',
        },
      },
      required: ['project_key'],
    },
  },
  {
    name: 'update_task',
    description:
      'Update an existing Jira issue, including its original and remaining estimates. Only provided fields are changed; omitted fields are left untouched.',
    inputSchema: {
      type: 'object',
      properties: {
        task_key: {
          type: 'string',
          description: 'Task key (e.g. "DEMO-37"). Project is inferred from the key prefix.',
        },
        summary: {
          type: 'string',
          description: 'New issue title / summary.',
        },
        description: {
          type: 'string',
          description:
            'New issue description in markdown format. Automatically converted to ADF.' +
            MENTION_HINT,
        },
        priority: {
          type: 'string',
          description: 'New priority name. E.g. "Medium", "Low", "Critical".',
        },
        labels: {
          type: 'array',
          items: { type: 'string' },
          description: 'New set of label strings (replaces existing labels).',
        },
        original_estimate: {
          type: 'string',
          description:
            'New original estimate in format "2h", "30m", or "2h 30m". Days are not supported.',
        },
        remaining_estimate: {
          type: 'string',
          description:
            'New remaining estimate in format "2h", "30m", or "2h 30m". Days are not supported. Independent of original_estimate -- setting one leaves the other unchanged.',
        },
      },
      required: ['task_key'],
    },
  },
  {
    name: 'search_tasks',
    description:
      'Search Jira issues using JQL. Each result carries status, assignee, creator, reporter, priority, type and dates. Returns results directly without caching.',
    inputSchema: {
      type: 'object',
      properties: {
        jql: {
          type: 'string',
          description: 'JQL query string.',
        },
        max_results: {
          type: 'integer',
          minimum: 0,
          description: 'Maximum number of results to return (default 50).',
        },
        project_key: {
          type: 'string',
          description:
            'Optional project key to determine which Jira instance to query. Defaults to the configured default project.',
        },
      },
      required: ['jql'],
    },
  },
  {
    name: 'create_monthly_tasks',
    description:
      'Run all monthly_admin.json bulk task configs from ~/.softspark/jira-mcp/templates/tasks/<KEY>/. Defaults to dry-run. Set execute=true to actually create the tasks. Optionally filter to a single project key.',
    inputSchema: {
      type: 'object',
      properties: {
        execute: {
          type: 'boolean',
          description:
            'When true, create tasks for real. When false or omitted, run a dry-run preview.',
        },
        project: {
          type: 'string',
          pattern: '\\S',
          description:
            'Optional project key (case-insensitive) to restrict execution to a single project subdirectory.',
        },
      },
    },
  },
  {
    name: 'search_tempo_worklogs',
    description:
      'List Tempo worklogs in a date range, with issue keys and user names resolved. Filter by project, task and/or user; filters combine. Needs a Tempo API token (jira-mcp config set-tempo-token). Use get_tempo_report for totals.',
    inputSchema: {
      type: 'object',
      properties: {
        from: {
          type: 'string',
          description: 'Inclusive start date, YYYY-MM-DD.',
        },
        to: {
          type: 'string',
          description: 'Inclusive end date, YYYY-MM-DD.',
        },
        project_key: {
          type: 'string',
          description:
            'Restrict to one project (e.g. "DEMO"). Also selects the Jira instance. Defaults to the configured default project for routing only.',
        },
        task_key: {
          type: 'string',
          description: 'Restrict to one task (e.g. "DEMO-37").',
        },
        user_email: {
          type: 'string',
          description: 'Restrict to worklogs logged by this user.',
        },
        limit: {
          type: 'number',
          description:
            'Maximum worklogs to return (default 200, max 2000). Totals always cover the full match.',
        },
      },
      required: ['from', 'to'],
    },
  },
  {
    name: 'get_tempo_report',
    description:
      'Sum Tempo hours in a date range by project, user and/or task. Answers "how many hours went into project X, and from whom" or "what did user Y log, on which tasks". Needs a Tempo API token (jira-mcp config set-tempo-token).',
    inputSchema: {
      type: 'object',
      properties: {
        from: {
          type: 'string',
          description: 'Inclusive start date, YYYY-MM-DD.',
        },
        to: {
          type: 'string',
          description: 'Inclusive end date, YYYY-MM-DD.',
        },
        group_by: {
          type: 'array',
          items: { type: 'string', enum: ['project', 'user', 'task'] },
          description:
            'Dimensions to group by, in order. Default ["project", "user"]. Examples: ["user"] for hours per person, ["user", "task"] for what each person worked on, ["task"] for hours per task.',
        },
        project_key: {
          type: 'string',
          description:
            'Restrict to one project (e.g. "DEMO"). Also selects the Jira instance.',
        },
        task_key: {
          type: 'string',
          description: 'Restrict to one task (e.g. "DEMO-37").',
        },
        user_email: {
          type: 'string',
          description: 'Restrict to worklogs logged by this user.',
        },
      },
      required: ['from', 'to'],
    },
  },
  {
    name: 'add_task_attachment',
    description:
      'Upload a local file to a Jira task as an attachment. The task key prefix selects the Jira instance. Files above 10 MB are rejected. The media type comes from the extension (png, jpg, jpeg, gif, webp, pdf, txt, csv, json, zip; anything else uploads as application/octet-stream). Returns the created attachment with id, filename, mime_type, size and content_url. An uploaded image cannot be shown inline in a comment through this server: Jira needs a Media Services id for that, which the REST API does not return.',
    inputSchema: {
      type: 'object',
      properties: {
        task_key: {
          type: 'string',
          description: 'Task key (e.g. "PROJ-123").',
        },
        file_path: {
          type: 'string',
          description:
            'Absolute path of a local regular file to upload. Relative paths are rejected because the server does not run in your working directory.',
        },
        filename: {
          type: 'string',
          description:
            'Optional stored name, a bare file name without "/" or "\\". Defaults to the basename of file_path. Its extension also picks the media type.',
        },
      },
      required: ['task_key', 'file_path'],
    },
  },
  {
    name: 'list_task_attachments',
    description:
      'List the attachments of a Jira task: id, filename, mime_type, size, created, author and content_url. Metadata only, file content is never returned. Use it to verify an add_task_attachment upload.',
    inputSchema: {
      type: 'object',
      properties: {
        task_key: {
          type: 'string',
          description: 'Task key (e.g. "PROJ-123").',
        },
      },
      required: ['task_key'],
    },
  },
];

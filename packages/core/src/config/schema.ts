// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 Lukasz Krzemien (biuro@softspark.eu)
// Source: https://github.com/softspark/jira-mcp

/**
 * Zod schemas for Jira MCP configuration files.
 *
 * Covers four file shapes:
 *  1. config.json  -- projects + default_project (+ optional spaces for Confluence)
 *  2. credentials.json  -- username + api_token
 *  3. Merged JiraConfig  -- projects enriched with credentials
 *  4. Merged ConfluenceConfig  -- spaces enriched with the same credentials
 *
 * Jira and Confluence share one config.json and one credentials.json because a
 * single Atlassian Cloud site serves both products from the same host and the
 * same API token. `projects` routes Jira, `spaces` routes Confluence.
 *
 * All TypeScript types are derived from the schemas via `z.infer<>`.
 */

import { z } from 'zod';

// ---------------------------------------------------------------------------
// Language
// ---------------------------------------------------------------------------

/** Supported language codes for task content (summaries, descriptions). */
export const SUPPORTED_LANGUAGES = ['pl', 'en', 'de', 'es', 'fr', 'pt', 'it', 'nl'] as const;

export const LanguageCodeSchema = z.enum(SUPPORTED_LANGUAGES);

export type LanguageCode = z.infer<typeof LanguageCodeSchema>;

export const DEFAULT_LANGUAGE: LanguageCode = 'pl';

// ---------------------------------------------------------------------------
// Default comment audience (Jira Service Management)
// ---------------------------------------------------------------------------

/**
 * What a comment posted without an explicit `internal` flag becomes in a
 * Jira Service Management project: an internal note (agents only) or a
 * public reply the customer sees and is e-mailed. Other project types have
 * no such distinction and ignore the setting.
 */
export const COMMENT_DEFAULTS = ['internal', 'public'] as const;

export const CommentDefaultSchema = z.enum(COMMENT_DEFAULTS);

export type CommentDefault = z.infer<typeof CommentDefaultSchema>;

/**
 * Public unless a project opts in to internal. That is what Jira itself does
 * and what this server did before the setting existed, so an upgrade never
 * silently stops replies from reaching customers.
 */
export const DEFAULT_COMMENT: CommentDefault = 'public';

// ---------------------------------------------------------------------------
// config.json schemas
// ---------------------------------------------------------------------------

const HttpsUrlSchema = z.url({ protocol: /^https$/i, error: 'Expected an HTTPS URL' });

/** Schema for a single project entry inside config.json. */
export const ProjectConfigSchema = z.object({
  url: HttpsUrlSchema,
  language: LanguageCodeSchema.optional(),
  default_comment: CommentDefaultSchema.optional(),
});

// ---------------------------------------------------------------------------
// Confluence body format
// ---------------------------------------------------------------------------

/**
 * How page bodies are exchanged with a Confluence space.
 *
 * - `markdown` -- bodies are markdown, converted to and from ADF. Readable and
 *   easy for an assistant to author, but it cannot express Confluence macros,
 *   page links or attachment references.
 * - `storage` -- bodies are Confluence's own XHTML. Everything the editor can
 *   produce survives a round-trip, at the cost of being harder to write.
 *
 * A space whose pages were authored anywhere other than this tool is almost
 * certainly `storage`: panels, tables of contents and page links are all
 * storage-only markup, and writing markdown over them deletes them.
 */
export const BODY_FORMATS = ['markdown', 'storage'] as const;

export const BodyFormatSchema = z.enum(BODY_FORMATS);

export type BodyFormat = z.infer<typeof BodyFormatSchema>;

/** Format assumed when neither the space nor the config file states one. */
export const DEFAULT_BODY_FORMAT: BodyFormat = 'markdown';

/**
 * Schema for a single Confluence space entry inside config.json.
 *
 * Shape mirrors {@link ProjectConfigSchema}: the space key routes to a site
 * URL, and the optional language and format override the global defaults for
 * content written into that space.
 */
export const SpaceConfigSchema = z.object({
  url: HttpsUrlSchema,
  language: LanguageCodeSchema.optional(),
  format: BodyFormatSchema.optional(),
});

// ---------------------------------------------------------------------------
// Tempo
// ---------------------------------------------------------------------------

/**
 * Tempo Cloud REST API base URL used when config.json names none.
 *
 * Tempo also serves region-pinned hosts (`api.eu.tempo.io`, `api.us.tempo.io`)
 * for sites with a data residency requirement; the global host answers for
 * everyone else. The trailing `/4` is the API version and belongs to the URL.
 */
export const DEFAULT_TEMPO_API_URL = 'https://api.tempo.io/4';

/** Schema for the entire config.json file. */
export const ConfigFileSchema = z
  .object({
    projects: z.record(z.string(), ProjectConfigSchema),
    default_project: z.string(),
    default_language: LanguageCodeSchema.optional(),
    default_comment: CommentDefaultSchema.optional(),
    spaces: z.record(z.string(), SpaceConfigSchema).optional(),
    default_space: z.string().optional(),
    default_format: BodyFormatSchema.optional(),
    tempo_api_url: HttpsUrlSchema.optional(),
  })
  .refine((c) => c.default_project in c.projects, {
    message: 'default_project must reference a configured project',
  })
  .refine(
    (c) => c.default_space === undefined || c.default_space in (c.spaces ?? {}),
    { message: 'default_space must reference a configured space' },
  );

// ---------------------------------------------------------------------------
// credentials.json schemas
// ---------------------------------------------------------------------------

/**
 * Schema for a single credential pair (username + API token).
 *
 * `tempo_token` is the separate Tempo API token for the same site. Tempo is a
 * Marketplace app with its own token store, so the Jira token never reaches
 * it; the field is optional because most installations never call Tempo.
 */
export const SingleCredentialsSchema = z.object({
  username: z.string().email(),
  api_token: z.string().min(1),
  tempo_token: z.string().min(1).optional(),
});

/** Schema for per-instance credentials with a default fallback. */
export const MultiCredentialsSchema = z.object({
  default: SingleCredentialsSchema,
  instances: z.record(z.string().url(), SingleCredentialsSchema).optional(),
});

/**
 * Union schema for credentials.json.
 *
 * Accepts two formats:
 *  - **Format A** (legacy): `{ username, api_token }` -- single credential for all instances.
 *  - **Format B** (new):    `{ default, instances? }` -- per-instance credentials with fallback.
 */
export const CredentialsFileSchema = z.union([
  SingleCredentialsSchema,
  MultiCredentialsSchema,
]);

// ---------------------------------------------------------------------------
// Merged / runtime schemas
// ---------------------------------------------------------------------------

/** Schema for a fully-resolved Jira instance (project URL + credentials). */
export const JiraInstanceConfigSchema = z.object({
  url: HttpsUrlSchema,
  username: z.string().email(),
  api_token: z.string().min(1),
  language: LanguageCodeSchema,
  tempo_token: z.string().min(1).optional(),
  /** The project's own value, else config.json's global one. Unset means {@link DEFAULT_COMMENT}. */
  default_comment: CommentDefaultSchema.optional(),
});

/** Schema for the complete, merged configuration used at runtime. */
export const JiraConfigSchema = z.object({
  projects: z.record(z.string(), JiraInstanceConfigSchema),
  default_project: z.string(),
  default_language: LanguageCodeSchema,
  credentials: SingleCredentialsSchema,
  tempo_api_url: HttpsUrlSchema,
});

/** Schema for a fully-resolved Confluence space (site URL + credentials). */
export const ConfluenceSpaceInstanceConfigSchema = z.object({
  url: HttpsUrlSchema,
  username: z.string().email(),
  api_token: z.string().min(1),
  language: LanguageCodeSchema,
  format: BodyFormatSchema,
});

/**
 * Schema for the merged Confluence configuration used at runtime.
 *
 * `default_space` stays optional: a site may have exactly one configured
 * space, in which case every tool call can omit `space_key`.
 */
export const ConfluenceConfigSchema = z.object({
  spaces: z.record(z.string(), ConfluenceSpaceInstanceConfigSchema),
  default_space: z.string().optional(),
  default_language: LanguageCodeSchema,
  default_format: BodyFormatSchema,
  credentials: SingleCredentialsSchema,
});

// ---------------------------------------------------------------------------
// Inferred types
// ---------------------------------------------------------------------------

export type ProjectConfig = z.infer<typeof ProjectConfigSchema>;
export type SpaceConfig = z.infer<typeof SpaceConfigSchema>;
export type ConfigFile = z.infer<typeof ConfigFileSchema>;
export type SingleCredentials = z.infer<typeof SingleCredentialsSchema>;
export type MultiCredentials = z.infer<typeof MultiCredentialsSchema>;
export type CredentialsFile = z.infer<typeof CredentialsFileSchema>;

/**
 * Normalized internal credential store.
 *
 * Regardless of the file format (A or B), the loader converts credentials
 * into this shape before merging into projects.
 */
export interface NormalizedCredentials {
  readonly default: SingleCredentials;
  readonly instances: Readonly<Record<string, SingleCredentials>>;
}

/** @deprecated Use {@link CredentialsFile} instead. Kept for backward compatibility. */
export type CredentialsConfig = SingleCredentials;
export type JiraInstanceConfig = z.infer<typeof JiraInstanceConfigSchema>;
export type JiraConfig = z.infer<typeof JiraConfigSchema>;
export type ConfluenceSpaceInstanceConfig = z.infer<
  typeof ConfluenceSpaceInstanceConfigSchema
>;
export type ConfluenceConfig = z.infer<typeof ConfluenceConfigSchema>;

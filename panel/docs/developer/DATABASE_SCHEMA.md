---
title: Reteia — Database Schema Reference
description: The schema is large, so the model is split by subsystem. Dashed relationships indicate optional/nullable FKs; solid lines indicate required FKs.
audience: developer
tags: [developer, database, schema, reteia, reference]
last_verified: 2026-10-21
status: verified
---
# Reteia — Database Schema Reference

> Generated from `sqlite3 panel/database/panel.db ".schema"` and the `panel/src/db.ts` bootstrap.
> Database: SQLite (`bun:sqlite`) with WAL mode and `PRAGMA foreign_keys = ON`.
> Conventions: `created_at`/`updated_at` are ISO-8601 text; boolean flags are `INTEGER` (`0`/`1`); JSON data is stored as `TEXT`.

---

## 1. ER Diagrams

The schema is large, so the model is split by subsystem. Dashed relationships indicate optional/nullable FKs; solid lines indicate required FKs.

### 1.1 Core Users, RBAC, and Audit

```mermaid
erDiagram
    USERS ||--o{ USER_ROLES : has
    ROLES ||--o{ USER_ROLES : assigned_to
    ROLES ||--o{ ROLE_PERMISSIONS : grants
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : included_in
    USERS ||--o{ AUDIT_LOGS : generates
    USERS ||--o{ LOGIN_ATTEMPTS : attempts
```

### 1.2 Content, Campaigns, and Publishing

```mermaid
erDiagram
    USERS ||--o{ DRAFTS : creates
    CAMPAIGNS ||--o{ DRAFTS : contains
    DRAFTS ||--o{ DRAFT_REVISIONS : versions
    DRAFTS ||--o{ PUBLICATION_FEEDBACK : receives
    DRAFTS ||--o{ PUBLICATIONS : published_as
    DRAFTS ||--o{ DRAFT_EDIT_LOCKS : locked
    DRAFTS ||--o{ IMAGE_GENERATIONS : generates
    DRAFTS ||--o{ AUDIO_JOBS : has
    PUBLICATIONS ||--o{ SOCIAL_METRICS : tracks
    PUBLICATIONS ||--o{ LINKEDIN_ANALYTICS : tracks
    PUBLICATIONS ||--o{ SOCIAL_CONTENT_SCORES : scored
    PUBLICATIONS ||--|| VIDEO_PROJECTS : uses
```

### 1.3 Social Accounts

```mermaid
erDiagram
    LINKEDIN_ACCOUNTS
    TWITTER_ACCOUNTS
    FACEBOOK_ACCOUNTS
    INSTAGRAM_ACCOUNTS
    BLUESKY_ACCOUNTS
    TIKTOK_ACCOUNTS
    PINTEREST_ACCOUNTS
    GOOGLE_BUSINESS_ACCOUNTS
    YOUTUBE_ACCOUNTS
    THREADS_ACCOUNTS
    WHATSAPP_ACCOUNTS
    MASTODON_ACCOUNTS
    PUBLICATIONS ||--o{ SOCIAL_METRICS : has
```

### 1.4 Media Generation

```mermaid
erDiagram
    IMAGE_CONFIGS
    VIDEO_CONFIGS
    AUDIO_CONFIGS
    VIDEO_JOBS ||--|| VIDEO_PROJECTS : produces
    AUDIO_JOBS ||--o{ VIDEO_PROJECTS : mixed_into
    IMAGE_COMPOSITIONS
    IMAGE_VARIANTS
    IMAGE_GENERATIONS
    ASSET_RELATIONS
```

### 1.5 Advertising

```mermaid
erDiagram
    AD_ACCOUNTS ||--o{ AD_CAMPAIGNS : owns
    AD_ACCOUNTS ||--o{ AD_CREATIVES : owns
    AD_ACCOUNTS ||--o{ AUDIENCE_SEGMENTS : owns
    AD_ACCOUNTS ||--o{ AD_COMMENTS : receives
    AD_CAMPAIGNS ||--o{ AD_SETS : contains
    AD_SETS ||--o{ ADS : contains
    AD_CREATIVES ||--o{ ADS : used_by
    ADS ||--o{ AD_METRICS : has
    ADS_JOBS
    AD_RATE_LIMIT_STATE
```

### 1.6 Ops, License, Updates

> [!INFO]
> CW-88 (2026-09-21): the `ops_*` tables (ops_customers, ops_instances,
> ops_instance_features, ops_heartbeats, ops_support_tickets) were dropped —
> leftovers of the licenses/ops subsystem excised in CW-15. The migration in
> `scripts/migrate.ts` drops them on existing installs.

```mermaid
erDiagram
    PENDING_HEARTBEATS
    RELEASES
    UPDATE_JOBS
    SLA_POLICIES
```

### 1.7 Analytics, Billing, Communication, and Automation

```mermaid
erDiagram
    BILLING_ACCOUNTS ||--o{ PAYMENTS : has
    BILLING_ACCOUNTS ||--o{ CREDIT_TRANSACTIONS : has
    BILLING_ACCOUNTS ||--o{ USAGE_LOGS : consumes
    CREDIT_PACKAGES
    PROVIDER_CREDIT_CONFIGS
    PROVIDER_CREDIT_BALANCES
    EMAIL_CONFIGS
    EMAIL_CAMPAIGNS
    WORDPRESS_SITES
    WEBHOOKS
    SCHEDULED_REPORTS
    NARRATIVE_REPORTS
    RSS_FEEDS ||--o{ RSS_ITEMS : contains
    COMPETITORS ||--o{ COMPETITOR_POSTS : has
    HASHTAG_BANK
    LISTENING_QUERIES ||--o{ LISTENING_MENTIONS : collects
    SAVED_REPLIES
    RECYCLING_QUEUE
    LINKINBIO_PAGES
    UTM_LINKS ||--o{ UTM_METRICS : has
    ADVOCACY_CAMPAIGNS ||--o{ ADVOCACY_SHARES : has
    INFLUENCERS ||--o{ INFLUENCER_COLLABORATIONS : has
    SOCIAL_INBOX_ITEMS ||--o{ SOCIAL_INBOX_REPLIES : has
    SOCIALCORE_KIT_CAMPAIGNS ||--o{ SOCIALCORE_KIT_ASSETS : generates
    REVIEWS
    CASE_STUDIES
    BRAND_VOICE_PROFILES
    API_KEYS
    SECURITY_EVENTS
```

### 1.8 Agentic Runtime (CW-90/91)

Event-sourced runtime for autonomous AI agent runs. Relationships are logical
(ENFORCED foreign keys are intentionally not declared; ids are TEXT uuids).

```mermaid
erDiagram
    AGENT_RUNS ||--o{ WORKFLOW_EVENTS : logs
    AGENT_RUNS ||--o{ LLM_CALLS : records
    AGENT_RUNS ||--o{ BLACKBOARD_ENTRIES : shares
    AGENT_RUNS ||--o{ APPROVAL_MEMORY : remembers
    WORKFLOW_DEFINITIONS ||--o{ AGENT_RUNS : executes
    AGENT_ROLES
    TENANT_BUDGETS
```

---

## 2. Table Reference by Category

> [!INFO]
> This reference covers the main subsystems. A set of minor support tables is
> ensured in code (`scripts/migrate.ts`, `src/db.ts` and module files) but not
> diagrammed here: `brand_knowledge_base`, `cookie_consent`,
> `data_retention_policies`, `draft_cursor_positions`, `draft_field_edits`,
> `gdpr_deletion_requests`, `hubspot_connections`, `instance_commands`,
> `knowledge_sources`, `looker_studio_connections`, `phrases_to_avoid`,
> `prompt_versions`, `reddit_accounts`, `salesforce_connections`,
> `search_verifications`, `slack_connections`, `telegram_accounts`,
> `test_reports`, `tutorial_progress`, `twitch_accounts`, `user_data_exports`,
> `video_tutorials`, `webhook_integrations`, `webhook_logs`.
> Check `CREATE TABLE IF NOT EXISTS` in the source for their exact shape.

### Users, RBAC, and Audit

#### `users`

**Purpose:** Panel login accounts. Passwords are bcrypt hashes; totp_secret stores the TOTP secret or the sentinel 'PENDING_SETUP'.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `username` | TEXT UNIQUE NOT NULL |
| `password_hash` | TEXT NOT NULL |
| `totp_secret` | TEXT NOT NULL |
| `role` | TEXT NOT NULL DEFAULT 'editor' CHECK(role IN ('admin', 'editor', 'advocate')) |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:** None (PRIMARY KEY is implicit)

**Triggers:** None

#### `roles`

**Purpose:** Named RBAC roles (superadmin, admin, editor, viewer, developer, advocate).

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT UNIQUE NOT NULL |
| `description` | TEXT |
| `is_default` | INTEGER NOT NULL DEFAULT 0 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:** None (PRIMARY KEY is implicit)

**Triggers:** None

#### `permissions`

**Purpose:** Granular permission definitions grouped by resource and action.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT UNIQUE NOT NULL |
| `description` | TEXT |
| `resource` | TEXT NOT NULL |
| `action` | TEXT NOT NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:** None (PRIMARY KEY is implicit)

**Triggers:** None

#### `role_permissions`

**Purpose:** Many-to-many mapping of roles to permissions.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `role_id` | INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE |
| `permission_id` | INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE |

**Foreign keys:**
- `role_id` → `roles(id)`
- `permission_id` → `permissions(id)`

**Indexes:** None (PRIMARY KEY is implicit)

**Triggers:** None

#### `user_roles`

**Purpose:** Many-to-many mapping of users to roles. A user may have multiple roles.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `user_id` | INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE |
| `role_id` | INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE |

**Foreign keys:**
- `user_id` → `users(id)`
- `role_id` → `roles(id)`

**Indexes:**
- `idx_user_roles_user_id` on (user_id)
- `idx_user_roles_role_id` on (role_id)

**Triggers:** None

#### `audit_logs`

**Purpose:** Human-readable audit trail of user actions with IP address.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `user_id` | INTEGER REFERENCES users(id) ON DELETE SET NULL |
| `username` | TEXT |
| `action` | TEXT NOT NULL |
| `resource` | TEXT NOT NULL |
| `resource_id` | TEXT |
| `details` | TEXT |
| `ip_address` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `user_id` → `users(id)`

**Indexes:**
- `idx_audit_logs_created_at` on (created_at DESC)
- `idx_audit_logs_resource` on (resource, resource_id)

**Triggers:** None

#### `login_attempts`

**Purpose:** Failed and successful login attempts used for brute-force detection.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `ip_address` | TEXT NOT NULL |
| `username` | TEXT |
| `attempted_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `success` | INTEGER NOT NULL DEFAULT 0 |

**Foreign keys:** None

**Indexes:**
- `idx_login_attempts_ip_at` on (ip_address, attempted_at)
- `idx_login_attempts_at` on (attempted_at)

**Triggers:** None

#### `security_events`

**Purpose:** Machine-generated security observations (auth failures, scan paths, rate limits).

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `event_type` | TEXT NOT NULL |
| `severity` | TEXT NOT NULL DEFAULT 'info' CHECK(severity IN ('info', 'warning', 'medium', 'high', 'critical')) |
| `ip_address` | TEXT |
| `path` | TEXT |
| `details` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_security_events_type` on (event_type)
- `idx_security_events_ip` on (ip_address)
- `idx_security_events_created_at` on (created_at DESC)

**Triggers:** None

#### `api_keys`

**Purpose:** Scoped, revocable API keys for extension and integrations. key_hash is SHA-256.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `key_hash` | TEXT NOT NULL UNIQUE |
| `scopes` | TEXT NOT NULL DEFAULT '[]' |
| `is_active` | INTEGER NOT NULL DEFAULT 1 |
| `last_used_at` | TEXT |
| `created_by` | INTEGER REFERENCES users(id) ON DELETE SET NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `created_by` → `users(id)`

**Indexes:**
- `idx_api_keys_key_hash` on (key_hash)
- `idx_api_keys_active` on (is_active)

**Triggers:** None

#### `help_progress`

**Purpose:** Per-user completion state for in-app help checklists.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `user_id` | INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE |
| `completed` | INTEGER NOT NULL DEFAULT 0 |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `user_id` → `users(id)`

**Indexes:**
- `idx_help_progress_user_id` on (user_id)

**Triggers:** None

### Configuration and Brand

#### `app_settings`

**Purpose:** Key/value editable settings (MCP, webhooks, license server, etc.).

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `key` | TEXT PRIMARY KEY |
| `value` | TEXT NOT NULL DEFAULT '' |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:** None (PRIMARY KEY is implicit)

**Triggers:** None

#### `brand_settings`

**Purpose:** Key/value brand configuration (colors, logo path, etc.).

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `key` | TEXT UNIQUE NOT NULL |
| `value` | TEXT NOT NULL DEFAULT '' |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_brand_settings_key` on (key)

**Triggers:** None

#### `brand_voice_profiles`

**Purpose:** Active brand voice examples and rules.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `brand_id` | INTEGER NOT NULL DEFAULT 1 REFERENCES brand_settings(id) ON DELETE CASCADE |
| `name` | TEXT NOT NULL |
| `description` | TEXT |
| `tone_words` | TEXT NOT NULL DEFAULT '[]' |
| `forbidden_words` | TEXT NOT NULL DEFAULT '[]' |
| `slop_terms` | TEXT NOT NULL DEFAULT '[]' |
| `example_phrases` | TEXT NOT NULL DEFAULT '[]' |
| `example_drafts` | TEXT NOT NULL DEFAULT '[]' |
| `generated_rules` | TEXT |
| `is_active` | INTEGER NOT NULL DEFAULT 0 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `tenant_id` | TEXT NOT NULL DEFAULT 'default' |

**Foreign keys:**
- `brand_id` → `brand_settings(id)`

**Indexes:**
- `idx_brand_voice_profiles_brand_id` on (brand_id)
- `idx_brand_voice_profiles_active` on (brand_id, is_active)
- `idx_brand_voice_profiles_tenant_id` on (tenant_id)

**Triggers:** None

#### `backup_configs`

**Purpose:** Remote SFTP/S3 backup targets.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `provider` | TEXT NOT NULL CHECK(provider IN ('sftp', 's3')) |
| `name` | TEXT NOT NULL |
| `host` | TEXT |
| `port` | INTEGER |
| `username` | TEXT |
| `password` | TEXT |
| `private_key` | TEXT |
| `bucket` | TEXT |
| `path` | TEXT |
| `region` | TEXT |
| `enabled` | INTEGER NOT NULL DEFAULT 1 |
| `last_backup_at` | TEXT |
| `last_error` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_backup_configs_enabled` on (enabled)

**Triggers:** None

#### `media_assets`

**Purpose:** Asset library entries (images, logos, fonts, sounds, videos).

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `type` | TEXT NOT NULL CHECK(type IN ('image', 'logo', 'font', 'sound', 'video')) |
| `filename` | TEXT NOT NULL |
| `original_name` | TEXT |
| `folder` | TEXT NOT NULL DEFAULT 'general' |
| `tags` | TEXT NOT NULL DEFAULT '[]' |
| `description` | TEXT |
| `sort_order` | INTEGER NOT NULL DEFAULT 0 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `mime_type` | TEXT |
| `size_bytes` | INTEGER |
| `created_by` | INTEGER |

**Foreign keys:** None

**Indexes:**
- `idx_media_assets_type` on (type)
- `idx_media_assets_folder` on (folder)
- `idx_media_assets_name` on (name)

**Triggers:** None

#### `websites`

**Purpose:** Deployable website targets.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `slug` | TEXT UNIQUE NOT NULL |
| `url` | TEXT |
| `is_active` | INTEGER NOT NULL DEFAULT 1 |
| `is_default` | INTEGER NOT NULL DEFAULT 0 |
| `deploy_method` | TEXT NOT NULL DEFAULT 'ssh_rsync' CHECK(deploy_method IN ('ssh_rsync', 'local', 'webhook')) |
| `ssh_host` | TEXT |
| `ssh_user` | TEXT |
| `ssh_key_path` | TEXT |
| `ssh_opts_extra` | TEXT |
| `remote_path` | TEXT |
| `local_source_path` | TEXT |
| `verify_url` | TEXT |
| `api_endpoint` | TEXT |
| `api_key` | TEXT |
| `webhook_url` | TEXT |
| `sort_order` | INTEGER NOT NULL DEFAULT 0 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_websites_active` on (is_active)
- `idx_websites_default` on (is_default)
- `idx_websites_sort_order` on (sort_order)
- `idx_websites_slug` on (slug)

**Triggers:** None

#### `llm_configs`

**Purpose:** LLM provider configurations for the router.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `provider` | TEXT NOT NULL |
| `name` | TEXT NOT NULL |
| `endpoint` | TEXT |
| `api_key` | TEXT |
| `model` | TEXT NOT NULL |
| `temperature` | REAL DEFAULT 0.7 |
| `max_tokens` | INTEGER DEFAULT 2000 |
| `sort_order` | INTEGER NOT NULL DEFAULT 0 |
| `is_default` | INTEGER NOT NULL DEFAULT 0 |
| `is_active` | INTEGER NOT NULL DEFAULT 1 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `is_local` | INTEGER DEFAULT 0 |
| `cost_cap_usd` | REAL |
| `timeout_ms` | INTEGER DEFAULT 30000 |
| `retries` | INTEGER DEFAULT 1 |

**Foreign keys:** None

**Indexes:** None (PRIMARY KEY is implicit)

**Triggers:** None

### Content and Publishing

#### `drafts`

**Purpose:** Central content table: posts, articles, and thread entries with workflow status.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `title` | TEXT NOT NULL |
| `content` | TEXT NOT NULL |
| `content_type` | TEXT NOT NULL CHECK(content_type IN ('post', 'article')) |
| `tone` | TEXT |
| `keywords` | TEXT |
| `target` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'published')) |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `hero_image` | TEXT |
| `hero_alt` | TEXT |
| `category` | TEXT DEFAULT 'ia' |
| `country` | TEXT DEFAULT 'both' |
| `ab_test_id` | TEXT |
| `ab_variant` | INTEGER DEFAULT 1 |
| `network` | TEXT |
| `reference_image` | TEXT |
| `edit_instruction` | TEXT |
| `approved_by` | TEXT |
| `campaign_id` | INTEGER REFERENCES campaigns(id) ON DELETE SET NULL |
| `campaign_order` | INTEGER DEFAULT 0 |
| `is_thread_post` | INTEGER DEFAULT 0 |
| `thread_parent_id` | INTEGER REFERENCES drafts(id) ON DELETE SET NULL |
| `thread_order` | INTEGER DEFAULT 0 |
| `content_html` | TEXT |

**Foreign keys:**
- `campaign_id` → `campaigns(id)`
- `thread_parent_id` → `drafts(id)`

**Indexes:**
- `idx_drafts_status` on (status)
- `idx_drafts_campaign_id` on (campaign_id)
- `idx_drafts_thread_parent` on (thread_parent_id)

**Triggers:** None

#### `draft_revisions`

**Purpose:** Version history for draft content.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `draft_id` | INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE |
| `title` | TEXT NOT NULL |
| `content` | TEXT NOT NULL |
| `hero_image` | TEXT |
| `hero_alt` | TEXT |
| `category` | TEXT |
| `country` | TEXT |
| `changed_by` | TEXT NOT NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `content_html` | TEXT |

**Foreign keys:**
- `draft_id` → `drafts(id)`

**Indexes:**
- `idx_draft_revisions_draft_id` on (draft_id)

**Triggers:** None

#### `publication_feedback`

**Purpose:** User feedback (1-5 rating + comment) attached to drafts.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `draft_id` | INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE |
| `rating` | INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5) |
| `comment` | TEXT |
| `created_by` | TEXT NOT NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `draft_id` → `drafts(id)`

**Indexes:**
- `idx_publication_feedback_draft_id` on (draft_id)

**Triggers:** None

#### `publications`

**Purpose:** One row per dispatched or scheduled post per channel. Tracks external_id, status, and URL.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `draft_id` | INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE |
| `channel` | TEXT NOT NULL CHECK(channel IN ('blog', 'linkedin_personal', 'linkedin_page', 'linkedin_community', 'twitter', 'facebook_page', 'instagram', 'bluesky', 'tiktok', 'pinterest', 'google_business', 'youtube', 'threads', 'whatsapp', 'mastodon')) |
| `account_id` | INTEGER |
| `video_project_id` | INTEGER REFERENCES video_projects(id) ON DELETE SET NULL |
| `external_id` | TEXT |
| `published_at` | TEXT |
| `scheduled_at` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'success', 'error')) |
| `url` | TEXT |
| `error_message` | TEXT |
| `view_count` | INTEGER NOT NULL DEFAULT 0 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `draft_id` → `drafts(id)`
- `video_project_id` → `video_projects(id)`

**Indexes:**
- `idx_publications_draft_id` on (draft_id)
- `idx_publications_unique_success` UNIQUE on (draft_id, channel, COALESCE(account_id, 0)

**Triggers:** None

#### `campaigns`

**Purpose:** Editorial/marketing campaigns grouping drafts.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `description` | TEXT |
| `objective` | TEXT |
| `target_audience` | TEXT |
| `keywords` | TEXT |
| `status` | TEXT DEFAULT 'active' CHECK(status IN ('active','paused','completed','archived')) |
| `desired_posts` | INTEGER DEFAULT 5 |
| `posts_created` | INTEGER DEFAULT 0 |
| `created_at` | TEXT DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_campaigns_status` on (status)

**Triggers:** None

#### `generation_jobs`

**Purpose:** Background AI content generation jobs (post/article/pack).

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `user_id` | INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE |
| `topic` | TEXT NOT NULL |
| `format` | TEXT NOT NULL CHECK(format IN ('post', 'article', 'pack')) |
| `status` | TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running', 'completed', 'error')) |
| `params` | TEXT NOT NULL DEFAULT '{}' |
| `post_result` | TEXT |
| `article_result` | TEXT |
| `error_message` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `image_result` | TEXT |

**Foreign keys:**
- `user_id` → `users(id)`

**Indexes:**
- `idx_generation_jobs_user_id` on (user_id)
- `idx_generation_jobs_status` on (status)

**Triggers:** None

#### `research_jobs`

**Purpose:** Background research report generation jobs.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `user_id` | INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE |
| `topic` | TEXT NOT NULL |
| `objective` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running', 'completed', 'error')) |
| `report` | TEXT |
| `plan` | TEXT |
| `approved` | INTEGER NOT NULL DEFAULT 0 |
| `file_path` | TEXT |
| `error_message` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `user_id` → `users(id)`

**Indexes:**
- `idx_research_jobs_user_id` on (user_id)

**Triggers:** None

#### `agent_tasks`

**Purpose:** Coworker-agent tasks queued for execution.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `user_id` | INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE |
| `task_type` | TEXT NOT NULL CHECK(task_type IN ('research', 'generate_content', 'refresh_site_context', 'run_tests', 'custom', 'plan')) |
| `title` | TEXT NOT NULL |
| `prompt` | TEXT NOT NULL |
| `params` | TEXT NOT NULL DEFAULT '{}' |
| `status` | TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'running', 'completed', 'error', 'cancelled')) |
| `result` | TEXT |
| `logs` | TEXT |
| `approved` | INTEGER NOT NULL DEFAULT 0 |
| `error_message` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `user_id` → `users(id)`

**Indexes:**
- `idx_agent_tasks_user_id` on (user_id)
- `idx_agent_tasks_status` on (status)

**Triggers:** None

#### `agent_workflows`

**Purpose:** Multi-step agent workflows requiring approval.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `user_id` | INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE |
| `campaign_id` | INTEGER REFERENCES campaigns(id) ON DELETE SET NULL |
| `status` | TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running','paused','completed','error','cancelled')) |
| `current_step` | TEXT NOT NULL DEFAULT 'pending_approval_strategy' |
| `steps_json` | TEXT NOT NULL DEFAULT '[]' |
| `result_json` | TEXT |
| `requires_approval` | INTEGER NOT NULL DEFAULT 1 |
| `approved_by` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `user_id` → `users(id)`
- `campaign_id` → `campaigns(id)`

**Indexes:**
- `idx_agent_workflows_user_id` on (user_id)
- `idx_agent_workflows_status` on (status)

**Triggers:** None

#### `prompts`

**Purpose:** Master and domain prompts (system_master, image_master, etc.).

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `content` | TEXT NOT NULL |
| `is_default` | INTEGER NOT NULL DEFAULT 0 |
| `is_active` | INTEGER NOT NULL DEFAULT 1 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `category` | TEXT DEFAULT 'system' |
| `type` | TEXT NOT NULL DEFAULT 'text' |

**Foreign keys:** None

**Indexes:** None (PRIMARY KEY is implicit)

**Triggers:** None

#### `site_context`

**Purpose:** RAG source pages scraped from the customer's website.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `source` | TEXT NOT NULL UNIQUE |
| `title` | TEXT |
| `content` | TEXT NOT NULL |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:** None (PRIMARY KEY is implicit)

**Triggers:** None

#### `site_context_chunks`

**Purpose:** Chunked RAG content with embeddings. Cada chunk lleva el fingerprint del espacio de embeddings (`proveedor:modelo`) para que la búsqueda pinee la query al mismo espacio y nunca mezcle vectores de distintos providers (CW-192).

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `source` | TEXT NOT NULL |
| `chunk_index` | INTEGER NOT NULL |
| `content` | TEXT NOT NULL |
| `embedding` | TEXT NOT NULL |
| `model` | TEXT (fingerprint del espacio: `ollama:bge-m3`, `openrouter:text-embedding-3-small`, `keyword-fallback:v1`; NULL en filas legadas) |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_site_context_chunks_source` on (source)

**Triggers:** None

#### `memory_vectors`

**Purpose:** Local vector memory for context-aware generation.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `source` | TEXT NOT NULL |
| `content` | TEXT NOT NULL |
| `embedding` | TEXT NOT NULL |
| `metadata` | TEXT NOT NULL DEFAULT '{}' |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_memory_vectors_source` on (source)
- `idx_memory_vectors_source_created` on (source, created_at DESC)
- `idx_memory_vectors_created_at` on (created_at DESC)

**Triggers:** None

#### `socialcore_kit_campaigns`

**Purpose:** One-click content-kit campaigns.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `theme` | TEXT NOT NULL |
| `networks` | TEXT NOT NULL DEFAULT '[]' |
| `status` | TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','generating','completed','error')) |
| `created_by` | INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `created_by` → `users(id)`

**Indexes:**
- `idx_socialcore_kit_campaigns_status` on (status)
- `idx_socialcore_kit_campaigns_created_by` on (created_by)

**Triggers:** None

#### `socialcore_kit_assets`

**Purpose:** Generated copy/hashtags/CTA/image assets for a kit campaign.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `campaign_id` | INTEGER NOT NULL REFERENCES socialcore_kit_campaigns(id) ON DELETE CASCADE |
| `network` | TEXT NOT NULL |
| `asset_type` | TEXT NOT NULL CHECK(asset_type IN ('copy','hashtags','cta','image')) |
| `content` | TEXT NOT NULL |
| `media_asset_id` | INTEGER REFERENCES media_assets(id) ON DELETE SET NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `campaign_id` → `socialcore_kit_campaigns(id)`
- `media_asset_id` → `media_assets(id)`

**Indexes:**
- `idx_socialcore_kit_assets_campaign` on (campaign_id)
- `idx_socialcore_kit_assets_network` on (network)
- `idx_socialcore_kit_assets_type` on (asset_type)

**Triggers:** None

#### `case_studies`

**Purpose:** ABM case studies and testimonials.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `title` | TEXT NOT NULL |
| `client_name` | TEXT NOT NULL |
| `industry` | TEXT |
| `challenge` | TEXT NOT NULL DEFAULT '' |
| `solution` | TEXT NOT NULL DEFAULT '' |
| `results_json` | TEXT NOT NULL DEFAULT '[]' |
| `quote` | TEXT |
| `author` | TEXT |
| `role` | TEXT |
| `logo_url` | TEXT |
| `featured` | INTEGER NOT NULL DEFAULT 0 |
| `country` | TEXT DEFAULT 'both' CHECK(country IN ('ar', 'py', 'both')) |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_case_studies_featured` on (featured)
- `idx_case_studies_country` on (country)
- `idx_case_studies_created_at` on (created_at DESC)

**Triggers:** None

#### `content_templates`

**Purpose:** Reusable content templates with prompt_template and variables.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `network` | TEXT NOT NULL DEFAULT 'all' |
| `industry` | TEXT NOT NULL DEFAULT 'General' |
| `objective` | TEXT NOT NULL DEFAULT 'awareness' |
| `tone` | TEXT NOT NULL DEFAULT 'profesional' |
| `prompt_template` | TEXT NOT NULL |
| `variables_json` | TEXT NOT NULL DEFAULT '{}' |
| `is_default` | INTEGER NOT NULL DEFAULT 0 |
| `created_by` | INTEGER REFERENCES users(id) ON DELETE SET NULL |
| `usage_count` | INTEGER NOT NULL DEFAULT 0 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `created_by` → `users(id)`

**Indexes:**
- `idx_content_templates_network` on (network)
- `idx_content_templates_industry` on (industry)
- `idx_content_templates_objective` on (objective)
- `idx_content_templates_usage` on (usage_count DESC)

**Triggers:** None

#### `research_requests`

**Purpose:** Research advisor requests with proposed/approved actions.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `topic` | TEXT NOT NULL |
| `scope` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'researching', 'completed', 'rejected')) |
| `report` | TEXT |
| `proposed_actions` | TEXT NOT NULL DEFAULT '[]' |
| `approved_actions` | TEXT NOT NULL DEFAULT '[]' |
| `created_by` | INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `created_by` → `users(id)`

**Indexes:**
- `idx_research_requests_created_by` on (created_by)
- `idx_research_requests_status` on (status)
- `idx_research_requests_created_at` on (created_at DESC)

**Triggers:** None

### Social Accounts

#### `linkedin_accounts`

**Purpose:** LinkedIn OAuth credentials and page/community metadata.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `account_type` | TEXT NOT NULL CHECK(account_type IN ('personal', 'page', 'community')) |
| `name` | TEXT NOT NULL |
| `linkedin_id` | TEXT |
| `profile_url` | TEXT |
| `access_token` | TEXT |
| `refresh_token` | TEXT |
| `expires_at` | TEXT |
| `scopes` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')) |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `organization_urn` | TEXT |

**Foreign keys:** None

**Indexes:**
- `idx_linkedin_accounts_status` on (status)

**Triggers:** None

#### `twitter_accounts`

**Purpose:** X/Twitter OAuth credentials.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `account_type` | TEXT NOT NULL DEFAULT 'personal' CHECK(account_type IN ('personal')) |
| `name` | TEXT NOT NULL |
| `username` | TEXT |
| `access_token` | TEXT NOT NULL |
| `refresh_token` | TEXT |
| `expires_at` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')) |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_twitter_accounts_status` on (status)

**Triggers:** None

#### `facebook_accounts`

**Purpose:** Facebook Page OAuth credentials.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `page_id` | TEXT |
| `page_access_token` | TEXT |
| `user_access_token` | TEXT |
| `refresh_token` | TEXT |
| `expires_at` | TEXT |
| `scopes` | TEXT |
| `metadata` | TEXT NOT NULL DEFAULT '{}' |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')) |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_facebook_accounts_status` on (status)

**Triggers:** None

#### `instagram_accounts`

**Purpose:** Instagram Business OAuth credentials.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `instagram_id` | TEXT |
| `page_id` | TEXT |
| `access_token` | TEXT |
| `metadata` | TEXT NOT NULL DEFAULT '{}' |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')) |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_instagram_accounts_status` on (status)

**Triggers:** None

#### `bluesky_accounts`

**Purpose:** Bluesky app-password sessions.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `handle` | TEXT NOT NULL |
| `app_password` | TEXT |
| `access_token` | TEXT |
| `did` | TEXT |
| `service` | TEXT NOT NULL DEFAULT 'bsky.social' |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')) |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_bluesky_accounts_status` on (status)

**Triggers:** None

#### `tiktok_accounts`

**Purpose:** TikTok OAuth credentials.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `open_id` | TEXT |
| `access_token` | TEXT |
| `refresh_token` | TEXT |
| `expires_at` | TEXT |
| `scopes` | TEXT |
| `metadata` | TEXT NOT NULL DEFAULT '{}' |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')) |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_tiktok_accounts_status` on (status)

**Triggers:** None

#### `pinterest_accounts`

**Purpose:** Pinterest OAuth credentials.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `board_id` | TEXT |
| `access_token` | TEXT |
| `refresh_token` | TEXT |
| `expires_at` | TEXT |
| `scopes` | TEXT |
| `metadata` | TEXT NOT NULL DEFAULT '{}' |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')) |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_pinterest_accounts_status` on (status)

**Triggers:** None

#### `google_business_accounts`

**Purpose:** Google Business Profile OAuth credentials.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `location_id` | TEXT |
| `account_email` | TEXT |
| `access_token` | TEXT |
| `refresh_token` | TEXT |
| `expires_at` | TEXT |
| `scopes` | TEXT |
| `metadata` | TEXT NOT NULL DEFAULT '{}' |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')) |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_google_business_accounts_status` on (status)

**Triggers:** None

#### `youtube_accounts`

**Purpose:** YouTube OAuth credentials.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `channel_id` | TEXT |
| `channel_title` | TEXT |
| `access_token` | TEXT |
| `refresh_token` | TEXT |
| `expires_at` | TEXT |
| `scopes` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')) |
| `profile_url` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_youtube_accounts_status` on (status)
- `idx_youtube_accounts_channel_id` on (channel_id)

**Triggers:** None

#### `threads_accounts`

**Purpose:** Threads OAuth credentials.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `username` | TEXT |
| `threads_id` | TEXT |
| `access_token` | TEXT |
| `refresh_token` | TEXT |
| `expires_at` | TEXT |
| `scopes` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')) |
| `profile_url` | TEXT |
| `metadata` | TEXT NOT NULL DEFAULT '{}' |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_threads_accounts_status` on (status)

**Triggers:** None

#### `whatsapp_accounts`

**Purpose:** WhatsApp Business API credentials.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `phone_number_id` | TEXT NOT NULL |
| `business_account_id` | TEXT |
| `access_token` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')) |
| `profile_url` | TEXT |
| `metadata` | TEXT NOT NULL DEFAULT '{}' |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_whatsapp_accounts_status` on (status)

**Triggers:** None

#### `mastodon_accounts`

**Purpose:** Mastodon per-instance OAuth credentials.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `username` | TEXT |
| `instance_url` | TEXT NOT NULL |
| `access_token` | TEXT |
| `client_id` | TEXT |
| `client_secret` | TEXT |
| `scopes` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')) |
| `profile_url` | TEXT |
| `metadata` | TEXT NOT NULL DEFAULT '{}' |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_mastodon_accounts_status` on (status)
- `idx_mastodon_accounts_instance` on (instance_url)

**Triggers:** None

#### `account_health_logs`

**Purpose:** Periodic health/scope checks for connected social accounts.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `channel` | TEXT NOT NULL |
| `account_id` | INTEGER NOT NULL |
| `status` | TEXT NOT NULL |
| `scopes_json` | TEXT |
| `expires_at` | TEXT |
| `error_message` | TEXT |

**Foreign keys:** None

**Indexes:**
- `idx_account_health_logs_channel` on (channel)
- `idx_account_health_logs_account` on (account_id, channel)
- `idx_account_health_logs_checked` on (checked_at DESC)

**Triggers:** None

### Social Inbox and Reviews

#### `social_inbox_items`

**Purpose:** Unified inbox items from all networks (comments, mentions, DMs, reviews).

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `channel` | TEXT NOT NULL |
| `account_id` | INTEGER NOT NULL |
| `external_item_id` | TEXT NOT NULL |
| `item_type` | TEXT NOT NULL CHECK(item_type IN ('comment','mention','dm','review')) |
| `author_name` | TEXT |
| `author_handle` | TEXT |
| `content` | TEXT |
| `url` | TEXT |
| `status` | TEXT DEFAULT 'unread' CHECK(status IN ('unread','read','replied','archived','pending_approval','pending','auto')) |
| `replied_with_publication_id` | INTEGER REFERENCES publications(id) |
| `raw_json` | TEXT |
| `sentiment` | TEXT |
| `sentiment_score` | REAL |
| `priority` | TEXT |
| `suggested_reply` | TEXT |
| `fetched_at` | TEXT DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `replied_with_publication_id` → `publications(id)`

**Indexes:**
- `idx_social_inbox_items_channel` on (channel)
- `idx_social_inbox_items_status` on (status)
- `idx_social_inbox_items_fetched` on (fetched_at DESC)
- `idx_social_inbox_items_unique` UNIQUE on (channel, account_id, external_item_id)

**Triggers:** None

#### `social_inbox_replies`

**Purpose:** Outbound replies queued or sent from the unified inbox.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `inbox_item_id` | INTEGER NOT NULL REFERENCES social_inbox_items(id) ON DELETE CASCADE |
| `content` | TEXT NOT NULL |
| `sent_by` | INTEGER REFERENCES users(id) ON DELETE SET NULL |
| `sent_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `status` | TEXT NOT NULL DEFAULT 'sending' CHECK(status IN ('sending','sent','pending_manual','failed','auto_queued')) |
| `external_id` | TEXT |
| `error_message` | TEXT |
| `source` | TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('manual','sgchat','system')) |

**Foreign keys:**
- `inbox_item_id` → `social_inbox_items(id)`
- `sent_by` → `users(id)`

**Indexes:**
- `idx_social_inbox_replies_item` on (inbox_item_id)
- `idx_social_inbox_replies_status` on (status)
- `idx_social_inbox_replies_sent_at` on (sent_at DESC)

**Triggers:** None

#### `social_replies`

**Purpose:** Legacy reply queue with approval states.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `inbox_item_id` | INTEGER NOT NULL REFERENCES social_inbox_items(id) ON DELETE CASCADE |
| `platform` | TEXT NOT NULL |
| `text` | TEXT NOT NULL |
| `status` | TEXT NOT NULL DEFAULT 'pending_approval' CHECK(status IN ('pending_approval','approved','rejected','posted','failed')) |
| `error_message` | TEXT |
| `remote_post_id` | TEXT |
| `created_at` | TEXT DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `inbox_item_id` → `social_inbox_items(id)`

**Indexes:**
- `idx_social_replies_inbox_item` on (inbox_item_id)
- `idx_social_replies_status` on (status)
- `idx_social_replies_created_at` on (created_at DESC)

**Triggers:** None

#### `reviews`

**Purpose:** Unified review table (Google Business and future networks).

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `channel` | TEXT NOT NULL DEFAULT 'google_business' |
| `account_id` | INTEGER NOT NULL |
| `external_review_id` | TEXT NOT NULL |
| `author_name` | TEXT |
| `author_photo_url` | TEXT |
| `rating` | INTEGER |
| `comment` | TEXT |
| `reply_text` | TEXT |
| `replied_at` | TEXT |
| `review_date` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'replied', 'ignored', 'archived')) |
| `raw_json` | TEXT NOT NULL DEFAULT '{}' |
| `fetched_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_reviews_channel` on (channel)
- `idx_reviews_account_id` on (account_id)
- `idx_reviews_status` on (status)
- `idx_reviews_rating` on (rating)
- `idx_reviews_review_date` on (review_date DESC)
- `idx_reviews_fetched_at` on (fetched_at)

**Triggers:** None

#### `google_business_reviews`

**Purpose:** Legacy Google Business reviews table.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `account_id` | INTEGER NOT NULL REFERENCES google_business_accounts(id) ON DELETE CASCADE |
| `external_review_id` | TEXT NOT NULL |
| `author_name` | TEXT |
| `author_photo_url` | TEXT |
| `rating` | INTEGER |
| `comment` | TEXT |
| `reply_text` | TEXT |
| `replied_at` | TEXT |
| `review_date` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'archived')) |
| `raw_json` | TEXT |
| `fetched_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `account_id` → `google_business_accounts(id)`

**Indexes:**
- `idx_google_business_reviews_account` on (account_id)
- `idx_google_business_reviews_external` on (external_review_id)

**Triggers:** None

#### `saved_replies`

**Purpose:** Canned response templates per network.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `network` | TEXT NOT NULL DEFAULT 'all' |
| `content` | TEXT NOT NULL |
| `placeholders` | TEXT NOT NULL DEFAULT '[]' |
| `tags` | TEXT NOT NULL DEFAULT '[]' |
| `usage_count` | INTEGER NOT NULL DEFAULT 0 |
| `created_by` | INTEGER |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_saved_replies_network` on (network)
- `idx_saved_replies_name` on (name)

**Triggers:** None

### Media Generation

#### `image_configs`

**Purpose:** AI image generation provider configurations.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `provider` | TEXT NOT NULL |
| `name` | TEXT NOT NULL |
| `api_key` | TEXT |
| `endpoint` | TEXT |
| `model` | TEXT |
| `size` | TEXT |
| `steps` | INTEGER |
| `sort_order` | INTEGER NOT NULL DEFAULT 0 |
| `is_default` | INTEGER NOT NULL DEFAULT 0 |
| `is_active` | INTEGER NOT NULL DEFAULT 1 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_image_configs_active` on (is_active)
- `idx_image_configs_default` on (is_default)

**Triggers:** None

#### `image_generations`

**Purpose:** Log of generated images including prompt and result path.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `user_id` | INTEGER REFERENCES users(id) ON DELETE SET NULL |
| `prompt` | TEXT |
| `result_path` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('pending', 'completed', 'error')) |
| `error_message` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `user_id` → `users(id)`

**Indexes:**
- `idx_image_generations_user_id` on (user_id)
- `idx_image_generations_created_at` on (created_at DESC)

**Triggers:** None

#### `image_variants`

**Purpose:** Per-network resized/cropped variants of a master image.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `master_path` | TEXT NOT NULL |
| `network` | TEXT NOT NULL |
| `variant_path` | TEXT NOT NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_image_variants_master` on (master_path)
- `idx_image_variants_network` on (network)

**Triggers:** None

#### `image_compositions`

**Purpose:** Layer-based graphic compositions with JSON layers.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `base_image_path` | TEXT NOT NULL |
| `width` | INTEGER NOT NULL |
| `height` | INTEGER NOT NULL |
| `layers` | TEXT NOT NULL DEFAULT '[]' |
| `output_path` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_image_compositions_created_at` on (created_at DESC)

**Triggers:** None

#### `image_prompt_references`

**Purpose:** Uploaded visual reference images used for image prompts.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `prompt_name` | TEXT NOT NULL DEFAULT 'image_master' |
| `filename` | TEXT NOT NULL |
| `original_name` | TEXT |
| `description` | TEXT |
| `sort_order` | INTEGER DEFAULT 0 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_image_prompt_references_prompt` on (prompt_name)

**Triggers:** None

#### `video_configs`

**Purpose:** AI video generation provider configurations.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `provider` | TEXT NOT NULL |
| `name` | TEXT NOT NULL |
| `api_key` | TEXT |
| `endpoint` | TEXT |
| `model` | TEXT |
| `sort_order` | INTEGER NOT NULL DEFAULT 0 |
| `is_default` | INTEGER NOT NULL DEFAULT 0 |
| `is_active` | INTEGER NOT NULL DEFAULT 1 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_video_configs_active` on (is_active)
- `idx_video_configs_default` on (is_default)

**Triggers:** None

#### `video_jobs`

**Purpose:** Background video generation jobs.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `user_id` | INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE |
| `status` | TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'running', 'completed', 'error')) |
| `params` | TEXT NOT NULL DEFAULT '{}' |
| `result_url` | TEXT |
| `error_message` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `duration` | INTEGER |

**Foreign keys:**
- `user_id` → `users(id)`

**Indexes:**
- `idx_video_jobs_user_id` on (user_id)
- `idx_video_jobs_status` on (status)

**Triggers:** None

#### `video_projects`

**Purpose:** Server-side post-production projects tying video_jobs + overlays + audio.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `video_job_id` | INTEGER NOT NULL REFERENCES video_jobs(id) ON DELETE CASCADE |
| `initial_image_path` | TEXT |
| `final_image_path` | TEXT |
| `text_overlays` | TEXT NOT NULL DEFAULT '[]' |
| `audio_job_id` | INTEGER REFERENCES audio_jobs(id) ON DELETE SET NULL |
| `branding_enabled` | INTEGER NOT NULL DEFAULT 0 |
| `output_path` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'rendering', 'completed', 'error')) |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `video_job_id` → `video_jobs(id)`
- `audio_job_id` → `audio_jobs(id)`

**Indexes:**
- `idx_video_projects_video_job_id` on (video_job_id)
- `idx_video_projects_status` on (status)

**Triggers:** None

#### `audio_configs`

**Purpose:** AI audio generation provider configurations.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `provider` | TEXT NOT NULL |
| `name` | TEXT NOT NULL |
| `api_key` | TEXT |
| `endpoint` | TEXT |
| `model` | TEXT |
| `sort_order` | INTEGER NOT NULL DEFAULT 0 |
| `is_default` | INTEGER NOT NULL DEFAULT 0 |
| `is_active` | INTEGER NOT NULL DEFAULT 1 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_audio_configs_active` on (is_active)
- `idx_audio_configs_default` on (is_default)

**Triggers:** None

#### `audio_jobs`

**Purpose:** Background audio generation jobs.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `draft_id` | INTEGER REFERENCES drafts(id) ON DELETE SET NULL |
| `post_id` | INTEGER |
| `config_id` | INTEGER NOT NULL REFERENCES audio_configs(id) ON DELETE SET NULL |
| `provider` | TEXT NOT NULL |
| `status` | TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'processing', 'succeeded', 'failed', 'canceled')) |
| `prompt` | TEXT NOT NULL |
| `audio_url` | TEXT |
| `local_path` | TEXT |
| `duration` | INTEGER |
| `error` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `metadata` | TEXT NOT NULL DEFAULT '{}' |
| `video_project_id` | INTEGER REFERENCES video_projects(id) ON DELETE SET NULL |

**Foreign keys:**
- `draft_id` → `drafts(id)`
- `config_id` → `audio_configs(id)`
- `video_project_id` → `video_projects(id)`

**Indexes:**
- `idx_audio_jobs_draft_id` on (draft_id)
- `idx_audio_jobs_post_id` on (post_id)
- `idx_audio_jobs_config_id` on (config_id)
- `idx_audio_jobs_status` on (status)
- `idx_audio_jobs_video_project_id` on (video_project_id)

**Triggers:** None

#### `asset_relations`

**Purpose:** Provenance links between drafts, posts, images, videos, and audio.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `source_type` | TEXT NOT NULL |
| `source_id` | INTEGER NOT NULL |
| `target_type` | TEXT NOT NULL |
| `target_id` | INTEGER NOT NULL |
| `relation_type` | TEXT NOT NULL DEFAULT 'generated_from' |
| `created_at` | TEXT DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_asset_relations_source` on (source_type, source_id)
- `idx_asset_relations_target` on (target_type, target_id)

**Triggers:** None

### Advertising

#### `ad_accounts`

**Purpose:** Connected paid-ad accounts per network.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `channel` | TEXT NOT NULL |
| `network_account_id` | TEXT |
| `ad_account_id` | TEXT NOT NULL |
| `access_token` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'error')) |
| `metadata` | TEXT NOT NULL DEFAULT '{}' |
| `last_error` | TEXT |
| `created_by` | INTEGER REFERENCES users(id) ON DELETE SET NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `created_by` → `users(id)`

**Indexes:**
- `idx_ad_accounts_channel` on (channel)
- `idx_ad_accounts_status` on (status)
- `idx_ad_accounts_ad_account_id` on (ad_account_id)

**Triggers:** None

#### `ad_campaigns`

**Purpose:** Paid ad campaigns under an ad account.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `ad_account_id` | INTEGER NOT NULL REFERENCES ad_accounts(id) ON DELETE CASCADE |
| `external_campaign_id` | TEXT |
| `name` | TEXT NOT NULL |
| `objective` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('active', 'paused', 'archived', 'draft')) |
| `budget_amount` | REAL |
| `budget_type` | TEXT CHECK(budget_type IN ('daily', 'lifetime')) |
| `start_date` | TEXT |
| `end_date` | TEXT |
| `bid_strategy` | TEXT |
| `network` | TEXT |
| `metadata` | TEXT NOT NULL DEFAULT '{}' |
| `sync_error` | TEXT |
| `created_by` | INTEGER REFERENCES users(id) ON DELETE SET NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `ad_account_id` → `ad_accounts(id)`
- `created_by` → `users(id)`

**Indexes:**
- `idx_ad_campaigns_ad_account_id` on (ad_account_id)
- `idx_ad_campaigns_status` on (status)
- `idx_ad_campaigns_external_campaign_id` on (external_campaign_id)
- `idx_ad_campaigns_network` on (network)

**Triggers:** None

#### `ad_sets`

**Purpose:** Ad sets / ad groups under a campaign.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `campaign_id` | INTEGER NOT NULL REFERENCES ad_campaigns(id) ON DELETE CASCADE |
| `external_adset_id` | TEXT |
| `name` | TEXT NOT NULL |
| `status` | TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('active', 'paused', 'archived', 'draft')) |
| `targeting_json` | TEXT NOT NULL DEFAULT '{}' |
| `audience_id` | INTEGER REFERENCES audience_segments(id) ON DELETE SET NULL |
| `budget_amount` | REAL |
| `bid_amount` | REAL |
| `optimization_goal` | TEXT |
| `placement_json` | TEXT NOT NULL DEFAULT '{}' |
| `sync_error` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `campaign_id` → `ad_campaigns(id)`
- `audience_id` → `audience_segments(id)`

**Indexes:**
- `idx_ad_sets_campaign_id` on (campaign_id)
- `idx_ad_sets_status` on (status)
- `idx_ad_sets_external_adset_id` on (external_adset_id)
- `idx_ad_sets_audience_id` on (audience_id)

**Triggers:** None

#### `ad_creatives`

**Purpose:** Creatives (image, video, carousel, text) under an ad account.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `ad_account_id` | INTEGER NOT NULL REFERENCES ad_accounts(id) ON DELETE CASCADE |
| `name` | TEXT NOT NULL |
| `network` | TEXT |
| `creative_type` | TEXT CHECK(creative_type IN ('image', 'video', 'carousel', 'text')) |
| `asset_ids_json` | TEXT NOT NULL DEFAULT '[]' |
| `title` | TEXT |
| `body` | TEXT |
| `call_to_action` | TEXT |
| `url` | TEXT |
| `metadata` | TEXT NOT NULL DEFAULT '{}' |
| `external_creative_id` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive')) |
| `created_by` | INTEGER REFERENCES users(id) ON DELETE SET NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `ad_account_id` → `ad_accounts(id)`
- `created_by` → `users(id)`

**Indexes:**
- `idx_ad_creatives_ad_account_id` on (ad_account_id)
- `idx_ad_creatives_creative_type` on (creative_type)
- `idx_ad_creatives_external_creative_id` on (external_creative_id)

**Triggers:** None

#### `ads`

**Purpose:** Individual ads under an ad set referencing a creative.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `ad_set_id` | INTEGER NOT NULL REFERENCES ad_sets(id) ON DELETE CASCADE |
| `creative_id` | INTEGER REFERENCES ad_creatives(id) ON DELETE SET NULL |
| `external_ad_id` | TEXT |
| `name` | TEXT NOT NULL |
| `status` | TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('active', 'paused', 'archived', 'draft')) |
| `tracking_url` | TEXT |
| `metadata` | TEXT NOT NULL DEFAULT '{}' |
| `created_by` | INTEGER REFERENCES users(id) ON DELETE SET NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `ab_test_id` | TEXT |
| `ab_variant` | INTEGER DEFAULT 1 |

**Foreign keys:**
- `ad_set_id` → `ad_sets(id)`
- `creative_id` → `ad_creatives(id)`
- `created_by` → `users(id)`

**Indexes:**
- `idx_ads_ad_set_id` on (ad_set_id)
- `idx_ads_creative_id` on (creative_id)
- `idx_ads_status` on (status)
- `idx_ads_external_ad_id` on (external_ad_id)
- `idx_ads_ab_test_id` on (ab_test_id)

**Triggers:** None

#### `ad_metrics`

**Purpose:** Daily normalized metrics per ad/campaign/adset/network.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `ad_id` | INTEGER NOT NULL REFERENCES ads(id) ON DELETE CASCADE |
| `campaign_id` | INTEGER NOT NULL REFERENCES ad_campaigns(id) ON DELETE CASCADE |
| `adset_id` | INTEGER NOT NULL REFERENCES ad_sets(id) ON DELETE CASCADE |
| `metric_date` | TEXT NOT NULL |
| `network` | TEXT |
| `impressions` | INTEGER NOT NULL DEFAULT 0 |
| `clicks` | INTEGER NOT NULL DEFAULT 0 |
| `spend` | REAL NOT NULL DEFAULT 0 |
| `conversions` | INTEGER NOT NULL DEFAULT 0 |
| `ctr` | REAL |
| `cpc` | REAL |
| `cpm` | REAL |
| `reach` | INTEGER |
| `frequency` | REAL |
| `video_views` | INTEGER |
| `engagement` | INTEGER |
| `raw_json` | TEXT NOT NULL DEFAULT '{}' |
| `fetched_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `ad_id` → `ads(id)`
- `campaign_id` → `ad_campaigns(id)`
- `adset_id` → `ad_sets(id)`

**Indexes:**
- `idx_ad_metrics_ad_id` on (ad_id)
- `idx_ad_metrics_campaign_id` on (campaign_id)
- `idx_ad_metrics_adset_id` on (adset_id)
- `idx_ad_metrics_metric_date` on (metric_date)
- `idx_ad_metrics_network` on (network)

**Triggers:** None

#### `audience_segments`

**Purpose:** Custom, lookalike, saved, and retargeting audiences.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `ad_account_id` | INTEGER NOT NULL REFERENCES ad_accounts(id) ON DELETE CASCADE |
| `name` | TEXT NOT NULL |
| `network` | TEXT |
| `audience_type` | TEXT CHECK(audience_type IN ('custom', 'lookalike', 'saved', 'retargeting')) |
| `source_json` | TEXT NOT NULL DEFAULT '{}' |
| `external_audience_id` | TEXT |
| `size_estimate` | INTEGER |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive')) |
| `created_by` | INTEGER REFERENCES users(id) ON DELETE SET NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `ad_account_id` → `ad_accounts(id)`
- `created_by` → `users(id)`

**Indexes:**
- `idx_audience_segments_ad_account_id` on (ad_account_id)
- `idx_audience_segments_status` on (status)
- `idx_audience_segments_external_audience_id` on (external_audience_id)

**Triggers:** None

#### `ad_comments`

**Purpose:** Comments received on paid ads.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `ad_account_id` | INTEGER NOT NULL REFERENCES ad_accounts(id) ON DELETE CASCADE |
| `external_comment_id` | TEXT NOT NULL |
| `ad_id` | TEXT |
| `post_id` | TEXT |
| `author_name` | TEXT |
| `author_id` | TEXT |
| `message` | TEXT |
| `parent_id` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'replied', 'hidden', 'archived')) |
| `replied_text` | TEXT |
| `replied_at` | TEXT |
| `raw_json` | TEXT NOT NULL DEFAULT '{}' |
| `fetched_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `ad_account_id` → `ad_accounts(id)`

**Indexes:**
- `idx_ad_comments_ad_account_id` on (ad_account_id)
- `idx_ad_comments_status` on (status)
- `idx_ad_comments_external_comment_id` on (external_comment_id)
- `idx_ad_comments_fetched_at` on (fetched_at DESC)

**Triggers:** None

#### `ad_rate_limit_state`

**Purpose:** Persisted rate-limit bucket state per ad platform.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `platform` | TEXT NOT NULL |
| `bucket` | TEXT NOT NULL |
| `remaining` | INTEGER NOT NULL DEFAULT 0 |
| `reset_at` | TEXT |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_ad_rate_limit_state_reset` on (reset_at)
- `idx_ad_rate_limit_state_updated` on (updated_at)

**Triggers:** None

#### `ads_jobs`

**Purpose:** SQLite-backed async queue for ad operations.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `type` | TEXT NOT NULL |
| `platform` | TEXT |
| `payload_json` | TEXT NOT NULL DEFAULT '{}' |
| `status` | TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'running', 'done', 'failed')) |
| `retries` | INTEGER NOT NULL DEFAULT 0 |
| `error` | TEXT |
| `run_after` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_ads_jobs_status` on (status)
- `idx_ads_jobs_type` on (type)
- `idx_ads_jobs_platform` on (platform)
- `idx_ads_jobs_run_after` on (run_after)
- `idx_ads_jobs_created_at` on (created_at)

**Triggers:** None

#### `ab_tests`

**Purpose:** A/B tests over drafts or ads with automatic winner selection.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | TEXT PRIMARY KEY |
| `name` | TEXT NOT NULL |
| `hypothesis` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'active', 'paused', 'completed', 'canceled')) |
| `metric` | TEXT NOT NULL DEFAULT 'engagement' CHECK(metric IN ('clicks', 'engagement', 'reach', 'conversions')) |
| `winner_draft_id` | INTEGER REFERENCES drafts(id) ON DELETE SET NULL |
| `started_at` | TEXT |
| `ended_at` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `subject_type` | TEXT NOT NULL DEFAULT 'draft' CHECK(subject_type IN ('draft', 'ad')) |
| `subject_id` | INTEGER |
| `winner_ad_id` | INTEGER REFERENCES ads(id) ON DELETE SET NULL |

**Foreign keys:**
- `winner_draft_id` → `drafts(id)`
- `winner_ad_id` → `ads(id)`

**Indexes:**
- `idx_ab_tests_status` on (status)
- `idx_ab_tests_created_at` on (created_at DESC)
- `idx_ab_tests_subject_type` on (subject_type)

**Triggers:** None

### Analytics and Reports

#### `social_metrics`

**Purpose:** Normalized cross-network metric snapshots.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `publication_id` | INTEGER REFERENCES publications(id) ON DELETE CASCADE |
| `channel` | TEXT NOT NULL |
| `metric_date` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `impressions` | INTEGER |
| `reach` | INTEGER |
| `reactions` | INTEGER |
| `comments` | INTEGER |
| `shares` | INTEGER |
| `clicks` | INTEGER |
| `saves` | INTEGER |
| `followers` | INTEGER |
| `raw_json` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `publication_id` → `publications(id)`

**Indexes:**
- `idx_social_metrics_pub_id` on (publication_id)
- `idx_social_metrics_channel_date` on (channel, metric_date)

**Triggers:** None

#### `linkedin_analytics`

**Purpose:** Legacy LinkedIn-specific metrics per publication.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `publication_id` | INTEGER NOT NULL REFERENCES publications(id) ON DELETE CASCADE |
| `likes` | INTEGER NOT NULL DEFAULT 0 |
| `comments` | INTEGER NOT NULL DEFAULT 0 |
| `shares` | INTEGER NOT NULL DEFAULT 0 |
| `impressions` | INTEGER |
| `clicks` | INTEGER |
| `raw_json` | TEXT |
| `fetched_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `publication_id` → `publications(id)`

**Indexes:**
- `idx_linkedin_analytics_publication_id` on (publication_id)

**Triggers:** None

#### `social_content_scores`

**Purpose:** AI-generated quality scores per publication/channel.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `publication_id` | INTEGER REFERENCES publications(id) ON DELETE CASCADE |
| `channel` | TEXT NOT NULL |
| `score` | REAL NOT NULL |
| `factors_json` | TEXT |
| `created_at` | TEXT DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `publication_id` → `publications(id)`

**Indexes:**
- `idx_social_content_scores_pub` on (publication_id)
- `idx_social_content_scores_channel` on (channel)

**Triggers:** None

#### `social_insights`

**Purpose:** Trend/recommendation/prediction/weekly-summary insights.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `insight_type` | TEXT NOT NULL CHECK(insight_type IN ('trend','recommendation','prediction','creative_rank','weekly_summary')) |
| `channel` | TEXT |
| `title` | TEXT NOT NULL |
| `description` | TEXT NOT NULL |
| `data_json` | TEXT |
| `generated_by` | TEXT NOT NULL DEFAULT 'ai' |
| `dismissed` | INTEGER DEFAULT 0 |
| `created_at` | TEXT DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_social_insights_type` on (insight_type)
- `idx_social_insights_channel` on (channel)
- `idx_social_insights_created` on (created_at DESC)

**Triggers:** None

#### `kpi_goals`

**Purpose:** KPI target values and goal types.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `kpi_key` | TEXT UNIQUE NOT NULL |
| `goal_value` | REAL |
| `goal_type` | TEXT NOT NULL DEFAULT 'fixed' |
| `enabled` | INTEGER NOT NULL DEFAULT 1 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:** None (PRIMARY KEY is implicit)

**Triggers:** None

#### `analytics_alerts`

**Purpose:** Threshold-based alert rules for KPIs.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `kpi_key` | TEXT NOT NULL |
| `condition` | TEXT NOT NULL CHECK(condition IN ('below', 'above', 'drop', 'spike')) |
| `threshold` | REAL NOT NULL |
| `enabled` | INTEGER NOT NULL DEFAULT 1 |
| `last_triggered_at` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `is_read` | INTEGER NOT NULL DEFAULT 0 |

**Foreign keys:** None

**Indexes:** None (PRIMARY KEY is implicit)

**Triggers:** None

#### `blog_views`

**Purpose:** Page-view tracking for Astro blog articles.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `article_slug` | TEXT NOT NULL |
| `view_date` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `referrer` | TEXT |
| `ip_hash` | TEXT NOT NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_blog_views_slug_date` on (article_slug, view_date)
- `idx_blog_views_ip_hash` on (ip_hash)

**Triggers:** None

#### `narrative_reports`

**Purpose:** Generated narrative analytics reports.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `period` | TEXT NOT NULL |
| `title` | TEXT NOT NULL |
| `summary` | TEXT |
| `content` | TEXT NOT NULL |
| `metrics_json` | TEXT |
| `sent_at` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_narrative_reports_period` on (period)
- `idx_narrative_reports_created_at` on (created_at DESC)

**Triggers:** None

#### `scheduled_reports`

**Purpose:** Recurring report delivery configuration.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `report_type` | TEXT NOT NULL CHECK(report_type IN ('daily', 'weekly', 'narrative')) |
| `enabled` | INTEGER NOT NULL DEFAULT 1 |
| `hour` | INTEGER NOT NULL DEFAULT 9 |
| `day_of_week` | INTEGER |
| `subject` | TEXT NOT NULL |
| `last_sent_at` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_scheduled_reports_type` on (report_type)

**Triggers:** None

#### `seo_analyses`

**Purpose:** SEO assistant analyses per draft.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `draft_id` | INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE |
| `keyword` | TEXT |
| `score` | INTEGER NOT NULL |
| `readability_score` | INTEGER |
| `recommendations_json` | TEXT |
| `gsc_data_json` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `draft_id` → `drafts(id)`

**Indexes:**
- `idx_seo_analyses_draft` on (draft_id)
- `idx_seo_analyses_created` on (created_at DESC)

**Triggers:** None

#### `plagiarism_checks`

**Purpose:** Plagiarism scan results per draft.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `draft_id` | INTEGER REFERENCES drafts(id) ON DELETE CASCADE |
| `score` | INTEGER NOT NULL DEFAULT 0 CHECK(score BETWEEN 0 AND 100) |
| `matches` | TEXT NOT NULL DEFAULT '[]' |
| `sources` | TEXT NOT NULL DEFAULT '[]' |
| `provider` | TEXT NOT NULL DEFAULT 'local' |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `draft_id` → `drafts(id)`

**Indexes:**
- `idx_plagiarism_checks_draft_id` on (draft_id)
- `idx_plagiarism_checks_created_at` on (created_at DESC)

**Triggers:** None

#### `research_queries`

**Purpose:** Research/citation queries per draft.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `draft_id` | INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE |
| `query` | TEXT NOT NULL |
| `provider` | TEXT NOT NULL |
| `results` | TEXT NOT NULL DEFAULT '[]' |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `draft_id` → `drafts(id)`

**Indexes:**
- `idx_research_queries_draft_id` on (draft_id)
- `idx_research_queries_created_at` on (created_at DESC)

**Triggers:** None

#### `citations`

**Purpose:** Stored citations per draft.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `draft_id` | INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE |
| `source_url` | TEXT NOT NULL |
| `title` | TEXT NOT NULL |
| `snippet` | TEXT NOT NULL DEFAULT '' |
| `format` | TEXT NOT NULL DEFAULT 'APA' CHECK(format IN ('APA', 'MLA')) |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `draft_id` → `drafts(id)`

**Indexes:**
- `idx_citations_draft_id` on (draft_id)
- `idx_citations_created_at` on (created_at DESC)

**Triggers:** None

#### `grammar_checks`

**Purpose:** Grammar/style check results per draft.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `draft_id` | INTEGER REFERENCES drafts(id) ON DELETE SET NULL |
| `issues_json` | TEXT NOT NULL DEFAULT '[]' |
| `provider` | TEXT NOT NULL DEFAULT 'none' |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `draft_id` → `drafts(id)`

**Indexes:**
- `idx_grammar_checks_draft_id` on (draft_id)
- `idx_grammar_checks_created_at` on (created_at DESC)

**Triggers:** None

#### `predictor_models`

**Purpose:** Social engagement predictor weights.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `weights_json` | TEXT NOT NULL DEFAULT '{}' |
| `is_active` | INTEGER NOT NULL DEFAULT 0 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_predictor_models_active` on (is_active)

**Triggers:** None

#### `competitor_profiles_legacy`

**Purpose:** Legacy competitor profiles (kept for migration).

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `channel` | TEXT NOT NULL |
| `handle` | TEXT |
| `profile_url` | TEXT |
| `rss_url` | TEXT |
| `notes` | TEXT |
| `is_active` | INTEGER NOT NULL DEFAULT 1 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_competitor_profiles_channel` on (channel)
- `idx_competitor_profiles_active` on (is_active)

**Triggers:** None

#### `competitor_posts_legacy`

**Purpose:** Legacy competitor posts (kept for migration).

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `competitor_id` | INTEGER NOT NULL REFERENCES "competitor_profiles_legacy"(id) ON DELETE CASCADE |
| `external_id` | TEXT |
| `content` | TEXT |
| `engagement_score` | REAL |
| `posted_at` | TEXT |
| `url` | TEXT |
| `raw_json` | TEXT |
| `fetched_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `competitor_id` → `competitor_profiles_legacy(id)`

**Indexes:**
- `idx_competitor_posts_competitor_id` on (competitor_id)
- `idx_competitor_posts_posted_at` on (posted_at DESC)

**Triggers:** None

#### `competitors`

**Purpose:** Competitor benchmark profiles.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `website` | TEXT |
| `rss_url` | TEXT |
| `social_handles` | TEXT NOT NULL DEFAULT '{}' |
| `keywords` | TEXT NOT NULL DEFAULT '' |
| `is_active` | INTEGER NOT NULL DEFAULT 1 |
| `notes` | TEXT |
| `created_by` | INTEGER REFERENCES users(id) ON DELETE SET NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `created_by` → `users(id)`

**Indexes:**
- `idx_competitors_active` on (is_active)
- `idx_competitors_name` on (name)

**Triggers:** None

#### `competitor_posts`

**Purpose:** Fetched competitor posts.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `competitor_id` | INTEGER NOT NULL REFERENCES competitors(id) ON DELETE CASCADE |
| `external_url` | TEXT |
| `title` | TEXT |
| `content` | TEXT |
| `published_at` | TEXT |
| `network` | TEXT |
| `engagement_estimate` | REAL |
| `hashtags` | TEXT NOT NULL DEFAULT '[]' |
| `raw_json` | TEXT |
| `fetched_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `competitor_id` → `competitors(id)`

**Indexes:**
- `idx_competitor_posts_published_at` on (published_at DESC)
- `idx_competitor_posts_network` on (network)

**Triggers:** None

#### `hashtag_bank`

**Purpose:** Curated hashtag inventory with category and score.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `tag` | TEXT NOT NULL |
| `category` | TEXT NOT NULL CHECK(category IN ('branded', 'niche', 'trending', 'location', 'community')) |
| `network` | TEXT NOT NULL DEFAULT 'all' |
| `country` | TEXT NOT NULL DEFAULT 'both' |
| `usage_count` | INTEGER NOT NULL DEFAULT 0 |
| `score` | REAL NOT NULL DEFAULT 0 |
| `is_active` | INTEGER NOT NULL DEFAULT 1 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_hashtag_bank_category` on (category)
- `idx_hashtag_bank_network` on (network)
- `idx_hashtag_bank_country` on (country)
- `idx_hashtag_bank_active` on (is_active)
- `idx_hashtag_bank_score` on (score DESC)

**Triggers:** None

#### `listening_queries`

**Purpose:** Social listening search queries.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `query` | TEXT NOT NULL |
| `networks` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'paused' CHECK(status IN ('active','paused')) |
| `created_by` | INTEGER |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_listening_queries_status` on (status)

**Triggers:** None

#### `listening_mentions`

**Purpose:** Mentions collected by listening queries.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `query_id` | INTEGER NOT NULL REFERENCES listening_queries(id) ON DELETE CASCADE |
| `network` | TEXT NOT NULL |
| `external_item_id` | TEXT NOT NULL |
| `author_name` | TEXT |
| `author_handle` | TEXT |
| `content` | TEXT |
| `url` | TEXT |
| `published_at` | TEXT |
| `sentiment` | TEXT |
| `sentiment_score` | REAL |
| `raw_json` | TEXT |
| `fetched_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `query_id` → `listening_queries(id)`

**Indexes:**
- `idx_listening_mentions_query_id` on (query_id)
- `idx_listening_mentions_network` on (network)
- `idx_listening_mentions_published_at` on (published_at DESC)
- `idx_listening_mentions_sentiment` on (sentiment)

**Triggers:** None

### Communication

#### `email_settings`

**Purpose:** Legacy SMTP settings.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `smtp_host` | TEXT NOT NULL |
| `smtp_port` | INTEGER NOT NULL DEFAULT 587 |
| `smtp_user` | TEXT NOT NULL |
| `smtp_pass` | TEXT NOT NULL |
| `smtp_secure` | INTEGER NOT NULL DEFAULT 0 |
| `from_address` | TEXT NOT NULL DEFAULT 'panel@comway.com.ar' |
| `from_name` | TEXT NOT NULL DEFAULT 'Comway Panel' |
| `enabled` | INTEGER NOT NULL DEFAULT 1 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:** None (PRIMARY KEY is implicit)

**Triggers:** None

#### `email_subscriptions`

**Purpose:** Email subscribers and subscribed events.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `email` | TEXT NOT NULL |
| `name` | TEXT |
| `events` | TEXT NOT NULL DEFAULT '[]' |
| `enabled` | INTEGER NOT NULL DEFAULT 1 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_email_subscriptions_email` on (email)

**Triggers:** None

#### `email_configs`

**Purpose:** Modern multi-provider email sender configs (Brevo, Resend, Mailchimp, SMTP).

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `provider` | TEXT NOT NULL CHECK(provider IN ('brevo', 'resend', 'mailchimp', 'smtp')) |
| `api_key_encrypted` | TEXT NOT NULL |
| `endpoint` | TEXT |
| `from_name` | TEXT NOT NULL DEFAULT 'Reteia' |
| `from_email` | TEXT NOT NULL DEFAULT 'noreply@example.com' |
| `is_default` | INTEGER NOT NULL DEFAULT 0 |
| `enabled` | INTEGER NOT NULL DEFAULT 1 |
| `test_sent_at` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_email_configs_enabled` on (enabled)
- `idx_email_configs_default` on (is_default)

**Triggers:** None

#### `email_campaigns`

**Purpose:** Email campaigns tied to a draft.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `draft_id` | INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE |
| `subject` | TEXT NOT NULL |
| `subject_variants` | TEXT NOT NULL DEFAULT '[]' |
| `audience_json` | TEXT NOT NULL DEFAULT '[]' |
| `provider_id` | INTEGER NOT NULL REFERENCES email_configs(id) ON DELETE CASCADE |
| `status` | TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'scheduled', 'sending', 'sent', 'error')) |
| `scheduled_at` | TEXT |
| `sent_at` | TEXT |
| `metrics` | TEXT NOT NULL DEFAULT '{}' |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `draft_id` → `drafts(id)`
- `provider_id` → `email_configs(id)`

**Indexes:**
- `idx_email_campaigns_draft_id` on (draft_id)
- `idx_email_campaigns_status` on (status)
- `idx_email_campaigns_scheduled_at` on (scheduled_at)

**Triggers:** None

#### `wordpress_sites`

**Purpose:** Connected WordPress sites for publishing.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `url` | TEXT NOT NULL |
| `username` | TEXT NOT NULL |
| `app_password_encrypted` | TEXT NOT NULL |
| `default_category` | INTEGER |
| `default_tags` | TEXT NOT NULL DEFAULT '[]' |
| `enabled` | INTEGER NOT NULL DEFAULT 1 |
| `last_tested_at` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_wordpress_sites_enabled` on (enabled)

**Triggers:** None

#### `webhooks`

**Purpose:** Outbound webhook endpoints and event subscriptions.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `url` | TEXT NOT NULL |
| `events` | TEXT NOT NULL DEFAULT '[]' |
| `secret` | TEXT |
| `is_active` | INTEGER NOT NULL DEFAULT 1 |
| `last_triggered_at` | TEXT |
| `last_error` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_webhooks_active` on (is_active)

**Triggers:** None

#### `notifications`

**Purpose:** In-panel notification inbox.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `type` | TEXT NOT NULL DEFAULT 'info' CHECK(type IN ('info', 'warning', 'error', 'success')) |
| `title` | TEXT NOT NULL |
| `message` | TEXT NOT NULL |
| `link` | TEXT |
| `is_read` | INTEGER NOT NULL DEFAULT 0 |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_notifications_read` on (is_read)

**Triggers:** None

### Automation and Tools

#### `rss_feeds`

**Purpose:** Auto-curation RSS feeds.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `url` | TEXT NOT NULL |
| `category` | TEXT NOT NULL DEFAULT 'general' |
| `keywords_filter` | TEXT NOT NULL DEFAULT '' |
| `is_active` | INTEGER NOT NULL DEFAULT 1 |
| `last_checked_at` | TEXT |
| `default_channel` | TEXT NOT NULL DEFAULT 'blog' |
| `default_tone` | TEXT NOT NULL DEFAULT 'professional' |
| `created_by` | INTEGER REFERENCES users(id) ON DELETE SET NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `created_by` → `users(id)`

**Indexes:**
- `idx_rss_feeds_active` on (is_active)
- `idx_rss_feeds_last_checked` on (last_checked_at)
- `idx_rss_feeds_created_by` on (created_by)

**Triggers:** None

#### `rss_items`

**Purpose:** Articles detected in RSS feeds.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `feed_id` | INTEGER NOT NULL REFERENCES rss_feeds(id) ON DELETE CASCADE |
| `guid` | TEXT NOT NULL |
| `title` | TEXT NOT NULL |
| `link` | TEXT NOT NULL |
| `description` | TEXT |
| `published_at` | TEXT |
| `processed_at` | TEXT |
| `draft_id` | INTEGER REFERENCES drafts(id) ON DELETE SET NULL |
| `status` | TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'processed', 'ignored', 'error')) |
| `raw_json` | TEXT NOT NULL DEFAULT '{}' |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `feed_id` → `rss_feeds(id)`
- `draft_id` → `drafts(id)`

**Indexes:**
- `idx_rss_items_feed_id` on (feed_id)
- `idx_rss_items_status` on (status)
- `idx_rss_items_guid` on (guid)

**Triggers:** None

#### `recycling_queue`

**Purpose:** Evergreen content recycling schedule.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `draft_id` | INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE |
| `original_publication_id` | INTEGER REFERENCES publications(id) ON DELETE SET NULL |
| `channel` | TEXT NOT NULL |
| `account_id` | INTEGER |
| `status` | TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'scheduled', 'published', 'paused')) |
| `interval_days` | INTEGER NOT NULL DEFAULT 30 |
| `next_run_at` | TEXT |
| `variation_prompt` | TEXT |
| `max_repeats` | INTEGER NOT NULL DEFAULT 5 |
| `repeat_count` | INTEGER NOT NULL DEFAULT 0 |
| `created_by` | INTEGER REFERENCES users(id) ON DELETE SET NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `draft_id` → `drafts(id)`
- `original_publication_id` → `publications(id)`
- `created_by` → `users(id)`

**Indexes:**
- `idx_recycling_queue_status` on (status)
- `idx_recycling_queue_next_run_at` on (next_run_at)
- `idx_recycling_queue_draft_id` on (draft_id)
- `idx_recycling_queue_created_by` on (created_by)

**Triggers:** None

#### `bulk_upload_jobs`

**Purpose:** CSV bulk upload status.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `filename` | TEXT NOT NULL |
| `total_rows` | INTEGER NOT NULL DEFAULT 0 |
| `success_rows` | INTEGER NOT NULL DEFAULT 0 |
| `error_rows` | INTEGER NOT NULL DEFAULT 0 |
| `errors_json` | TEXT NOT NULL DEFAULT '[]' |
| `status` | TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'processing', 'completed', 'error')) |
| `created_by` | INTEGER REFERENCES users(id) ON DELETE SET NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `created_by` → `users(id)`

**Indexes:**
- `idx_bulk_upload_jobs_status` on (status)
- `idx_bulk_upload_jobs_created_at` on (created_at DESC)

**Triggers:** None

#### `linkinbio_pages`

**Purpose:** Link-in-bio microsite pages.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `slug` | TEXT UNIQUE NOT NULL |
| `title` | TEXT NOT NULL |
| `subtitle` | TEXT |
| `avatar_url` | TEXT |
| `is_active` | INTEGER NOT NULL DEFAULT 1 |
| `theme` | TEXT NOT NULL DEFAULT '{}' |
| `links` | TEXT NOT NULL DEFAULT '[]' |
| `social_links` | TEXT NOT NULL DEFAULT '[]' |
| `show_social_icons` | INTEGER NOT NULL DEFAULT 1 |
| `show_recent_posts` | INTEGER NOT NULL DEFAULT 0 |
| `created_by` | INTEGER REFERENCES users(id) ON DELETE SET NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `created_by` → `users(id)`

**Indexes:**
- `idx_linkinbio_pages_slug` on (slug)
- `idx_linkinbio_pages_active` on (is_active)

**Triggers:** None

#### `utm_links`

**Purpose:** UTM-tagged links.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `base_url` | TEXT NOT NULL |
| `utm_source` | TEXT NOT NULL |
| `utm_medium` | TEXT NOT NULL |
| `utm_campaign` | TEXT NOT NULL |
| `utm_term` | TEXT |
| `utm_content` | TEXT |
| `full_url` | TEXT NOT NULL |
| `campaign_id` | INTEGER REFERENCES campaigns(id) ON DELETE SET NULL |
| `draft_id` | INTEGER REFERENCES drafts(id) ON DELETE SET NULL |
| `channel` | TEXT |
| `created_by` | INTEGER REFERENCES users(id) ON DELETE SET NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `campaign_id` → `campaigns(id)`
- `draft_id` → `drafts(id)`
- `created_by` → `users(id)`

**Indexes:**
- `idx_utm_links_campaign_id` on (campaign_id)
- `idx_utm_links_draft_id` on (draft_id)
- `idx_utm_links_created_by` on (created_by)

**Triggers:** None

#### `utm_metrics`

**Purpose:** Daily UTM link metrics.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `utm_link_id` | INTEGER NOT NULL REFERENCES utm_links(id) ON DELETE CASCADE |
| `date` | TEXT NOT NULL |
| `clicks` | INTEGER NOT NULL DEFAULT 0 |
| `impressions` | INTEGER NOT NULL DEFAULT 0 |
| `conversions` | INTEGER NOT NULL DEFAULT 0 |
| `cost` | REAL NOT NULL DEFAULT 0 |
| `revenue` | REAL NOT NULL DEFAULT 0 |
| `raw_json` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `utm_link_id` → `utm_links(id)`

**Indexes:**
- `idx_utm_metrics_link_id` on (utm_link_id)
- `idx_utm_metrics_date` on (date)

**Triggers:** None

#### `advocacy_campaigns`

**Purpose:** Employee advocacy campaigns.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `draft_id` | INTEGER REFERENCES drafts(id) ON DELETE SET NULL |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'paused', 'archived')) |
| `instructions` | TEXT |
| `scheduled_window_start` | TEXT |
| `scheduled_window_end` | TEXT |
| `rewards` | TEXT |
| `created_by` | INTEGER REFERENCES users(id) ON DELETE SET NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `draft_id` → `drafts(id)`
- `created_by` → `users(id)`

**Indexes:**
- `idx_advocacy_campaigns_status` on (status)
- `idx_advocacy_campaigns_draft_id` on (draft_id)
- `idx_advocacy_campaigns_created_by` on (created_by)

**Triggers:** None

#### `advocacy_shares`

**Purpose:** Employee share requests/executions.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `campaign_id` | INTEGER NOT NULL REFERENCES advocacy_campaigns(id) ON DELETE CASCADE |
| `user_id` | INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE |
| `account_channel` | TEXT NOT NULL |
| `account_id` | INTEGER NOT NULL |
| `variant_content` | TEXT NOT NULL |
| `status` | TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'shared', 'scheduled', 'error')) |
| `scheduled_at` | TEXT |
| `external_url` | TEXT |
| `engagement_estimate` | INTEGER NOT NULL DEFAULT 0 |
| `publication_id` | INTEGER REFERENCES publications(id) ON DELETE SET NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `campaign_id` → `advocacy_campaigns(id)`
- `user_id` → `users(id)`
- `publication_id` → `publications(id)`

**Indexes:**
- `idx_advocacy_shares_campaign_id` on (campaign_id)
- `idx_advocacy_shares_user_id` on (user_id)
- `idx_advocacy_shares_status` on (status)
- `idx_advocacy_shares_scheduled_at` on (scheduled_at)

**Triggers:** None

#### `influencers`

**Purpose:** Influencer CRM records.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `email` | TEXT |
| `phone` | TEXT |
| `niche` | TEXT |
| `location` | TEXT |
| `followers_estimate` | INTEGER NOT NULL DEFAULT 0 |
| `engagement_estimate` | REAL NOT NULL DEFAULT 0 |
| `notes` | TEXT |
| `tags` | TEXT NOT NULL DEFAULT '[]' |
| `status` | TEXT NOT NULL DEFAULT 'prospect' CHECK(status IN ('prospect', 'contacted', 'negotiating', 'active', 'inactive')) |
| `social_handles` | TEXT NOT NULL DEFAULT '{}' |
| `rate_currency` | TEXT |
| `rate_amount` | REAL |
| `created_by` | INTEGER REFERENCES users(id) ON DELETE SET NULL |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `created_by` → `users(id)`

**Indexes:**
- `idx_influencers_status` on (status)
- `idx_influencers_niche` on (niche)
- `idx_influencers_tags` on (tags)
- `idx_influencers_created_by` on (created_by)

**Triggers:** None

#### `influencer_collaborations`

**Purpose:** Influencer collaboration deals.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `influencer_id` | INTEGER NOT NULL REFERENCES influencers(id) ON DELETE CASCADE |
| `campaign_name` | TEXT |
| `draft_id` | INTEGER REFERENCES drafts(id) ON DELETE SET NULL |
| `status` | TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned', 'in_progress', 'completed', 'cancelled', 'paused')) |
| `deliverables` | TEXT |
| `due_date` | TEXT |
| `cost` | REAL |
| `notes` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `influencer_id` → `influencers(id)`
- `draft_id` → `drafts(id)`

**Indexes:**
- `idx_influencer_collaborations_influencer_id` on (influencer_id)
- `idx_influencer_collaborations_status` on (status)
- `idx_influencer_collaborations_draft_id` on (draft_id)

**Triggers:** None

#### `wizard_progress`

**Purpose:** Per-user step state for configuration wizards.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `user_id` | INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE |
| `wizard_id` | TEXT NOT NULL |
| `step` | INTEGER NOT NULL DEFAULT 0 |
| `data_json` | TEXT NOT NULL DEFAULT '{}' |
| `completed` | INTEGER NOT NULL DEFAULT 0 |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `user_id` → `users(id)`

**Indexes:**
- `idx_wizard_progress_user` on (user_id)
- `idx_wizard_progress_wizard` on (wizard_id)

**Triggers:** None

### Billing and Usage

#### `billing_accounts`

**Purpose:** Customer billing accounts.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `email` | TEXT |
| `plan_name` | TEXT |
| `monthly_amount` | REAL |
| `currency` | TEXT DEFAULT 'USD' |
| `status` | TEXT DEFAULT 'active' CHECK(status IN ('active','suspended','closed')) |
| `next_billing_date` | TEXT |
| `external_billing_id` | TEXT |
| `created_at` | TEXT DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_billing_accounts_status` on (status)

**Triggers:** None

#### `credit_packages`

**Purpose:** Pre-paid credit packages.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `credits` | REAL NOT NULL |
| `price` | REAL NOT NULL |
| `currency` | TEXT DEFAULT 'USD' |
| `is_active` | INTEGER DEFAULT 1 |
| `created_at` | TEXT DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:** None (PRIMARY KEY is implicit)

**Triggers:** None

#### `credit_transactions`

**Purpose:** Credit/debit ledger per billing account.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `billing_account_id` | INTEGER NOT NULL REFERENCES billing_accounts(id) |
| `amount` | REAL NOT NULL |
| `type` | TEXT NOT NULL CHECK(type IN ('credit','debit')) |
| `concept` | TEXT NOT NULL |
| `related_entity_type` | TEXT |
| `related_entity_id` | INTEGER |
| `balance_after` | REAL NOT NULL |
| `created_at` | TEXT DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `billing_account_id` → `billing_accounts(id)`

**Indexes:**
- `idx_credit_transactions_account` on (billing_account_id)

**Triggers:** None

#### `payments`

**Purpose:** Payment records.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `billing_account_id` | INTEGER NOT NULL REFERENCES billing_accounts(id) |
| `amount` | REAL NOT NULL |
| `currency` | TEXT DEFAULT 'USD' |
| `provider` | TEXT NOT NULL CHECK(provider IN ('manual','stripe','mercadopago','bank_transfer','external_api')) |
| `provider_payment_id` | TEXT |
| `status` | TEXT DEFAULT 'pending' CHECK(status IN ('pending','completed','failed','refunded')) |
| `credits_granted` | REAL |
| `notes` | TEXT |
| `created_at` | TEXT DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `billing_account_id` → `billing_accounts(id)`

**Indexes:** None (PRIMARY KEY is implicit)

**Triggers:** None

#### `billing_pricing_tiers`

**Purpose:** Tiered monthly pricing by account range.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `min_accounts` | INTEGER NOT NULL |
| `max_accounts` | INTEGER |
| `monthly_price` | REAL NOT NULL |
| `currency` | TEXT DEFAULT 'USD' |
| `description` | TEXT |
| `is_active` | INTEGER DEFAULT 1 |
| `created_at` | TEXT DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:** None (PRIMARY KEY is implicit)

**Triggers:** None

#### `provider_credit_configs`

**Purpose:** Third-party provider credit monitoring configs.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `provider` | TEXT NOT NULL |
| `label` | TEXT NOT NULL |
| `provider_type` | TEXT NOT NULL CHECK(provider_type IN ('llm','image','video','audio','social')) |
| `balance_url` | TEXT |
| `recharge_url` | TEXT NOT NULL |
| `api_endpoint` | TEXT |
| `api_key_reference` | TEXT |
| `is_active` | INTEGER DEFAULT 1 |
| `supports_auto_fetch` | INTEGER DEFAULT 0 |
| `created_at` | TEXT DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:** None (PRIMARY KEY is implicit)

**Triggers:** None

#### `provider_credit_balances`

**Purpose:** Fetched balances/usage per provider.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `provider` | TEXT NOT NULL |
| `balance` | REAL |
| `balance_currency` | TEXT DEFAULT 'USD' |
| `usage_today` | REAL |
| `usage_month` | REAL |
| `limit_amount` | REAL |
| `fetched_at` | TEXT DEFAULT CURRENT_TIMESTAMP |
| `raw_json` | TEXT |
| `error_message` | TEXT |

**Foreign keys:** None

**Indexes:**
- `idx_provider_credit_balances_provider` on (provider)
- `idx_provider_credit_balances_fetched` on (fetched_at DESC)

**Triggers:** None

#### `usage_logs`

**Purpose:** Action-level usage/credit log.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `billing_account_id` | INTEGER REFERENCES billing_accounts(id) |
| `user_id` | INTEGER REFERENCES users(id) |
| `action` | TEXT NOT NULL |
| `credits_debited` | REAL |
| `details` | TEXT |
| `created_at` | TEXT DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `billing_account_id` → `billing_accounts(id)`
- `user_id` → `users(id)`

**Indexes:**
- `idx_usage_logs_account` on (billing_account_id)
- `idx_usage_logs_action` on (action)

**Triggers:** None

### Ops, License, and Updates

#### `pending_heartbeats`

**Purpose:** Outbound telemetry retry queue.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `instance_id` | TEXT NOT NULL |
| `payload_json` | TEXT NOT NULL |
| `attempts` | INTEGER NOT NULL DEFAULT 0 |
| `last_error` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_pending_heartbeats_instance_id` on (instance_id)
- `idx_pending_heartbeats_attempts` on (attempts)

**Triggers:** None

#### `releases`

**Purpose:** Update release manifest with checksum and signature.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `version` | TEXT UNIQUE NOT NULL |
| `channel` | TEXT NOT NULL DEFAULT 'stable' CHECK(channel IN ('stable', 'beta', 'edge')) |
| `changelog` | TEXT NOT NULL DEFAULT '' |
| `download_url` | TEXT NOT NULL |
| `signature` | TEXT NOT NULL |
| `required_migration_scripts` | TEXT NOT NULL DEFAULT '[]' |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `is_active` | INTEGER NOT NULL DEFAULT 1 |

**Foreign keys:** None

**Indexes:**
- `idx_releases_channel` on (channel)
- `idx_releases_active` on (is_active)
- `idx_releases_created_at` on (created_at DESC)

**Triggers:** None

#### `update_jobs`

**Purpose:** Update/rollback job log.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `instance_id` | TEXT |
| `version` | TEXT NOT NULL |
| `status` | TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'running', 'success', 'failed', 'rolled_back')) |
| `log` | TEXT NOT NULL DEFAULT '' |
| `started_at` | TEXT |
| `completed_at` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_update_jobs_status` on (status)
- `idx_update_jobs_created_at` on (created_at DESC)

**Triggers:** None

#### `sla_policies`

**Purpose:** Support SLA targets per tier.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `tier` | TEXT PRIMARY KEY CHECK(tier IN ('standard', 'priority', 'enterprise')) |
| `response_hours` | INTEGER NOT NULL DEFAULT 24 |
| `resolution_hours` | INTEGER NOT NULL DEFAULT 72 |
| `availability_target` | REAL NOT NULL DEFAULT 99.0 |
| `description` | TEXT |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:** None (PRIMARY KEY is implicit)

**Triggers:** None

### System

#### `sqlite_sequence`

**Purpose:** SQLite internal table tracking AUTOINCREMENT values.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|

**Foreign keys:** None

**Indexes:** None (PRIMARY KEY is implicit)

**Triggers:** None

### Other

#### `collision_locks`

**Purpose:** Generic collaborative-editing collision locks for drafts, inbox replies, and other resources.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `resource_type` | TEXT NOT NULL |
| `resource_id` | TEXT NOT NULL |
| `locked_by` | INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE |
| `locked_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `expires_at` | TEXT NOT NULL |
| `session_id` | TEXT NOT NULL |

**Foreign keys:**
- `locked_by` → `users(id)`

**Indexes:**
- `idx_collision_locks_resource` on (resource_type, resource_id)
- `idx_collision_locks_expires_at` on (expires_at)
- `idx_collision_locks_session_id` on (session_id)

**Triggers:** None

#### `draft_edit_locks`

**Purpose:** Legacy per-draft edit lock used during review/edit flows.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `draft_id` | INTEGER NOT NULL UNIQUE REFERENCES drafts(id) ON DELETE CASCADE |
| `user_id` | INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE |
| `username` | TEXT NOT NULL |
| `locked_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `expires_at` | TEXT NOT NULL |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:**
- `draft_id` → `drafts(id)`
- `user_id` → `users(id)`

**Indexes:**
- `idx_draft_edit_locks_draft_id` on (draft_id)
- `idx_draft_edit_locks_expires_at` on (expires_at)

**Triggers:** None

#### `email_providers`

**Purpose:** Multi-provider email sender configurations (Sendgrid, Resend, Brevo, Mailchimp, Postmark, Amazon SES, Mailerlite, Elastic Email, Mailjet, SMTP fallback).

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `provider` | TEXT NOT NULL CHECK(provider IN ('sendgrid', 'resend', 'brevo', 'mailchimp', 'postmark', 'amazon_ses', 'mailerlite', 'elastic_email', 'mailjet', 'smtp_fallback')) |
| `name` | TEXT NOT NULL |
| `api_key` | TEXT |
| `endpoint` | TEXT |
| `region` | TEXT |
| `from_address` | TEXT NOT NULL DEFAULT 'panel@example.com' |
| `from_name` | TEXT NOT NULL DEFAULT 'Panel IA' |
| `sort_order` | INTEGER NOT NULL DEFAULT 0 |
| `is_default` | INTEGER NOT NULL DEFAULT 0 |
| `is_active` | INTEGER NOT NULL DEFAULT 1 |
| `metadata` | TEXT NOT NULL DEFAULT '{}' |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_email_providers_active` on (is_active)
- `idx_email_providers_sort` on (sort_order)

**Triggers:** None

#### `linkedin_api_products`

**Purpose:** LinkedIn API product access requests (e.g., Community Management API).

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `product_name` | TEXT NOT NULL |
| `status` | TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'expired')) |
| `requested_at` | TEXT |
| `approved_at` | TEXT |
| `expires_at` | TEXT |
| `renewal_url` | TEXT |
| `notes` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |
| `updated_at` | TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP |

**Foreign keys:** None

**Indexes:**
- `idx_linkedin_api_products_status` on (status)

**Triggers:** None

### Agentic Runtime (CW-90/91)

> [!INFO]
> These eight tables back the event-sourced agentic runtime v2
> (`src/agents/orchestrator-v2.ts`). The event schema is a frozen contract
> (`/mnt/mail/shared/contracts/workflow_events_v1.sql`): additive-only, no
> column renames. They are created in `src/db.ts` (not `scripts/migrate.ts`)
> and are NOT related to the older `agent_workflows` approval-pipeline table.
> The HITL gates, critic loop, and approval memory (CW-91) apply only when the
> `agentic_runtime` feature flag is enabled (strict opt-in, see
> `src/agents/runtime-feature.ts`).

#### `workflow_events`

**Purpose:** Append-only event log of agentic runs; the source of truth for replay, resume, and audit. Every lifecycle step (plan, node start/complete/fail, replan, abstain) is one row with a monotonic per-run `seq`.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | TEXT PRIMARY KEY |
| `run_id` | TEXT NOT NULL (logical FK → `agent_runs(id)`) |
| `tenant_id` | TEXT NOT NULL |
| `seq` | INTEGER NOT NULL (monotonic per run) |
| `type` | TEXT NOT NULL (contract event type, e.g. `agentic.plan`, `agentic.node_completed`, `agentic.replan`, `agentic.abstain`) |
| `payload_json` | TEXT NOT NULL DEFAULT '{}' |
| `idempotency_key` | TEXT UNIQUE |
| `created_at` | TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) |

**Foreign keys:** None enforced (logical reference to `agent_runs(id)`).

**Indexes:**
- `idx_we_run_seq` on (run_id, seq)
- `idx_we_tenant` on (tenant_id, created_at)
- `idx_we_idem` on (idempotency_key)

**Triggers:** None

#### `agent_runs`

**Purpose:** One row per agentic run with its status, autonomy preset, and serialized budget counters.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | TEXT PRIMARY KEY |
| `tenant_id` | TEXT NOT NULL |
| `goal_id` | TEXT |
| `status` | TEXT NOT NULL DEFAULT 'pending' (pending / running / paused / awaiting_human / completed / aborted) |
| `preset` | TEXT NOT NULL DEFAULT 'equilibrado' (conservador / equilibrado / maxima) |
| `budget_json` | TEXT NOT NULL (serialized per-run caps and counters: steps, llm_calls, tool_calls, tokens) |
| `idempotency_key` | TEXT UNIQUE |
| `created_at` | TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) |
| `updated_at` | TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) |

**Foreign keys:** None enforced.

**Indexes:**
- `idx_runs_tenant_status` on (tenant_id, status)

**Triggers:** None

#### `llm_calls`

**Purpose:** Cost/usage ledger of every LLM call made by a run (tokens, latency, cost), for reporting and tenant budget accounting.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | TEXT PRIMARY KEY |
| `run_id` | TEXT NOT NULL (logical FK → `agent_runs(id)`) |
| `tenant_id` | TEXT NOT NULL |
| `agent_role` | TEXT NOT NULL |
| `provider` | TEXT NOT NULL |
| `model` | TEXT NOT NULL |
| `tokens_in` | INTEGER NOT NULL DEFAULT 0 |
| `tokens_out` | INTEGER NOT NULL DEFAULT 0 |
| `latency_ms` | INTEGER NOT NULL DEFAULT 0 |
| `cost_usd` | REAL NOT NULL DEFAULT 0 |
| `idempotency_key` | TEXT UNIQUE |
| `created_at` | TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) |

**Foreign keys:** None enforced (logical reference to `agent_runs(id)`).

**Indexes:**
- `idx_llm_run` on (run_id)

**Triggers:** None

#### `agent_roles`

**Purpose:** Per-tenant configuration and enablement of agent roles (executor, supervisor, etc.), including opt-in flags such as the Ollama local fallback.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `tenant_id` | TEXT NOT NULL (composite PK) |
| `role` | TEXT NOT NULL (composite PK) |
| `config_json` | TEXT NOT NULL DEFAULT '{}' |
| `enabled` | INTEGER NOT NULL DEFAULT 1 |
| `preset` | TEXT NOT NULL DEFAULT 'equilibrado' |
| `created_at` | TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) |
| `updated_at` | TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) |

**Foreign keys:** None

**Indexes:** None (composite PRIMARY KEY is implicit)

**Triggers:** None

#### `workflow_definitions`

**Purpose:** Versioned declarative graphs (nodes, dependencies, types) that runs execute. `graph_json` holds the serialized `V2Graph`.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT |
| `name` | TEXT NOT NULL |
| `tenant_id` | TEXT |
| `graph_json` | TEXT NOT NULL |
| `version` | INTEGER NOT NULL DEFAULT 1 |
| `created_at` | TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) |
| `updated_at` | TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) |

**Foreign keys:** None

**Indexes:**
- `idx_wfdefs_name` on (name, tenant_id)

**Triggers:** None

#### `blackboard_entries`

**Purpose:** Run-scoped shared state (key/value with optional TTL) that nodes use to pass results to dependent nodes (`blackboard://run_id/node_id` refs in event payloads).

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `run_id` | TEXT NOT NULL (composite PK; logical FK → `agent_runs(id)`) |
| `key` | TEXT NOT NULL (composite PK) |
| `tenant_id` | TEXT NOT NULL |
| `value_json` | TEXT NOT NULL |
| `ttl_expires_at` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) |

**Foreign keys:** None enforced (logical reference to `agent_runs(id)`).

**Indexes:**
- `idx_bb_tenant` on (tenant_id)

**Triggers:** None

#### `tenant_budgets`

**Purpose:** Per-tenant spend caps for a calendar period (tokens and USD). A run pauses (never aborts, never publishes partial work) when consumption would exceed the row for the current period; no row means unlimited.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `tenant_id` | TEXT NOT NULL (composite PK) |
| `period` | TEXT NOT NULL (composite PK, YYYY-MM) |
| `tokens_limit` | INTEGER NOT NULL DEFAULT 0 |
| `tokens_used` | INTEGER NOT NULL DEFAULT 0 |
| `usd_limit` | REAL NOT NULL DEFAULT 0 |
| `usd_used` | REAL NOT NULL DEFAULT 0 |
| `updated_at` | TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) |

**Foreign keys:** None

**Indexes:** None (composite PRIMARY KEY is implicit)

**Triggers:** None

#### `approval_memory`

**Purpose:** Episodic memory of human decisions on agentic artifacts (CW-91, slice 4). One row per approval/rejection/edit made via `resolveNodeApproval` or `editNodeArtifact` in `src/agents/orchestrator-v2.ts`. The most recent rows feed the writer's few-shot context (`V2ExecutorContext.approvalMemory`, max 5) so the agent learns the tenant's taste. Written only when the `agentic_runtime` flag is enabled (all call sites are gated).

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | TEXT PRIMARY KEY |
| `tenant_id` | TEXT NOT NULL (logical FK → tenants) |
| `run_id` | TEXT NOT NULL (logical FK → `agent_runs(id)`) |
| `node_id` | TEXT NOT NULL |
| `decision` | TEXT NOT NULL (approved / rejected / edited) |
| `reason` | TEXT (human-provided motive; NULL if none) |
| `created_at` | TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) |

**Foreign keys:** None enforced (logical references to `agent_runs(id)`).

**Indexes:**
- `idx_am_tenant` on (tenant_id, created_at)

**Triggers:** None

**Functions:** `recordApprovalMemory` (insert + return the row), `listApprovalMemory(tenantId, limit)` (the N most recent in chronological order) in `src/db.ts`.

#### `agent_goals`

**Purpose:** High-level autonomous goals (CW-92): the intention a user defines in the guided wizard (channels, quantity, dates, tone). Holds the validated plan JSON (editable by the human before execution), the append-only supervisor dialogue, and the lifecycle status (`draft` → `active`/`queued` → `done`, with `paused`). Status transitions and concurrency quota are managed in `src/agents/goals.ts`; execution against the v2 orchestrator lives in `src/agents/goal-runner.ts`.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | TEXT PRIMARY KEY |
| `tenant_id` | TEXT NOT NULL (owner operates as `'default'`) |
| `title` | TEXT NOT NULL |
| `description` | TEXT NOT NULL DEFAULT '' |
| `objective` | TEXT NOT NULL DEFAULT '' |
| `channels_json` | TEXT NOT NULL DEFAULT '[]' |
| `constraints_json` | TEXT NOT NULL DEFAULT '{}' |
| `tone` | TEXT |
| `brand_context_ref` | TEXT |
| `preset` | TEXT NOT NULL DEFAULT 'equilibrado' |
| `status` | TEXT NOT NULL DEFAULT 'draft' (draft / active / queued / paused / done) |
| `plan_json` | TEXT (the Zod-validated `GoalPlan`; NULL until planned) |
| `dialogue_json` | TEXT NOT NULL DEFAULT '[]' (supervisor ↔ user turns, append-only) |
| `created_by` | TEXT |
| `created_at` | TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) |
| `updated_at` | TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) |

**Foreign keys:** None enforced (logical reference to `tenants` via `tenant_id`).

**Indexes:**
- `idx_goals_tenant_status` on (tenant_id, status)

**Triggers:** None

**Functions:** CRUD + dialogue append in `src/agents/goals.ts` (`createAgentGoal`, `getAgentGoal`, `updateAgentGoal`, `listAgentGoals`, `appendGoalDialogue`); concurrency quota (`requestGoalExecution`, `promoteNextQueuedGoal`, `onGoalRunFinished`) and the Zod plan schema + `planToGraph` mapping also in `src/agents/goals.ts`.

#### `trigger_definitions`

**Purpose:** Trigger definitions (CW-93): what wakes up an autonomous goal without human action — an external webhook call (token-authenticated), a cron schedule tick, an inbox message match, or new items in an RSS feed. Created and edited from the goal's Triggers tab (`/admin/agentic`); evaluated by the embedded scheduler in `src/agents/trigger-engine.ts`. Each trigger type is gated by its own feature flag (`agentic_trigger_webhook`, `agentic_trigger_schedule`, `agentic_trigger_inbox`, `agentic_trigger_rss`).

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | TEXT PRIMARY KEY |
| `tenant_id` | TEXT NOT NULL |
| `name` | TEXT NOT NULL |
| `type` | TEXT NOT NULL (webhook / schedule / inbox / rss) |
| `enabled` | INTEGER NOT NULL DEFAULT 0 |
| `goal_id` | TEXT NOT NULL (logical FK → `agent_goals(id)`; the goal the trigger wakes up) |
| `autonomy_level` | INTEGER NOT NULL DEFAULT 1 (0 = confirm in UI before running; 1 = run, HITL gates apply; 2 = opt-in, auto-approves internal steps only) |
| `config_json` | TEXT NOT NULL DEFAULT '{}' (per-type config: cron expression, inbox keyword, RSS url + fetch interval) |
| `denied_actions_json` | TEXT NOT NULL DEFAULT '[]' (deny-list of plan action types the triggered run may never execute) |
| `webhook_token` | TEXT (only for type=webhook; the token embedded in `POST /webhooks/agentic/:token`) |
| `last_fired_at` | TEXT |
| `next_fire_at` | TEXT (next due tick for schedule/RSS triggers, computed by `computeNextFire`) |
| `created_at` | TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) |
| `updated_at` | TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) |

**Foreign keys:** None enforced (logical reference to `agent_goals(id)` via `goal_id`).

**Indexes:**
- `idx_triggers_tenant` on (tenant_id, type)
- `idx_triggers_webhook_token` on (webhook_token)

**Triggers:** None

**Functions:** CRUD + Zod schemas in `src/agents/triggers.ts` (`createAgentTrigger`, `getAgentTrigger`, `listAgentTriggers`, `updateAgentTrigger`, `deleteAgentTrigger`, `createTriggerSchema`, `AgenticWebhookEnvelopeSchema` for the inbound webhook payload, `planDeniedActions` to apply the deny-list to a generated plan).

#### `trigger_events`

**Purpose:** Audit log of trigger firings (CW-93). One row per event the engine processed — an external webhook call, a due schedule/RSS tick, or an inbox message match — with the engine's decision and the run it started (if any). Shown as the event history in the goal's Triggers tab.

**Columns:**

| Column | Type / Constraints |
|--------|-------------------|
| `id` | TEXT PRIMARY KEY |
| `tenant_id` | TEXT NOT NULL |
| `trigger_id` | TEXT (logical FK → `trigger_definitions(id)`; NULL when no trigger matched the event) |
| `type` | TEXT NOT NULL (webhook / schedule / inbox / rss) |
| `status` | TEXT NOT NULL (fired / awaiting_confirmation / denied / blocked_budget / error) |
| `payload_json` | TEXT NOT NULL DEFAULT '{}' (the event payload as received) |
| `goal_id` | TEXT (the goal that was or would be woken up) |
| `run_id` | TEXT (logical FK → `agent_runs(id)`; the run started by the event, once fired) |
| `created_at` | TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) |

**Foreign keys:** None enforced (logical references to `trigger_definitions(id)` and `agent_runs(id)`).

**Indexes:**
- `idx_trigger_events_tenant` on (tenant_id, created_at)

**Triggers:** None

**Functions:** `recordTriggerEvent` (insert + return the row), `listTriggerEvents(tenantId, triggerId?)`, `getTriggerEvent(tenantId, id)` in `src/agents/triggers.ts`; written by `processAgenticEvent`, `confirmTriggerEvent` and `processDueAgenticTriggers` in `src/agents/trigger-engine.ts`.

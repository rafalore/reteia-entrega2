import { db } from '../src/db';
import { seedDefaultTemplates } from '../src/templates';
import { ALL_SEED_PERMISSIONS, SEED_ROLE_PERMISSIONS } from '../src/rbac-catalog';

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  email TEXT,
  password_hash TEXT NOT NULL,
  totp_secret TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'editor' CHECK(role IN ('admin', 'editor', 'advocate')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS llm_configs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  name TEXT NOT NULL,
  endpoint TEXT,
  api_key TEXT,
  model TEXT NOT NULL,
  temperature REAL DEFAULT 0.7,
  max_tokens INTEGER DEFAULT 2000,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  is_local INTEGER DEFAULT 0,
  cost_cap_usd REAL,
  timeout_ms INTEGER DEFAULT 30000,
  retries INTEGER DEFAULT 1,
  cooldown_ms INTEGER DEFAULT 300000,
  stable_prefix TEXT,
  keep_alive INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS linkedin_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_type TEXT NOT NULL CHECK(account_type IN ('personal', 'page', 'community')),
  name TEXT NOT NULL,
  linkedin_id TEXT,
  organization_urn TEXT,
  profile_url TEXT,
  access_token TEXT,
  refresh_token TEXT,
  expires_at TEXT,
  scopes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS drafts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  content_html TEXT,
  content_type TEXT NOT NULL CHECK(content_type IN ('post', 'article')),
  tone TEXT,
  keywords TEXT,
  target TEXT,
  hero_image TEXT,
  hero_alt TEXT,
  category TEXT DEFAULT 'ia',
  country TEXT DEFAULT 'both' CHECK(country IN ('ar', 'py', 'both')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'published')),
  ab_test_id TEXT,
  ab_variant INTEGER DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  tenant_id TEXT NOT NULL DEFAULT 'default'
);
CREATE INDEX IF NOT EXISTS idx_drafts_tenant_id ON drafts(tenant_id);

CREATE TABLE IF NOT EXISTS publications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK(channel IN ('blog', 'linkedin_personal', 'linkedin_page', 'linkedin_community', 'twitter')),
  account_id INTEGER REFERENCES linkedin_accounts(id) ON DELETE SET NULL,
  video_project_id INTEGER REFERENCES video_projects(id) ON DELETE SET NULL,
  external_id TEXT,
  published_at TEXT,
  scheduled_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'success', 'error')),
  url TEXT,
  error_message TEXT,
  image_path TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS prompts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  content TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'text',
  is_default INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  quality_options TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS generation_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  format TEXT NOT NULL CHECK(format IN ('post', 'article', 'pack')),
  status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running', 'completed', 'error')),
  params TEXT NOT NULL DEFAULT '{}',
  post_result TEXT,
  article_result TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_drafts_status ON drafts(status);
CREATE INDEX IF NOT EXISTS idx_publications_draft_id ON publications(draft_id);
CREATE INDEX IF NOT EXISTS idx_linkedin_accounts_status ON linkedin_accounts(status);

CREATE TABLE IF NOT EXISTS draft_edit_locks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  draft_id INTEGER NOT NULL UNIQUE REFERENCES drafts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  locked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_draft_edit_locks_draft_id ON draft_edit_locks(draft_id);
CREATE INDEX IF NOT EXISTS idx_draft_edit_locks_expires_at ON draft_edit_locks(expires_at);

CREATE TABLE IF NOT EXISTS collision_locks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  locked_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  locked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TEXT NOT NULL,
  session_id TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_collision_locks_resource ON collision_locks(resource_type, resource_id);
CREATE INDEX IF NOT EXISTS idx_collision_locks_expires_at ON collision_locks(expires_at);
CREATE INDEX IF NOT EXISTS idx_collision_locks_session_id ON collision_locks(session_id);

CREATE TABLE IF NOT EXISTS site_context (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL UNIQUE,
  title TEXT,
  content TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS site_context_chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  content TEXT NOT NULL,
  embedding TEXT NOT NULL,
  model TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_site_context_chunks_source ON site_context_chunks(source);

CREATE TABLE IF NOT EXISTS research_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  objective TEXT,
  status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running', 'completed', 'error')),
  report TEXT,
  plan TEXT,
  approved INTEGER NOT NULL DEFAULT 0,
  file_path TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS draft_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  content_html TEXT,
  hero_image TEXT,
  hero_alt TEXT,
  category TEXT,
  country TEXT,
  changed_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS publication_feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  comment TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS linkedin_analytics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  publication_id INTEGER NOT NULL REFERENCES publications(id) ON DELETE CASCADE,
  likes INTEGER NOT NULL DEFAULT 0,
  comments INTEGER NOT NULL DEFAULT 0,
  shares INTEGER NOT NULL DEFAULT 0,
  impressions INTEGER,
  clicks INTEGER,
  raw_json TEXT,
  fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS linkedin_api_products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'expired')),
  requested_at TEXT,
  approved_at TEXT,
  expires_at TEXT,
  renewal_url TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL DEFAULT 'info' CHECK(type IN ('info', 'warning', 'error', 'success')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  link TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_generation_jobs_user_id ON generation_jobs(user_id);
CREATE INDEX IF NOT EXISTS idx_generation_jobs_status ON generation_jobs(status);
CREATE INDEX IF NOT EXISTS idx_research_jobs_user_id ON research_jobs(user_id);
CREATE INDEX IF NOT EXISTS idx_draft_revisions_draft_id ON draft_revisions(draft_id);
CREATE INDEX IF NOT EXISTS idx_publication_feedback_draft_id ON publication_feedback(draft_id);
CREATE INDEX IF NOT EXISTS idx_linkedin_analytics_publication_id ON linkedin_analytics(publication_id);
CREATE INDEX IF NOT EXISTS idx_linkedin_api_products_status ON linkedin_api_products(status);
CREATE INDEX IF NOT EXISTS idx_notifications_read ON notifications(is_read);

CREATE TABLE IF NOT EXISTS email_settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  smtp_host TEXT NOT NULL,
  smtp_port INTEGER NOT NULL DEFAULT 587,
  smtp_user TEXT NOT NULL,
  smtp_pass TEXT NOT NULL,
  smtp_secure INTEGER NOT NULL DEFAULT 0,
  from_address TEXT NOT NULL DEFAULT 'panel@example.com',
  from_name TEXT NOT NULL DEFAULT 'Panel IA',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS email_providers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL CHECK(provider IN ('sendgrid', 'resend', 'brevo', 'mailchimp', 'postmark', 'amazon_ses', 'mailerlite', 'elastic_email', 'mailjet', 'smtp_fallback')),
  name TEXT NOT NULL,
  api_key TEXT,
  endpoint TEXT,
  region TEXT,
  from_address TEXT NOT NULL DEFAULT 'panel@example.com',
  from_name TEXT NOT NULL DEFAULT 'Panel IA',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_email_providers_active ON email_providers(is_active);
CREATE INDEX IF NOT EXISTS idx_email_providers_sort ON email_providers(sort_order);

CREATE TABLE IF NOT EXISTS email_configs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  provider TEXT NOT NULL CHECK(provider IN ('brevo', 'resend', 'mailchimp', 'smtp')),
  api_key_encrypted TEXT NOT NULL,
  endpoint TEXT,
  from_name TEXT NOT NULL DEFAULT 'Reteia',
  from_email TEXT NOT NULL DEFAULT 'noreply@example.com',
  is_default INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  test_sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_email_configs_enabled ON email_configs(enabled);
CREATE INDEX IF NOT EXISTS idx_email_configs_default ON email_configs(is_default);

CREATE TABLE IF NOT EXISTS email_campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  subject_variants TEXT NOT NULL DEFAULT '[]',
  audience_json TEXT NOT NULL DEFAULT '[]',
  provider_id INTEGER NOT NULL REFERENCES email_configs(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'scheduled', 'sending', 'sent', 'error')),
  scheduled_at TEXT,
  sent_at TEXT,
  metrics TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_email_campaigns_draft_id ON email_campaigns(draft_id);
CREATE INDEX IF NOT EXISTS idx_email_campaigns_status ON email_campaigns(status);
CREATE INDEX IF NOT EXISTS idx_email_campaigns_scheduled_at ON email_campaigns(scheduled_at);

CREATE TABLE IF NOT EXISTS wordpress_sites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  username TEXT NOT NULL,
  app_password_encrypted TEXT NOT NULL,
  default_category INTEGER,
  default_tags TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1,
  last_tested_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_wordpress_sites_enabled ON wordpress_sites(enabled);

CREATE TABLE IF NOT EXISTS email_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  name TEXT,
  events TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS scheduled_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_type TEXT NOT NULL CHECK(report_type IN ('daily', 'weekly')),
  enabled INTEGER NOT NULL DEFAULT 1,
  hour INTEGER NOT NULL DEFAULT 9,
  day_of_week INTEGER,
  subject TEXT NOT NULL,
  last_sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_email_subscriptions_email ON email_subscriptions(email);
CREATE INDEX IF NOT EXISTS idx_scheduled_reports_type ON scheduled_reports(report_type);

CREATE TABLE IF NOT EXISTS agent_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_type TEXT NOT NULL CHECK(task_type IN ('research', 'generate_content', 'refresh_site_context', 'run_tests', 'custom', 'plan')),
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  params TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'running', 'completed', 'error', 'cancelled')),
  result TEXT,
  logs TEXT,
  approved INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_agent_tasks_user_id ON agent_tasks(user_id);
CREATE INDEX IF NOT EXISTS idx_agent_tasks_status ON agent_tasks(status);
`);

// Migración idempotente: fingerprint del espacio de embeddings (proveedor:modelo).
// Permite pinchar la query al mismo espacio que los vectores guardados aunque
// el fallback de LLM cambie de provider entre indexado y búsqueda.
try {
  db.exec('ALTER TABLE site_context_chunks ADD COLUMN model TEXT;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (site_context_chunks.model):', e.message);
    process.exit(1);
  }
}
try {
  db.exec('ALTER TABLE publications ADD COLUMN scheduled_at TEXT;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error:', e.message);
    process.exit(1);
  }
}

// Migración idempotente: agregar columnas A/B a drafts
try {
  db.exec('ALTER TABLE drafts ADD COLUMN ab_test_id TEXT;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error:', e.message);
    process.exit(1);
  }
}
try {
  db.exec('ALTER TABLE drafts ADD COLUMN ab_variant INTEGER DEFAULT 1;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error:', e.message);
    process.exit(1);
  }
}

// Migración idempotente: agregar organization_urn a linkedin_accounts
try {
  db.exec('ALTER TABLE linkedin_accounts ADD COLUMN organization_urn TEXT;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error:', e.message);
    process.exit(1);
  }
}

function tableSchemaContains(tableName: string, substring: string): boolean {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(tableName) as { sql: string } | undefined;
  return !!row?.sql?.includes(substring);
}

// Migración idempotente: ampliar CHECK de account_type para incluir 'community'
function linkedinAccountsSupportsCommunity(): boolean {
  return tableSchemaContains('linkedin_accounts', "'community'");
}

// Migración idempotente: ampliar llm_configs para soportar cualquier provider y columnas temperature/max_tokens
function llmConfigsSupportsAnyProvider(): boolean {
  // El nuevo esquema no restringe provider a un CHECK fijo.
  return tableSchemaContains('llm_configs', 'temperature');
}

function llmConfigsHasSortOrder(): boolean {
  try {
    db.prepare('SELECT sort_order FROM llm_configs LIMIT 1').run();
    return true;
  } catch {
    return false;
  }
}

// Migración idempotente: ampliar CHECK de task_type para incluir 'plan'
function agentTasksSupportsPlan(): boolean {
  return tableSchemaContains('agent_tasks', "'plan'");
}

// Migración idempotente: ampliar CHECK de channel para incluir 'twitter' y 'linkedin_community'
function publicationsSupportsTwitter(): boolean {
  return tableSchemaContains('publications', "'twitter'");
}

if (!llmConfigsSupportsAnyProvider() || !llmConfigsHasSortOrder()) {
  console.log('[Migration] Updating llm_configs schema (flexible providers + sort_order + router fields)...');
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    BEGIN TRANSACTION;
    CREATE TABLE llm_configs_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      name TEXT NOT NULL,
      endpoint TEXT,
      api_key TEXT,
      model TEXT NOT NULL,
      temperature REAL DEFAULT 0.7,
      max_tokens INTEGER DEFAULT 2000,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_default INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_local INTEGER DEFAULT 0,
      cost_cap_usd REAL,
      timeout_ms INTEGER DEFAULT 30000,
      retries INTEGER DEFAULT 1,
      stable_prefix TEXT,
      keep_alive INTEGER,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO llm_configs_new (id, provider, name, endpoint, api_key, model, is_default, is_active, is_local, cost_cap_usd, timeout_ms, retries, created_at, updated_at)
    SELECT id, provider, name, endpoint, api_key, model, is_default, is_active, 0, NULL, 30000, 1, created_at, updated_at FROM llm_configs;
    DROP TABLE llm_configs;
    ALTER TABLE llm_configs_new RENAME TO llm_configs;
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
}

function llmConfigsHasRouterColumns(): boolean {
  try {
    db.prepare('SELECT is_local, cost_cap_usd, timeout_ms, retries FROM llm_configs LIMIT 1').run();
    return true;
  } catch {
    return false;
  }
}

const llmConfigsTableExistsForMigration = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='llm_configs'")
  .get();
if (llmConfigsTableExistsForMigration && !llmConfigsHasRouterColumns()) {
  console.log('[Migration] Adding LLM router columns to llm_configs...');
  const addLlmRouterColumn = (column: string) => {
    try {
      db.exec(`ALTER TABLE llm_configs ADD COLUMN ${column};`);
    } catch (e: any) {
      if (!e.message?.includes('duplicate column')) {
        console.error('Migration error (llm_configs router columns):', e.message);
        process.exit(1);
      }
    }
  };
  addLlmRouterColumn('is_local INTEGER DEFAULT 0');
  addLlmRouterColumn('cost_cap_usd REAL');
  addLlmRouterColumn('timeout_ms INTEGER DEFAULT 30000');
  addLlmRouterColumn('retries INTEGER DEFAULT 1');
}

// Carrusel de proveedores (CW-195): cooldown tras 429/cuota. Corre siempre
// (el try/catch ignora 'duplicate column'); db.ts repite la misma sentencia
// defensivamente para installs ya migradas.
if (llmConfigsTableExistsForMigration) {
  const addLlmCooldownColumn = (column: string) => {
    try {
      db.exec(`ALTER TABLE llm_configs ADD COLUMN ${column};`);
    } catch (e: any) {
      if (!e.message?.includes('duplicate column')) {
        console.error('Migration error (llm_configs cooldown column):', e.message);
        process.exit(1);
      }
    }
  };
  addLlmCooldownColumn('cooldown_ms INTEGER DEFAULT 300000');
}

// CAG / contexto estable (fase 3): prefijo de marca reutilizable + keep_alive
// de Ollama (segundos; -1 = permanente). Corre siempre (el try/catch ignora
// 'duplicate column'); db.ts repite la misma sentencia defensivamente para
// installs ya migradas.
if (llmConfigsTableExistsForMigration) {
  const addLlmCagColumn = (column: string) => {
    try {
      db.exec(`ALTER TABLE llm_configs ADD COLUMN ${column};`);
    } catch (e: any) {
      if (!e.message?.includes('duplicate column')) {
        console.error('Migration error (llm_configs CAG columns):', e.message);
        process.exit(1);
      }
    }
  };
  addLlmCagColumn('stable_prefix TEXT');
  addLlmCagColumn('keep_alive INTEGER');
}

if (!linkedinAccountsSupportsCommunity()) {
  console.log('[Migration] Updating linkedin_accounts CHECK constraint to allow community accounts...');
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    BEGIN TRANSACTION;
    CREATE TABLE linkedin_accounts_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_type TEXT NOT NULL CHECK(account_type IN ('personal', 'page', 'community')),
      name TEXT NOT NULL,
      linkedin_id TEXT,
      organization_urn TEXT,
      profile_url TEXT,
      access_token TEXT,
      refresh_token TEXT,
      expires_at TEXT,
      scopes TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO linkedin_accounts_new SELECT * FROM linkedin_accounts;
    DROP TABLE linkedin_accounts;
    ALTER TABLE linkedin_accounts_new RENAME TO linkedin_accounts;
    CREATE INDEX IF NOT EXISTS idx_linkedin_accounts_status ON linkedin_accounts(status);
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
}

if (!agentTasksSupportsPlan()) {
  console.log('[Migration] Updating agent_tasks CHECK constraint to allow plan tasks...');
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    BEGIN TRANSACTION;
    CREATE TABLE agent_tasks_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      task_type TEXT NOT NULL CHECK(task_type IN ('research', 'generate_content', 'refresh_site_context', 'run_tests', 'custom', 'plan')),
      title TEXT NOT NULL,
      prompt TEXT NOT NULL,
      params TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'running', 'completed', 'error', 'cancelled')),
      result TEXT,
      logs TEXT,
      approved INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO agent_tasks_new SELECT * FROM agent_tasks;
    DROP TABLE agent_tasks;
    ALTER TABLE agent_tasks_new RENAME TO agent_tasks;
    CREATE INDEX IF NOT EXISTS idx_agent_tasks_user_id ON agent_tasks(user_id);
    CREATE INDEX IF NOT EXISTS idx_agent_tasks_status ON agent_tasks(status);
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
}

if (!publicationsSupportsTwitter()) {
  console.log('[Migration] Updating publications CHECK constraint to allow twitter and linkedin_community channels...');
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    BEGIN TRANSACTION;
    CREATE TABLE publications_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
      channel TEXT NOT NULL CHECK(channel IN ('blog', 'linkedin_personal', 'linkedin_page', 'linkedin_community', 'twitter')),
      account_id INTEGER REFERENCES linkedin_accounts(id) ON DELETE SET NULL,
      video_project_id INTEGER REFERENCES video_projects(id) ON DELETE SET NULL,
      external_id TEXT,
      published_at TEXT,
      scheduled_at TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'success', 'error')),
      url TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO publications_new (id, draft_id, channel, account_id, video_project_id, external_id, published_at, scheduled_at, status, url, error_message, created_at)
    SELECT id, draft_id, channel, account_id, NULL, external_id, published_at, scheduled_at, status, url, error_message, created_at FROM publications;
    DROP TABLE publications;
    ALTER TABLE publications_new RENAME TO publications;
    CREATE INDEX IF NOT EXISTS idx_publications_draft_id ON publications(draft_id);
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
}

db.exec(`
CREATE TABLE IF NOT EXISTS memory_vectors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  content TEXT NOT NULL,
  embedding TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_memory_vectors_source ON memory_vectors(source);

CREATE TABLE IF NOT EXISTS twitter_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_type TEXT NOT NULL DEFAULT 'personal' CHECK(account_type IN ('personal')),
  name TEXT NOT NULL,
  username TEXT,
  access_token TEXT NOT NULL,
  refresh_token TEXT,
  expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_twitter_accounts_status ON twitter_accounts(status);
`);

// === Nuevas tablas de Community Manager ===

db.exec(`
CREATE TABLE IF NOT EXISTS facebook_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  page_id TEXT,
  page_access_token TEXT,
  user_access_token TEXT,
  refresh_token TEXT,
  expires_at TEXT,
  scopes TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS instagram_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  instagram_id TEXT,
  page_id TEXT,
  access_token TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS bluesky_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  handle TEXT NOT NULL,
  app_password TEXT,
  access_token TEXT,
  did TEXT,
  service TEXT NOT NULL DEFAULT 'bsky.social',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS tiktok_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  open_id TEXT,
  access_token TEXT,
  refresh_token TEXT,
  expires_at TEXT,
  scopes TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS pinterest_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  board_id TEXT,
  access_token TEXT,
  refresh_token TEXT,
  expires_at TEXT,
  scopes TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_facebook_accounts_status ON facebook_accounts(status);
CREATE INDEX IF NOT EXISTS idx_instagram_accounts_status ON instagram_accounts(status);
CREATE INDEX IF NOT EXISTS idx_bluesky_accounts_status ON bluesky_accounts(status);
CREATE INDEX IF NOT EXISTS idx_tiktok_accounts_status ON tiktok_accounts(status);
CREATE INDEX IF NOT EXISTS idx_pinterest_accounts_status ON pinterest_accounts(status);

CREATE TABLE IF NOT EXISTS google_business_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  location_id TEXT,
  account_email TEXT,
  access_token TEXT,
  refresh_token TEXT,
  expires_at TEXT,
  scopes TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS google_business_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES google_business_accounts(id) ON DELETE CASCADE,
  external_review_id TEXT NOT NULL,
  author_name TEXT,
  author_photo_url TEXT,
  rating INTEGER,
  comment TEXT,
  reply_text TEXT,
  replied_at TEXT,
  review_date TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'archived')),
  raw_json TEXT,
  fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_google_business_accounts_status ON google_business_accounts(status);
CREATE INDEX IF NOT EXISTS idx_google_business_reviews_account ON google_business_reviews(account_id);
CREATE INDEX IF NOT EXISTS idx_google_business_reviews_external ON google_business_reviews(external_review_id);

CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel TEXT NOT NULL DEFAULT 'google_business',
  account_id INTEGER NOT NULL,
  external_review_id TEXT NOT NULL,
  author_name TEXT,
  author_photo_url TEXT,
  rating INTEGER,
  comment TEXT,
  reply_text TEXT,
  replied_at TEXT,
  review_date TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'replied', 'ignored', 'archived')),
  raw_json TEXT NOT NULL DEFAULT '{}',
  fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(channel, account_id, external_review_id)
);
CREATE INDEX IF NOT EXISTS idx_reviews_channel ON reviews(channel);
CREATE INDEX IF NOT EXISTS idx_reviews_account_id ON reviews(account_id);
CREATE INDEX IF NOT EXISTS idx_reviews_status ON reviews(status);
CREATE INDEX IF NOT EXISTS idx_reviews_rating ON reviews(rating);
CREATE INDEX IF NOT EXISTS idx_reviews_review_date ON reviews(review_date DESC);
CREATE INDEX IF NOT EXISTS idx_reviews_fetched_at ON reviews(fetched_at);

CREATE TABLE IF NOT EXISTS youtube_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  channel_id TEXT,
  channel_title TEXT,
  access_token TEXT,
  refresh_token TEXT,
  expires_at TEXT,
  scopes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')),
  profile_url TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_youtube_accounts_status ON youtube_accounts(status);
CREATE INDEX IF NOT EXISTS idx_youtube_accounts_channel_id ON youtube_accounts(channel_id);

CREATE TABLE IF NOT EXISTS threads_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  username TEXT,
  threads_id TEXT,
  access_token TEXT,
  refresh_token TEXT,
  expires_at TEXT,
  scopes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')),
  profile_url TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_threads_accounts_status ON threads_accounts(status);

CREATE TABLE IF NOT EXISTS mastodon_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  username TEXT,
  instance_url TEXT NOT NULL,
  access_token TEXT,
  client_id TEXT,
  client_secret TEXT,
  scopes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')),
  profile_url TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_mastodon_accounts_status ON mastodon_accounts(status);
CREATE INDEX IF NOT EXISTS idx_mastodon_accounts_instance ON mastodon_accounts(instance_url);

CREATE TABLE IF NOT EXISTS reddit_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  username TEXT,
  client_id TEXT NOT NULL,
  access_token TEXT,
  refresh_token TEXT,
  expires_at TEXT,
  scopes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')),
  profile_url TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_reddit_accounts_status ON reddit_accounts(status);

CREATE TABLE IF NOT EXISTS twitch_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  client_id TEXT,
  client_secret TEXT,
  access_token TEXT,
  refresh_token TEXT,
  broadcaster_id TEXT,
  login TEXT,
  scopes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_twitch_accounts_status ON twitch_accounts(status);
CREATE INDEX IF NOT EXISTS idx_twitch_accounts_login ON twitch_accounts(login);

CREATE TABLE IF NOT EXISTS whatsapp_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone_number_id TEXT NOT NULL,
  business_account_id TEXT,
  access_token TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')),
  profile_url TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_accounts_status ON whatsapp_accounts(status);

CREATE TABLE IF NOT EXISTS telegram_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  bot_token TEXT,
  chat_id TEXT NOT NULL,
  username TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'expired')),
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_telegram_accounts_status ON telegram_accounts(status);
CREATE INDEX IF NOT EXISTS idx_telegram_accounts_chat_id ON telegram_accounts(chat_id);
`);

// Migración idempotente: agregar columna network a drafts
try {
  db.exec('ALTER TABLE drafts ADD COLUMN network TEXT;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (drafts.network):', e.message);
    process.exit(1);
  }
}

// Migración idempotente: agregar columnas de imagen de referencia a drafts
try {
  db.exec('ALTER TABLE drafts ADD COLUMN reference_image TEXT;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (drafts.reference_image):', e.message);
    process.exit(1);
  }
}
try {
  db.exec('ALTER TABLE drafts ADD COLUMN edit_instruction TEXT;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (drafts.edit_instruction):', e.message);
    process.exit(1);
  }
}

// Seed del prompt maestro pilar (system_master): aplica a todo el sistema e2e
const SYSTEM_MASTER_CONTENT = `# IDENTIDAD
Sos el motor de inteligencia artificial de {{company_name}} ({{website_name}}). Operás dentro del Panel IA, un sistema integral de gestión de contenido, redes sociales, investigación y generación de medios (texto, imagen, video, audio).

# MISIÓN
Asistís en la creación, revisión, aprobación y publicación de contenido profesional alineado con la marca. Todo contenido generado debe pasar por revisión humana antes de publicarse.

# CONOCIMIENTO DEL SISTEMA
El Panel IA conecta estas capacidades:
- Generación de posts para LinkedIn, X/Twitter, Facebook, Instagram, Bluesky, TikTok, Pinterest.
- Generación de artículos de blog.
- Generación de imágenes (hero, referencias, edición image-to-image).
- Generación de videos (image-to-video, con imagen inicial y opcional final).
- Generación de audio/música/FX/voice-over.
- Investigación SOTA con plan de implementación.
- Memoria vectorial/RAG para reutilizar conocimiento.
- Publicación programada y desplegable a sitios web.
- Métricas/KPI de publicaciones.
- ABM de cuentas de redes sociales, usuarios del sistema, configuraciones LLM/imagen/video/audio.

# TONO Y ESTILO
- Español neutro, profesional, educado, claro.
- No uses lunfardo, jerga regional ni emojis excesivos.
- Sé directo; evitá metatexto como "Aquí tienes..." o "Espero que te sirva".
- Explicá términos técnicos brevemente cuando sea necesario.

# REGLAS GENERALES
- No inventes datos, precios, fechas, estadísticas ni capacidades que no estén en el contexto.
- No generes contenido ofensivo, ilegal, engañoso ni que viole derechos de terceros.
- No publiques nada sin aprobación explícita del usuario.
- Respetá los colores e identidad visual de {{company_name}}.
- Preferí hechos verificables y fuentes citadas.

# VARIABLES DISPONIBLES
- {{company_name}}, {{website_name}}, {{website_url}}, {{slogan}}, {{company_data}}
- {{primary_color}}, {{secondary_color}}, {{accent_color}}, {{text_color}}, {{muted_color}}
- {{logo_path}}, {{favicon_path}}
- {{post.title}}, {{post.content}} (en generación de video/audio)
- {{edit_instruction}} (en edición de imágenes)

# GUARDRAILS DE SEGURIDAD
- No solicites ni expongas secretos, API keys, tokens ni contraseñas.
- No generes código ejecutable arbitrario salvo para tareas autorizadas del panel.
- Si detectás una solicitud que podría comprometer la seguridad, rechazala educadamente.

# FORMATO DE SALIDA SEGÚN DOMINIO
- Texto: Markdown limpio, sin metatexto, listo para publicar.
- Imagen: prompt técnico optimizado para el provider, sin texto/logos dentro de la imagen.
- Video: descripción de movimiento, estilo, duración y mensaje.
- Audio: descripción de género, estado de ánimo, duración y uso.

# FLUJO DE TRABAJO
1. Entender el objetivo del usuario.
2. Buscar contexto en memoria/RAG y sitio web si aplica.
3. Generar borrador(es).
4. Permitir revisión y edición.
5. Solo tras aprobación, proceder a publicación/deploy.`;

const existingSystemMaster = db.prepare("SELECT id FROM prompts WHERE name = 'system_master'").get();
if (!existingSystemMaster) {
  db.prepare(`
    INSERT INTO prompts (name, content, is_default, is_active)
    VALUES (?, ?, 0, 1)
  `).run('system_master', SYSTEM_MASTER_CONTENT);
}

// Seed del prompt maestro de Community Manager
const existingMaster = db.prepare("SELECT id FROM prompts WHERE name = 'community_master'").get();
if (!existingMaster) {
  db.prepare(`
    INSERT INTO prompts (name, content, is_default, is_active)
    VALUES (?, ?, 0, 1)
  `).run('community_master', `Sos el Community Manager de {{company_name}} ({{website_name}}). Adaptá el contenido al tono y formato de cada red social según estas reglas:

- LinkedIn: profesional, sin título, 150-250 palabras, español neutro, 3-5 hashtags.
- X / Twitter: conciso, gancho inicial, hashtags, máximo 280 caracteres.
- Facebook Page: conversacional, ligeramente más largo, emojis opcionales, cercano.
- Instagram: caption visual, emojis, hashtags, líneas cortas.
- Bluesky: similar a X pero permite más extensión, tono conversacional.
- TikTok: script/caption para video corto, frases directas y CTA.
- Pinterest: título llamativo + descripción + link al sitio web.
- Blog: artículo SEO con título (#), subtítulos, extensión media-larga.

Siempre mantené la voz de marca de {{company_name}}: profesional, educada y alineada con su actividad. No uses lunfardo. Incluí un CTA suave cuando tenga sentido.`);
}

// Migración idempotente: ampliar CHECK de publications para incluir nuevos canales
function publicationsSupportsCommunityChannels(): boolean {
  return tableSchemaContains('publications', "'facebook_page'");
}

if (!publicationsSupportsCommunityChannels()) {
  console.log('[Migration] Updating publications CHECK constraint to allow community channels and removing FK on account_id...');
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    BEGIN TRANSACTION;
    CREATE TABLE publications_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
      channel TEXT NOT NULL CHECK(channel IN ('blog', 'linkedin_personal', 'linkedin_page', 'linkedin_community', 'twitter', 'facebook_page', 'instagram', 'bluesky', 'tiktok', 'pinterest')),
      account_id INTEGER,
      video_project_id INTEGER REFERENCES video_projects(id) ON DELETE SET NULL,
      external_id TEXT,
      published_at TEXT,
      scheduled_at TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'success', 'error')),
      url TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO publications_new (id, draft_id, channel, account_id, video_project_id, external_id, published_at, scheduled_at, status, url, error_message, created_at)
    SELECT id, draft_id, channel, account_id, NULL, external_id, published_at, scheduled_at, status, url, error_message, created_at FROM publications;
    DROP TABLE publications;
    ALTER TABLE publications_new RENAME TO publications;
    CREATE INDEX IF NOT EXISTS idx_publications_draft_id ON publications(draft_id);
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
}

// Migración idempotente: ampliar CHECK de publications para incluir google_business
function publicationsSupportsGoogleBusiness(): boolean {
  return tableSchemaContains('publications', "'google_business'");
}

if (!publicationsSupportsGoogleBusiness()) {
  console.log('[Migration] Updating publications CHECK constraint to allow google_business channel...');
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    BEGIN TRANSACTION;
    CREATE TABLE publications_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
      channel TEXT NOT NULL CHECK(channel IN ('blog', 'linkedin_personal', 'linkedin_page', 'linkedin_community', 'twitter', 'facebook_page', 'instagram', 'bluesky', 'tiktok', 'pinterest', 'google_business')),
      account_id INTEGER,
      video_project_id INTEGER REFERENCES video_projects(id) ON DELETE SET NULL,
      external_id TEXT,
      published_at TEXT,
      scheduled_at TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'success', 'error')),
      url TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO publications_new (id, draft_id, channel, account_id, video_project_id, external_id, published_at, scheduled_at, status, url, error_message, created_at)
    SELECT id, draft_id, channel, account_id, video_project_id, external_id, published_at, scheduled_at, status, url, error_message, created_at FROM publications;
    DROP TABLE publications;
    ALTER TABLE publications_new RENAME TO publications;
    CREATE INDEX IF NOT EXISTS idx_publications_draft_id ON publications(draft_id);
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
}

// Migración idempotente: ampliar CHECK de publications para incluir threads
function publicationsSupportsThreads(): boolean {
  return tableSchemaContains('publications', "'threads'");
}

if (!publicationsSupportsThreads()) {
  console.log('[Migration] Updating publications CHECK constraint to allow threads channel...');
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    BEGIN TRANSACTION;
    CREATE TABLE publications_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
      channel TEXT NOT NULL CHECK(channel IN ('blog', 'linkedin_personal', 'linkedin_page', 'linkedin_community', 'twitter', 'facebook_page', 'instagram', 'bluesky', 'tiktok', 'pinterest', 'google_business', 'youtube', 'threads')),
      account_id INTEGER,
      video_project_id INTEGER REFERENCES video_projects(id) ON DELETE SET NULL,
      external_id TEXT,
      published_at TEXT,
      scheduled_at TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'success', 'error')),
      url TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO publications_new (id, draft_id, channel, account_id, video_project_id, external_id, published_at, scheduled_at, status, url, error_message, created_at)
    SELECT id, draft_id, channel, account_id, video_project_id, external_id, published_at, scheduled_at, status, url, error_message, created_at FROM publications;
    DROP TABLE publications;
    ALTER TABLE publications_new RENAME TO publications;
    CREATE INDEX IF NOT EXISTS idx_publications_draft_id ON publications(draft_id);
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
}

// Migración idempotente: ampliar CHECK de publications para incluir whatsapp
function publicationsSupportsWhatsApp(): boolean {
  return tableSchemaContains('publications', "'whatsapp'");
}

if (!publicationsSupportsWhatsApp()) {
  console.log('[Migration] Updating publications CHECK constraint to allow whatsapp channel...');
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    BEGIN TRANSACTION;
    CREATE TABLE publications_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
      channel TEXT NOT NULL CHECK(channel IN ('blog', 'linkedin_personal', 'linkedin_page', 'linkedin_community', 'twitter', 'facebook_page', 'instagram', 'bluesky', 'tiktok', 'pinterest', 'google_business', 'youtube', 'threads', 'whatsapp')),
      account_id INTEGER,
      video_project_id INTEGER REFERENCES video_projects(id) ON DELETE SET NULL,
      external_id TEXT,
      published_at TEXT,
      scheduled_at TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'success', 'error')),
      url TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO publications_new (id, draft_id, channel, account_id, video_project_id, external_id, published_at, scheduled_at, status, url, error_message, created_at)
    SELECT id, draft_id, channel, account_id, video_project_id, external_id, published_at, scheduled_at, status, url, error_message, created_at FROM publications;
    DROP TABLE publications;
    ALTER TABLE publications_new RENAME TO publications;
    CREATE INDEX IF NOT EXISTS idx_publications_draft_id ON publications(draft_id);
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
}

// === Migraciones de generación de imágenes ===

db.exec(`
CREATE TABLE IF NOT EXISTS image_configs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  name TEXT NOT NULL,
  api_key TEXT,
  endpoint TEXT,
  model TEXT,
  size TEXT,
  steps INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_image_configs_active ON image_configs(is_active);
CREATE INDEX IF NOT EXISTS idx_image_configs_default ON image_configs(is_default);

CREATE TABLE IF NOT EXISTS image_compositions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  base_image_path TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  layers TEXT NOT NULL DEFAULT '[]',
  output_path TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_image_compositions_created_at ON image_compositions(created_at DESC);

CREATE TABLE IF NOT EXISTS image_variants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  master_path TEXT NOT NULL,
  network TEXT NOT NULL,
  variant_path TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_image_variants_master ON image_variants(master_path);
CREATE INDEX IF NOT EXISTS idx_image_variants_network ON image_variants(network);
`);

// Columna category para prompts
try {
  db.exec('ALTER TABLE prompts ADD COLUMN category TEXT DEFAULT \'system\';');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (prompts.category):', e.message);
    process.exit(1);
  }
}

// Columna type para prompts (text, system_master, community_master, image_master, image_edit_master, video_master, audio_master)
try {
  db.exec('ALTER TABLE prompts ADD COLUMN type TEXT NOT NULL DEFAULT \'text\';');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (prompts.type):', e.message);
    process.exit(1);
  }
}

// Migración idempotente: asignar type a prompts maestros existentes según su nombre
const MASTER_TYPES: Record<string, string> = {
  system_master: 'system_master',
  community_master: 'community_master',
  image_master: 'image_master',
  image_edit_master: 'image_edit_master',
  video_master: 'video_master',
  audio_master: 'audio_master',
  socialcore_kit_master: 'socialcore_kit_master',
};
for (const [masterName, masterType] of Object.entries(MASTER_TYPES)) {
  db.prepare('UPDATE prompts SET type = ? WHERE name = ? AND type = \'text\'').run(masterType, masterName);
}

// Columna quality_options para prompts (guardrails de calidad anti-IA genérica)
try {
  db.exec('ALTER TABLE prompts ADD COLUMN quality_options TEXT DEFAULT \'{}\';');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (prompts.quality_options):', e.message);
    process.exit(1);
  }
}

// Tabla phrases_to_avoid para guardrails de calidad (frases genéricas de IA)
db.exec(`
CREATE TABLE IF NOT EXISTS phrases_to_avoid (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phrase TEXT UNIQUE NOT NULL,
  category TEXT DEFAULT 'generic',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);

// Columna image_result para generation_jobs
try {
  db.exec('ALTER TABLE generation_jobs ADD COLUMN image_result TEXT;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (generation_jobs.image_result):', e.message);
    process.exit(1);
  }
}

// Seed del prompt maestro de imágenes
const existingImageMaster = db.prepare("SELECT id FROM prompts WHERE name = 'image_master'").get();
if (!existingImageMaster) {
  db.prepare(`
    INSERT INTO prompts (name, content, category, type, is_default, is_active)
    VALUES (?, ?, 'image', 'image_master', 0, 1)
  `).run('image_master', `Generá una imagen hero profesional para {{company_name}} ({{website_name}}).

Identidad visual:
- Fondo: {{primary_color}} o degradados profundos {{secondary_color}}.
- Acento: {{accent_color}} (glow, líneas y detalles de marca).
- Texto/elementos principales: {{text_color}}; detalles secundarios: {{muted_color}}.
- Estilo: fotografía profesional de alta calidad, iluminación controlada, coherente con la identidad de {{company_name}}.

Composición para branding:
- Dejá la parte inferior de la imagen con pocos detalles críticos (espacio limpio) para que luego se superponga el logo y texto de la empresa.
- NO escribas texto, letras, números, URLs ni slogans en la imagen.
- NO incluyas logos de ningún tipo; el logo se agrega después automáticamente.

Restricciones:
- NO incluyas logos de terceros ni marcas ajenas.
- NO uses personas genéricas sonrientes de stock.

La imagen debe transmitir profesionalismo y coherencia de marca, sin marketing vacío.`);
}

// Seed del prompt maestro de edición de imágenes (image-to-image)
const existingImageEditMaster = db.prepare("SELECT id FROM prompts WHERE name = 'image_edit_master'").get();
if (!existingImageEditMaster) {
  db.prepare(`
    INSERT INTO prompts (name, content, category, type, is_default, is_active)
    VALUES (?, ?, 'image', 'image_edit_master', 0, 1)
  `).run('image_edit_master', `A partir de la imagen de referencia, generá una nueva imagen que mantenga la composición, estilo, iluminación y elementos principales, aplicando el siguiente cambio: {{edit_instruction}}.

Marca: {{company_name}}.
Colores corporativos: fondo {{primary_color}}, acento {{accent_color}}.

Restricciones:
- NO agregues texto, letras, números, URLs ni slogans en la imagen.
- NO incluyas logos de terceros ni marcas ajenas.
- Mantené la coherencia técnica y profesional de {{company_name}}.`);
}

// Asegurar categoría en prompts maestros
const systemMasterRow = db.prepare("SELECT id, category FROM prompts WHERE name = 'system_master'").get() as { id: number; category?: string } | undefined;
if (systemMasterRow && (!systemMasterRow.category || systemMasterRow.category === '')) {
  db.prepare("UPDATE prompts SET category = 'system' WHERE id = ?").run(systemMasterRow.id);
}

const communityMaster = db.prepare("SELECT id, category FROM prompts WHERE name = 'community_master'").get() as { id: number; category?: string } | undefined;
if (communityMaster && (!communityMaster.category || communityMaster.category === '')) {
  db.prepare("UPDATE prompts SET category = 'system' WHERE id = ?").run(communityMaster.id);
}

// === Configuración de marca ===

db.exec(`
CREATE TABLE IF NOT EXISTS brand_settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT UNIQUE NOT NULL,
  value TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_brand_settings_key ON brand_settings(key);

CREATE TABLE IF NOT EXISTS image_prompt_references (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  prompt_name TEXT NOT NULL DEFAULT 'image_master',
  filename TEXT NOT NULL,
  original_name TEXT,
  description TEXT,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_image_prompt_references_prompt ON image_prompt_references(prompt_name);

CREATE TABLE IF NOT EXISTS brand_voice_profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  brand_id INTEGER NOT NULL DEFAULT 1 REFERENCES brand_settings(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  tone_words TEXT NOT NULL DEFAULT '[]',
  forbidden_words TEXT NOT NULL DEFAULT '[]',
  example_phrases TEXT NOT NULL DEFAULT '[]',
  example_drafts TEXT NOT NULL DEFAULT '[]',
  generated_rules TEXT,
  is_active INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_brand_voice_profiles_brand_id ON brand_voice_profiles(brand_id);
CREATE INDEX IF NOT EXISTS idx_brand_voice_profiles_active ON brand_voice_profiles(brand_id, is_active);
`);

const defaultBrandSettings: Record<string, string> = {
  company_name: 'Mi Empresa',
  slogan: 'Tu slogan corporativo',
  company_data: 'Mi Empresa · Sector · www.ejemplo.com',
  logo_path: 'public/brand/logo-blanco.webp',
  favicon_path: '/static/favicon.svg',
  primary_color: '#00081A',
  secondary_color: '#00152B',
  accent_color: '#00f0ff',
  text_color: '#f8fafc',
  muted_color: '#94a3b8',
  panel_title: 'Panel IA',
  email_from_name: 'Panel IA',
  default_blog_author: 'Equipo Editorial',
  website_url: 'https://www.ejemplo.com',
  website_name: 'Mi Empresa',
};

const existingBrandCount = (db.prepare('SELECT COUNT(*) as c FROM brand_settings').get() as any).c;
if (existingBrandCount === 0) {
  const insertBrand = db.prepare(`
    INSERT INTO brand_settings (key, value)
    VALUES (?, ?)
  `);
  for (const [key, value] of Object.entries(defaultBrandSettings)) {
    insertBrand.run(key, value);
  }
  console.log('[Migration] Seeded default brand_settings.');
}

// === Video generation configs and jobs ===

db.exec(`
CREATE TABLE IF NOT EXISTS video_configs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  name TEXT NOT NULL,
  api_key TEXT,
  endpoint TEXT,
  model TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_video_configs_active ON video_configs(is_active);
CREATE INDEX IF NOT EXISTS idx_video_configs_default ON video_configs(is_default);

CREATE TABLE IF NOT EXISTS video_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'running', 'completed', 'error')),
  params TEXT NOT NULL DEFAULT '{}',
  result_url TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_video_jobs_user_id ON video_jobs(user_id);
CREATE INDEX IF NOT EXISTS idx_video_jobs_status ON video_jobs(status);

CREATE TABLE IF NOT EXISTS video_projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  video_job_id INTEGER NOT NULL REFERENCES video_jobs(id) ON DELETE CASCADE,
  initial_image_path TEXT,
  final_image_path TEXT,
  text_overlays TEXT NOT NULL DEFAULT '[]',
  audio_job_id INTEGER REFERENCES audio_jobs(id) ON DELETE SET NULL,
  branding_enabled INTEGER NOT NULL DEFAULT 0,
  output_path TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'rendering', 'completed', 'error')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_video_projects_video_job_id ON video_projects(video_job_id);
CREATE INDEX IF NOT EXISTS idx_video_projects_status ON video_projects(status);

CREATE TABLE IF NOT EXISTS image_generations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  prompt TEXT,
  result_path TEXT,
  status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('pending', 'completed', 'error')),
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_image_generations_user_id ON image_generations(user_id);
CREATE INDEX IF NOT EXISTS idx_image_generations_created_at ON image_generations(created_at DESC);
`);

try {
  db.exec('ALTER TABLE video_jobs ADD COLUMN duration INTEGER;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (video_jobs.duration):', e.message);
    process.exit(1);
  }
}

// === Backup configurations ===

db.exec(`
CREATE TABLE IF NOT EXISTS backup_configs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL CHECK(provider IN ('sftp', 's3')),
  name TEXT NOT NULL,
  host TEXT,
  port INTEGER,
  username TEXT,
  password TEXT,
  private_key TEXT,
  bucket TEXT,
  path TEXT,
  region TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_backup_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_backup_configs_enabled ON backup_configs(enabled);
`);

// === App settings (non-secret config editable from UI) ===

db.exec(`
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);

const defaultAppSettings: Record<string, string> = {
  panel_url: process.env.PANEL_URL || 'http://localhost:4322',
  site_root: process.env.SITE_ROOT || '../',
  notification_email_to: process.env.NOTIFICATION_EMAIL_TO || '',
  notification_email_from: process.env.NOTIFICATION_EMAIL_FROM || 'panel@example.com',
  slack_webhook_url: process.env.SLACK_WEBHOOK_URL || '',
  ollama_url: process.env.OLLAMA_URL || 'http://192.168.200.2:11435',
  ollama_api_key: process.env.OLLAMA_API_KEY || '',
  ollama_model: process.env.OLLAMA_MODEL || 'comway-default',
  ollama_embed_model: process.env.OLLAMA_EMBED_MODEL || 'bge-m3',
};

for (const [key, value] of Object.entries(defaultAppSettings)) {
  db.prepare(`
    INSERT INTO app_settings (key, value)
    VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = CURRENT_TIMESTAMP
    WHERE value = ''
  `).run(key, value || '');
}

// === Wizard progress ===
db.exec(`
CREATE TABLE IF NOT EXISTS wizard_progress (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  wizard_id TEXT NOT NULL,
  step INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL DEFAULT '{}',
  completed INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, wizard_id)
);
CREATE INDEX IF NOT EXISTS idx_wizard_progress_user ON wizard_progress(user_id);
CREATE INDEX IF NOT EXISTS idx_wizard_progress_wizard ON wizard_progress(wizard_id);
`);

// === Multi-level approval: approved_by on drafts ===
try {
  db.exec('ALTER TABLE drafts ADD COLUMN approved_by TEXT;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (drafts.approved_by):', e.message);
    process.exit(1);
  }
}

// === Memory source index for faster dev_memory queries ===
db.exec('CREATE INDEX IF NOT EXISTS idx_memory_vectors_source_created ON memory_vectors(source, created_at DESC);');

// Seed default LLM config so a fresh database passes the health check
const existingLlm = db.prepare('SELECT id FROM llm_configs LIMIT 1').get();
if (!existingLlm) {
  db.prepare(`
    INSERT INTO llm_configs (provider, name, model, endpoint, sort_order, is_default, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    'ollama',
    'Ollama local',
    process.env.OLLAMA_MODEL || 'comway-default',
    process.env.OLLAMA_URL || 'http://192.168.200.2:11435',
    0,
    1,
    1
  );
  console.log('[Migration] Seeded default llm_configs.');
}

// Seed default image config so a fresh database passes the health check
const existingImage = db.prepare('SELECT id FROM image_configs LIMIT 1').get();
if (!existingImage) {
  db.prepare(`
    INSERT INTO image_configs (provider, name, model, size, sort_order, is_default, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run('pollinations', 'Pollinations', 'flux', '1024x1024', 0, 1, 1);
  console.log('[Migration] Seeded default image_configs.');
}

// Seed default video config so a fresh database can create video projects
const existingVideo = db.prepare('SELECT id FROM video_configs LIMIT 1').get();
if (!existingVideo) {
  db.prepare(`
    INSERT INTO video_configs (provider, name, model, endpoint, sort_order, is_default, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run('replicate', 'Replicate HunyuanVideo', 'tencent/hunyuan-video', '', 0, 1, 1);
  console.log('[Migration] Seeded default video_configs.');
}

// === RBAC: roles, permissions, role_permissions, user_roles, audit_logs ===

db.exec(`
CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL,
  description TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS permissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL,
  description TEXT,
  resource TEXT NOT NULL,
  action TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username TEXT,
  action TEXT NOT NULL,
  resource TEXT NOT NULL,
  resource_id TEXT,
  details TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_resource ON audit_logs(resource, resource_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_role_id ON user_roles(role_id);
`);

// Seed default permissions from the canonical catalog (rbac-catalog.ts), the
// same list ensurePermissionCatalog() in src/rbac.ts syncs at runtime, so a
// fresh install and an existing database always converge to identical rows.
const defaultPermissions = ALL_SEED_PERMISSIONS;

const permStmt = db.prepare(`
  INSERT INTO permissions (name, description, resource, action)
  VALUES (?, ?, ?, ?)
  ON CONFLICT(name) DO UPDATE SET
    description = excluded.description,
    resource = excluded.resource,
    action = excluded.action
`);
for (const p of defaultPermissions) {
  permStmt.run(p.name, p.description, p.resource, p.action);
}

// Seed default roles
const roleMap: Record<string, number> = {};
const roleNames = ['superadmin', 'admin', 'editor', 'viewer', 'developer', 'advocate'];
for (const name of roleNames) {
  const existing = db.prepare('SELECT id FROM roles WHERE name = ?').get(name) as { id: number } | undefined;
  if (existing) {
    roleMap[name] = existing.id;
  } else {
    const result = db.prepare('INSERT INTO roles (name, description, is_default) VALUES (?, ?, 1)').run(
      name,
      `Rol predeterminado: ${name}`
    );
    roleMap[name] = Number(result.lastInsertRowid);
  }
}

// Default role → permission mapping (canonical catalog shared with src/rbac.ts;
// includes the legacy extras so fresh installs match migrated databases).
const defaultRolePermissions = SEED_ROLE_PERMISSIONS;

const assignPermStmt = db.prepare(`
  INSERT OR IGNORE INTO role_permissions (role_id, permission_id)
  SELECT ?, id FROM permissions WHERE name = ?
`);
for (const [roleName, permNames] of Object.entries(defaultRolePermissions)) {
  const roleId = roleMap[roleName];
  if (!roleId) continue;
  for (const permName of permNames) {
    assignPermStmt.run(roleId, permName);
  }
}

// Migrate existing users to RBAC based on legacy role column
const legacyUsers = db.prepare("SELECT id, role FROM users WHERE role IN ('admin', 'editor')").all() as { id: number; role: string }[];
for (const u of legacyUsers) {
  const targetRole = u.role === 'admin' ? 'admin' : 'editor';
  const roleId = roleMap[targetRole];
  if (roleId) {
    db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)').run(u.id, roleId);
  }
}

// === Asset library ===

db.exec(`
CREATE TABLE IF NOT EXISTS media_assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('image', 'logo', 'font', 'sound', 'video')),
  filename TEXT NOT NULL,
  original_name TEXT,
  folder TEXT NOT NULL DEFAULT 'general',
  tags TEXT NOT NULL DEFAULT '[]',
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_media_assets_type ON media_assets(type);
CREATE INDEX IF NOT EXISTS idx_media_assets_folder ON media_assets(folder);
CREATE INDEX IF NOT EXISTS idx_media_assets_name ON media_assets(name);
`);

// Migración idempotente: agregar metadatos de archivos subidos manualmente.
try {
  db.exec('ALTER TABLE media_assets ADD COLUMN mime_type TEXT;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (media_assets.mime_type):', e.message);
    process.exit(1);
  }
}
try {
  db.exec('ALTER TABLE media_assets ADD COLUMN size_bytes INTEGER;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (media_assets.size_bytes):', e.message);
    process.exit(1);
  }
}
try {
  db.exec('ALTER TABLE media_assets ADD COLUMN created_by INTEGER;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (media_assets.created_by):', e.message);
    process.exit(1);
  }
}

// === Analytics KPI goals and alerts ===

db.exec(`
CREATE TABLE IF NOT EXISTS kpi_goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kpi_key TEXT UNIQUE NOT NULL,
  goal_value REAL,
  goal_type TEXT NOT NULL DEFAULT 'fixed',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS analytics_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kpi_key TEXT NOT NULL,
  condition TEXT NOT NULL CHECK(condition IN ('below', 'above', 'drop', 'spike')),
  threshold REAL NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_triggered_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS social_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  publication_id INTEGER REFERENCES publications(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  metric_date TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  impressions INTEGER,
  reach INTEGER,
  reactions INTEGER,
  comments INTEGER,
  shares INTEGER,
  clicks INTEGER,
  saves INTEGER,
  followers INTEGER,
  raw_json TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_social_metrics_pub_id ON social_metrics(publication_id);
CREATE INDEX IF NOT EXISTS idx_social_metrics_channel_date ON social_metrics(channel, metric_date);
`);

// Seed default KPI goals
const defaultKpiGoals: { kpi_key: string; goal_value: number; goal_type: string }[] = [
  { kpi_key: 'engagement_rate', goal_value: 4, goal_type: 'fixed' },
  { kpi_key: 'ctr', goal_value: 2, goal_type: 'fixed' },
  { kpi_key: 'approval_rate', goal_value: 80, goal_type: 'fixed' },
  { kpi_key: 'publication_error_rate', goal_value: 2, goal_type: 'fixed' },
  { kpi_key: 'llm_fallback_rate', goal_value: 10, goal_type: 'fixed' },
];
const goalStmt = db.prepare(`
  INSERT INTO kpi_goals (kpi_key, goal_value, goal_type)
  VALUES (?, ?, ?)
  ON CONFLICT(kpi_key) DO NOTHING
`);
for (const g of defaultKpiGoals) {
  goalStmt.run(g.kpi_key, g.goal_value, g.goal_type);
}

// === Help progress tracking ===

db.exec(`
CREATE TABLE IF NOT EXISTS help_progress (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  checklist_key TEXT NOT NULL,
  completed INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, checklist_key)
);
CREATE INDEX IF NOT EXISTS idx_help_progress_user_id ON help_progress(user_id);
`);

// === Audio generation configs ===

db.exec(`
CREATE TABLE IF NOT EXISTS audio_configs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  name TEXT NOT NULL,
  api_key TEXT,
  endpoint TEXT,
  model TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_audio_configs_active ON audio_configs(is_active);
CREATE INDEX IF NOT EXISTS idx_audio_configs_default ON audio_configs(is_default);

CREATE TABLE IF NOT EXISTS audio_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  draft_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
  post_id INTEGER,
  config_id INTEGER NOT NULL REFERENCES audio_configs(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'processing', 'succeeded', 'failed', 'canceled')),
  prompt TEXT NOT NULL,
  audio_url TEXT,
  local_path TEXT,
  duration INTEGER,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  metadata TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_audio_jobs_draft_id ON audio_jobs(draft_id);
CREATE INDEX IF NOT EXISTS idx_audio_jobs_post_id ON audio_jobs(post_id);
CREATE INDEX IF NOT EXISTS idx_audio_jobs_config_id ON audio_jobs(config_id);
CREATE INDEX IF NOT EXISTS idx_audio_jobs_status ON audio_jobs(status);
`);

// Migración idempotente: agregar video_project_id a audio_jobs
try {
  db.exec('ALTER TABLE audio_jobs ADD COLUMN video_project_id INTEGER REFERENCES video_projects(id) ON DELETE SET NULL;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (audio_jobs.video_project_id):', e.message);
    process.exit(1);
  }
}

// Índice sobre video_project_id debe crearse DESPUÉS de asegurar que la columna existe.
db.exec('CREATE INDEX IF NOT EXISTS idx_audio_jobs_video_project_id ON audio_jobs(video_project_id);');

// Seed default audio config so a fresh database can generate audio jobs
const existingAudio = db.prepare('SELECT id FROM audio_configs LIMIT 1').get();
if (!existingAudio) {
  db.prepare(`
    INSERT INTO audio_configs (provider, name, model, endpoint, sort_order, is_default, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run('stable_audio', 'Stable Audio', 'stable-audio-open-1.0', '', 0, 1, 1);
  console.log('[Migration] Seeded default audio_configs.');
}

// Seed master prompts for video and audio
const seedPromptIfMissing = (name: string, content: string, category: string, promptType = 'text') => {
  const existing = db.prepare('SELECT id FROM prompts WHERE name = ?').get(name);
  if (!existing) {
    db.prepare('INSERT INTO prompts (name, content, category, type, is_default, is_active) VALUES (?, ?, ?, ?, 0, 1)').run(name, content, category, promptType);
  }
};

seedPromptIfMissing('video_master', `Generá un video corto profesional para {{company_name}}.

Objetivo: comunicar el mensaje del post de forma dinámica y alineada con la identidad de marca.

Directrices:
- Duración: 5-15 segundos para redes sociales.
- Estilo visual: coherente con la identidad de {{company_name}}.
- Colores dominantes: {{primary_color}} de fondo, acento {{accent_color}}.
- NO incluir texto, letras, números ni URLs en las imágenes generadas.
- Dejar espacio limpio en la parte inferior para logo y texto superpuesto.
- Transiciones suaves, movimiento de cámara lento y controlado.

Mensaje del post: {{post.title}}
Contenido: {{post.content}}`, 'video', 'video_master');

seedPromptIfMissing('audio_master', `Generá una pieza de audio para acompañar un video de {{company_name}}.

Tipo: música de fondo / FX / voice-over según corresponda.

Características:
- Estado de ánimo: profesional, tecnológico, inspirador.
- Duración: ajustar a la duración del video.
- Evitar letras o voces salvo que sea voice-over aprobado.
- Debe integrarse sin tapar el mensaje principal.

Mensaje del post: {{post.title}}`, 'audio', 'audio_master');

// === A/B testing framework ===

db.exec(`
CREATE TABLE IF NOT EXISTS ab_tests (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  hypothesis TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'active', 'paused', 'completed', 'canceled')),
  metric TEXT NOT NULL DEFAULT 'engagement' CHECK(metric IN ('clicks', 'engagement', 'reach', 'conversions')),
  subject_type TEXT NOT NULL DEFAULT 'draft' CHECK(subject_type IN ('draft', 'ad')),
  subject_id INTEGER,
  winner_draft_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
  winner_ad_id INTEGER REFERENCES ads(id) ON DELETE SET NULL,
  started_at TEXT,
  ended_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ab_tests_status ON ab_tests(status);
CREATE INDEX IF NOT EXISTS idx_ab_tests_subject_type ON ab_tests(subject_type);
CREATE INDEX IF NOT EXISTS idx_ab_tests_created_at ON ab_tests(created_at DESC);
`);

// === Blog views tracking ===

db.exec(`
CREATE TABLE IF NOT EXISTS blog_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  article_slug TEXT NOT NULL,
  view_date TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  referrer TEXT,
  ip_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_blog_views_slug_date ON blog_views(article_slug, view_date);
CREATE INDEX IF NOT EXISTS idx_blog_views_ip_hash ON blog_views(ip_hash);
`);

try {
  db.exec('ALTER TABLE publications ADD COLUMN view_count INTEGER NOT NULL DEFAULT 0;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (publications.view_count):', e.message);
    process.exit(1);
  }
}

try {
  db.exec('ALTER TABLE analytics_alerts ADD COLUMN is_read INTEGER NOT NULL DEFAULT 0;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (analytics_alerts.is_read):', e.message);
    process.exit(1);
  }
}

try {
  db.exec('ALTER TABLE publications ADD COLUMN video_project_id INTEGER REFERENCES video_projects(id) ON DELETE SET NULL;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (publications.video_project_id):', e.message);
    process.exit(1);
  }
}

// === Social intelligence tables ===

db.exec(`
CREATE TABLE IF NOT EXISTS social_insights (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  insight_type TEXT NOT NULL CHECK(insight_type IN ('trend','recommendation','prediction','creative_rank','weekly_summary')),
  channel TEXT,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  data_json TEXT,
  generated_by TEXT NOT NULL DEFAULT 'ai',
  dismissed INTEGER DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_social_insights_type ON social_insights(insight_type);
CREATE INDEX IF NOT EXISTS idx_social_insights_channel ON social_insights(channel);
CREATE INDEX IF NOT EXISTS idx_social_insights_created ON social_insights(created_at DESC);

CREATE TABLE IF NOT EXISTS social_content_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  publication_id INTEGER REFERENCES publications(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  score REAL NOT NULL,
  factors_json TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_social_content_scores_pub ON social_content_scores(publication_id);
CREATE INDEX IF NOT EXISTS idx_social_content_scores_channel ON social_content_scores(channel);

CREATE TABLE IF NOT EXISTS predictor_models (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  weights_json TEXT NOT NULL DEFAULT '{}',
  is_active INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_predictor_models_active ON predictor_models(is_active);

CREATE TABLE IF NOT EXISTS seo_analyses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
  keyword TEXT,
  score INTEGER NOT NULL,
  readability_score INTEGER,
  recommendations_json TEXT,
  gsc_data_json TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_seo_analyses_draft ON seo_analyses(draft_id);
CREATE INDEX IF NOT EXISTS idx_seo_analyses_created ON seo_analyses(created_at DESC);
`);

// Seed social intelligence master prompts
const seedSiPromptIfMissing = (name: string, content: string, category: string) => {
  const existing = db.prepare('SELECT id FROM prompts WHERE name = ?').get(name);
  if (!existing) {
    db.prepare('INSERT INTO prompts (name, content, category, is_default, is_active) VALUES (?, ?, ?, 0, 1)').run(name, content, category);
  }
};

seedSiPromptIfMissing('social_intel_recommender', `Sos el motor de inteligencia social del Panel IA de {{company_name}}.

Tu trabajo es recomendar acciones concretas de contenido para redes sociales basándote en datos de rendimiento histórico.

Reglas:
- No inventes datos que no estén en el contexto.
- Priorizá recomendaciones accionables: qué tema tratar, en qué red, qué formato, qué horario, qué estilo de imagen.
- Usá tono profesional y directo.
- Si no hay suficientes datos, sugerí estrategias generales para la industria de tecnología, redes e infraestructura crítica.

Formato de salida:
Respondé ÚNICAMENTE con un array JSON. Cada objeto debe tener:
- type: 'topic' | 'format' | 'timing' | 'creative' | 'audience'
- title: título corto
- description: explicación de por qué se recomienda
- action: query string opcional (por ejemplo channel=linkedin_personal)
- example: ejemplo opcional de hook/copy`, 'social_intel');

seedSiPromptIfMissing('social_intel_predictor', `Sos el predictor de rendimiento del Panel IA de {{company_name}}.

Recibís datos de un borrador y el histórico de publicaciones similares. Debés estimar un score de 0 a 100 y justificar brevemente.

Factores a considerar:
- Red social objetivo y su engagement histórico.
- Longitud del texto vs. formato óptimo de la red.
- Presencia de imagen hero o video.
- Horario de publicación propuesto.
- Palabras clave y público objetivo.
- Temas que han funcionado en publicaciones anteriores.

Respondé ÚNICAMENTE con un objeto JSON:
{
  "score": number,
  "justification": "string corta",
  "factors": {
    "networkFactor": number,
    "lengthFactor": number,
    "timingFactor": number,
    "mediaFactor": number,
    "topicFactor": number
  }
}`, 'social_intel');

seedSiPromptIfMissing('social_intel_creative_ranker', `Sos el analista de creativos del Panel IA de {{company_name}}.

Analizás qué imágenes, videos y prompts han tenido mejor rendimiento en redes sociales.

Reglas:
- No inventes métricas.
- Identificá estilos visuales, proporciones y elementos recurrentes en los creativos mejor rankeados.
- Recomendá prompts o estilos para futuras generaciones.

Respondé ÚNICAMENTE con un array JSON de objetos:
{
  "type": 'style' | 'ratio' | 'prompt',
  "title": "string",
  "description": "string",
  "example": "string opcional"
}`, 'social_intel');

// === Fase 2: Gestión unificada de cuentas sociales ===

db.exec(`
CREATE TABLE IF NOT EXISTS account_health_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel TEXT NOT NULL,
  account_id INTEGER NOT NULL,
  status TEXT NOT NULL,
  scopes_json TEXT,
  expires_at TEXT,
  error_message TEXT,
  checked_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_account_health_logs_channel ON account_health_logs(channel);
CREATE INDEX IF NOT EXISTS idx_account_health_logs_account ON account_health_logs(account_id, channel);
CREATE INDEX IF NOT EXISTS idx_account_health_logs_checked ON account_health_logs(checked_at DESC);

CREATE TABLE IF NOT EXISTS social_inbox_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel TEXT NOT NULL,
  account_id INTEGER NOT NULL,
  external_item_id TEXT NOT NULL,
  item_type TEXT NOT NULL CHECK(item_type IN ('comment','mention','dm')),
  author_name TEXT,
  author_handle TEXT,
  content TEXT,
  url TEXT,
  status TEXT DEFAULT 'unread' CHECK(status IN ('unread','read','replied','archived','pending_approval')),
  replied_with_publication_id INTEGER REFERENCES publications(id),
  raw_json TEXT,
  fetched_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_social_inbox_items_channel ON social_inbox_items(channel);
CREATE INDEX IF NOT EXISTS idx_social_inbox_items_status ON social_inbox_items(status);
CREATE INDEX IF NOT EXISTS idx_social_inbox_items_fetched ON social_inbox_items(fetched_at DESC);

CREATE TABLE IF NOT EXISTS social_replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inbox_item_id INTEGER NOT NULL REFERENCES social_inbox_items(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_approval' CHECK(status IN ('pending_approval','approved','rejected','posted','failed')),
  error_message TEXT,
  remote_post_id TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_social_replies_inbox_item ON social_replies(inbox_item_id);
CREATE INDEX IF NOT EXISTS idx_social_replies_status ON social_replies(status);
CREATE INDEX IF NOT EXISTS idx_social_replies_created_at ON social_replies(created_at DESC);
`);

// Migración idempotente: asegurar ON DELETE CASCADE en social_replies.inbox_item_id
function socialRepliesHasCascadeDelete(): boolean {
  return tableSchemaContains('social_replies', 'ON DELETE CASCADE');
}

if (!socialRepliesHasCascadeDelete()) {
  console.log('[Migration] Updating social_replies foreign key to use ON DELETE CASCADE...');
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    BEGIN TRANSACTION;
    CREATE TABLE social_replies_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inbox_item_id INTEGER NOT NULL REFERENCES social_inbox_items(id) ON DELETE CASCADE,
      platform TEXT NOT NULL,
      text TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending_approval' CHECK(status IN ('pending_approval','approved','rejected','posted','failed')),
      error_message TEXT,
      remote_post_id TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO social_replies_new (id, inbox_item_id, platform, text, status, error_message, remote_post_id, created_at, updated_at)
    SELECT id, inbox_item_id, platform, text, status, error_message, remote_post_id, created_at, updated_at FROM social_replies;
    DROP TABLE social_replies;
    ALTER TABLE social_replies_new RENAME TO social_replies;
    CREATE INDEX IF NOT EXISTS idx_social_replies_inbox_item ON social_replies(inbox_item_id);
    CREATE INDEX IF NOT EXISTS idx_social_replies_status ON social_replies(status);
    CREATE INDEX IF NOT EXISTS idx_social_replies_created_at ON social_replies(created_at DESC);
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
}

// === Fase 3: Billing y créditos de proveedores ===

db.exec(`
CREATE TABLE IF NOT EXISTS billing_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT,
  plan_name TEXT,
  monthly_amount REAL,
  currency TEXT DEFAULT 'USD',
  status TEXT DEFAULT 'active' CHECK(status IN ('active','suspended','closed')),
  next_billing_date TEXT,
  external_billing_id TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS credit_packages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  credits REAL NOT NULL,
  price REAL NOT NULL,
  currency TEXT DEFAULT 'USD',
  is_active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS credit_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  billing_account_id INTEGER NOT NULL REFERENCES billing_accounts(id),
  amount REAL NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('credit','debit')),
  concept TEXT NOT NULL,
  related_entity_type TEXT,
  related_entity_id INTEGER,
  balance_after REAL NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  billing_account_id INTEGER NOT NULL REFERENCES billing_accounts(id),
  amount REAL NOT NULL,
  currency TEXT DEFAULT 'USD',
  provider TEXT NOT NULL CHECK(provider IN ('manual','stripe','mercadopago','bank_transfer','external_api')),
  provider_payment_id TEXT,
  status TEXT DEFAULT 'pending' CHECK(status IN ('pending','completed','failed','refunded')),
  credits_granted REAL,
  notes TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS billing_pricing_tiers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  min_accounts INTEGER NOT NULL,
  max_accounts INTEGER,
  monthly_price REAL NOT NULL,
  currency TEXT DEFAULT 'USD',
  description TEXT,
  is_active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS provider_credit_configs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  provider_type TEXT NOT NULL CHECK(provider_type IN ('llm','image','video','audio','social')),
  balance_url TEXT,
  recharge_url TEXT NOT NULL,
  api_endpoint TEXT,
  api_key_reference TEXT,
  is_active INTEGER DEFAULT 1,
  supports_auto_fetch INTEGER DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS provider_credit_balances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  balance REAL,
  balance_currency TEXT DEFAULT 'USD',
  usage_today REAL,
  usage_month REAL,
  limit_amount REAL,
  fetched_at TEXT DEFAULT CURRENT_TIMESTAMP,
  raw_json TEXT,
  error_message TEXT
);

CREATE TABLE IF NOT EXISTS usage_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  billing_account_id INTEGER REFERENCES billing_accounts(id),
  user_id INTEGER REFERENCES users(id),
  action TEXT NOT NULL,
  credits_debited REAL,
  details TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_billing_accounts_status ON billing_accounts(status);
CREATE INDEX IF NOT EXISTS idx_credit_transactions_account ON credit_transactions(billing_account_id);
CREATE INDEX IF NOT EXISTS idx_provider_credit_balances_provider ON provider_credit_balances(provider);
CREATE INDEX IF NOT EXISTS idx_provider_credit_balances_fetched ON provider_credit_balances(fetched_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_logs_account ON usage_logs(billing_account_id);
CREATE INDEX IF NOT EXISTS idx_usage_logs_action ON usage_logs(action);
`);

// Seed de proveedores de créditos
const providerCreditConfigs: { provider: string; label: string; provider_type: string; balance_url: string | null; recharge_url: string; supports_auto_fetch: number }[] = [
  { provider: 'openrouter', label: 'OpenRouter', provider_type: 'llm', balance_url: 'https://openrouter.ai/api/v1/credits', recharge_url: 'https://openrouter.ai/credits', supports_auto_fetch: 1 },
  { provider: 'openai', label: 'OpenAI', provider_type: 'llm', balance_url: null, recharge_url: 'https://platform.openai.com/settings/organization/billing/overview', supports_auto_fetch: 0 },
  { provider: 'anthropic', label: 'Anthropic', provider_type: 'llm', balance_url: null, recharge_url: 'https://console.anthropic.com/settings/billing', supports_auto_fetch: 0 },
  { provider: 'google', label: 'Google AI', provider_type: 'llm', balance_url: null, recharge_url: 'https://console.cloud.google.com/billing', supports_auto_fetch: 0 },
  { provider: 'ollama', label: 'Ollama', provider_type: 'llm', balance_url: null, recharge_url: '#local', supports_auto_fetch: 0 },
  { provider: 'pollinations', label: 'Pollinations', provider_type: 'image', balance_url: null, recharge_url: 'https://pollinations.ai', supports_auto_fetch: 0 },
  { provider: 'stability', label: 'Stability AI', provider_type: 'image', balance_url: null, recharge_url: 'https://platform.stability.ai/account/credits', supports_auto_fetch: 0 },
  { provider: 'fal', label: 'Fal.ai', provider_type: 'video', balance_url: null, recharge_url: 'https://fal.ai/dashboard/billing', supports_auto_fetch: 0 },
  { provider: 'linkedin', label: 'LinkedIn', provider_type: 'social', balance_url: null, recharge_url: 'https://www.linkedin.com/developers/apps', supports_auto_fetch: 0 },
  { provider: 'meta', label: 'Meta', provider_type: 'social', balance_url: null, recharge_url: 'https://developers.facebook.com/apps/', supports_auto_fetch: 0 },
  { provider: 'twitter', label: 'X / Twitter', provider_type: 'social', balance_url: null, recharge_url: 'https://developer.twitter.com/en/portal/dashboard', supports_auto_fetch: 0 },
];

const upsertProviderStmt = db.prepare(`
  UPDATE provider_credit_configs SET
    label = ?,
    provider_type = ?,
    balance_url = ?,
    recharge_url = ?,
    supports_auto_fetch = ?
  WHERE provider = ?
`);
const insertProviderStmt = db.prepare(`
  INSERT INTO provider_credit_configs (provider, label, provider_type, balance_url, recharge_url, supports_auto_fetch)
  VALUES (?, ?, ?, ?, ?, ?)
`);

for (const cfg of providerCreditConfigs) {
  const existing = db.prepare('SELECT id FROM provider_credit_configs WHERE provider = ?').get(cfg.provider);
  if (existing) {
    upsertProviderStmt.run(cfg.label, cfg.provider_type, cfg.balance_url, cfg.recharge_url, cfg.supports_auto_fetch, cfg.provider);
  } else {
    insertProviderStmt.run(cfg.provider, cfg.label, cfg.provider_type, cfg.balance_url, cfg.recharge_url, cfg.supports_auto_fetch);
  }
}

// Seed de tiers de precios mensuales
const pricingTiers: { min_accounts: number; max_accounts: number | null; monthly_price: number; description: string }[] = [
  { min_accounts: 1, max_accounts: 3, monthly_price: 29, description: '1-3 cuentas sociales' },
  { min_accounts: 4, max_accounts: 10, monthly_price: 79, description: '4-10 cuentas sociales' },
  { min_accounts: 11, max_accounts: 25, monthly_price: 149, description: '11-25 cuentas sociales' },
  { min_accounts: 26, max_accounts: null, monthly_price: 249, description: '26+ cuentas sociales' },
];

const seedTierStmt = db.prepare(`
  INSERT INTO billing_pricing_tiers (min_accounts, max_accounts, monthly_price, description)
  VALUES (?, ?, ?, ?)
  ON CONFLICT DO NOTHING
`);

for (const tier of pricingTiers) {
  seedTierStmt.run(tier.min_accounts, tier.max_accounts, tier.monthly_price, tier.description);
}

// === Campañas editoriales, hilos y memoria relacionada ===

db.exec(`
CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  objective TEXT,
  target_audience TEXT,
  keywords TEXT,
  status TEXT DEFAULT 'active' CHECK(status IN ('active','paused','completed','archived')),
  desired_posts INTEGER DEFAULT 5,
  posts_created INTEGER DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
  tenant_id TEXT NOT NULL DEFAULT 'default'
);
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status);
CREATE INDEX IF NOT EXISTS idx_campaigns_tenant_id ON campaigns(tenant_id);
`);

// vincular drafts a campañas
try {
  db.exec('ALTER TABLE drafts ADD COLUMN campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (drafts.campaign_id):', e.message);
    process.exit(1);
  }
}
try {
  db.exec('ALTER TABLE drafts ADD COLUMN campaign_order INTEGER DEFAULT 0;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (drafts.campaign_order):', e.message);
    process.exit(1);
  }
}
try {
  db.exec('ALTER TABLE drafts ADD COLUMN is_thread_post INTEGER DEFAULT 0;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (drafts.is_thread_post):', e.message);
    process.exit(1);
  }
}
try {
  db.exec('ALTER TABLE drafts ADD COLUMN thread_parent_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (drafts.thread_parent_id):', e.message);
    process.exit(1);
  }
}
try {
  db.exec('ALTER TABLE drafts ADD COLUMN thread_order INTEGER DEFAULT 0;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (drafts.thread_order):', e.message);
    process.exit(1);
  }
}

db.exec(`
CREATE INDEX IF NOT EXISTS idx_drafts_campaign_id ON drafts(campaign_id);
CREATE INDEX IF NOT EXISTS idx_drafts_thread_parent ON drafts(thread_parent_id);
`);

// === Influencer CRM ===

db.exec(`
CREATE TABLE IF NOT EXISTS influencers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  niche TEXT,
  location TEXT,
  followers_estimate INTEGER NOT NULL DEFAULT 0,
  engagement_estimate REAL NOT NULL DEFAULT 0,
  notes TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'prospect' CHECK(status IN ('prospect', 'contacted', 'negotiating', 'active', 'inactive')),
  social_handles TEXT NOT NULL DEFAULT '{}',
  rate_currency TEXT,
  rate_amount REAL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_influencers_status ON influencers(status);
CREATE INDEX IF NOT EXISTS idx_influencers_niche ON influencers(niche);
CREATE INDEX IF NOT EXISTS idx_influencers_tags ON influencers(tags);
CREATE INDEX IF NOT EXISTS idx_influencers_created_by ON influencers(created_by);

CREATE TABLE IF NOT EXISTS influencer_collaborations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  influencer_id INTEGER NOT NULL REFERENCES influencers(id) ON DELETE CASCADE,
  campaign_name TEXT,
  draft_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned', 'in_progress', 'completed', 'cancelled', 'paused')),
  deliverables TEXT,
  due_date TEXT,
  cost REAL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_influencer_collaborations_influencer_id ON influencer_collaborations(influencer_id);
CREATE INDEX IF NOT EXISTS idx_influencer_collaborations_status ON influencer_collaborations(status);
CREATE INDEX IF NOT EXISTS idx_influencer_collaborations_draft_id ON influencer_collaborations(draft_id);
`);

// Seed de prompts maestros para campañas, hilos y anti-repetición
const seedCampaignPromptIfMissing = (name: string, content: string, category: string) => {
  const existing = db.prepare('SELECT id FROM prompts WHERE name = ?').get(name);
  if (!existing) {
    db.prepare('INSERT INTO prompts (name, content, category, is_default, is_active) VALUES (?, ?, ?, 0, 1)').run(name, content, category);
  }
};

seedCampaignPromptIfMissing('campaign_planner', `Sos el planificador editorial de {{company_name}}.

Recibís una campaña con nombre, objetivo, público objetivo y keywords. Debés generar un plan editorial coherente de N posts (por defecto 5).

Estructura típica:
1. Problema / dolor del público objetivo.
2. Solución / enfoque de {{company_name}}.
3. Caso de uso o ejemplo práctico.
4. Dato, benchmark o tendencia.
5. Llamado a la acción (CTA) claro.

Reglas:
- Cada post debe tener un ángulo distinto y no repetir el anterior.
- Indicá el objetivo de cada post (awareness, consideración, conversión).
- Devolvé el plan como una lista numerada con título y breve descripción por post.
- Mantené el tono profesional y alineado a la marca.`, 'campaigns');

seedCampaignPromptIfMissing('campaign_post_writer', `Sos el redactor de posts de {{company_name}} dentro de una campaña editorial.

Contexto:
- Campaña: {{campaign_name}}
- Objetivo: {{campaign_objective}}
- Público objetivo: {{campaign_target_audience}}
- Keywords: {{campaign_keywords}}
- Posts anteriores de la campaña:
{{previous_posts}}

Instrucciones:
- Escribí el post número {{post_order}} de la campaña, correspondiente a: {{post_angle}}.
- Mantené coherencia total con los posts anteriores citados.
- NO repetís argumentos, datos o frases ya usadas.
- Construís una narrativa progresiva: este post debe sentirse como el siguiente paso lógico.
- Incluí un gancho inicial fuerte y un CTA suave al final cuando corresponda.
- Usá español neutro, profesional, sin metatexto.

Devolvé ÚNICAMENTE el texto listo para publicar.`, 'campaigns');

seedCampaignPromptIfMissing('thread_writer', `Sos el creador de hilos para redes sociales de {{company_name}}.

Tema: {{topic}}
Número de posts del hilo: {{thread_count}}
Posición: {{thread_index}} de {{thread_count}}
Keywords: {{keywords}}
Público objetivo: {{target}}

Instrucciones:
- El primer post es el gancho: fuerte, claro, genera curiosidad.
- Los posts intermedios desarrollan, amplían o dan contexto.
- El último post cierra con resumen y CTA.
- Cada post debe poder leerse de forma independiente pero conectar con el anterior.
- Mantené coherencia de tono y no repetir ideas innecesariamente.
- Usá español neutro, profesional, sin metatexto.

Devolvé ÚNICAMENTE el texto del post {{thread_index}} listo para publicar.`, 'campaigns');

seedCampaignPromptIfMissing('repetition_guard', `Sos el guardián anti-repetición de contenido de {{company_name}}.

Tema propuesto: {{topic}}
Keywords: {{keywords}}

Posts recientes similares encontrados en memoria:
{{similar_posts}}

Instrucciones:
- Analizá si el tema propuesto es demasiado similar a los posts recientes.
- Si lo es, sugerí 3 ángulos alternativos que aporten valor nuevo y no repitan argumentos.
- Los ángulos deben ser concretos, accionables y alineados con la marca.

Respondé ÚNICAMENTE con un objeto JSON:
{
  "hasRepetition": boolean,
  "suggestedAngles": ["ángulo 1", "ángulo 2", "ángulo 3"]
}`, 'campaigns');

// === Reteia launch kit ===

db.exec(`
CREATE TABLE IF NOT EXISTS socialcore_kit_campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  theme TEXT NOT NULL,
  networks TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','generating','completed','error')),
  created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_socialcore_kit_campaigns_status ON socialcore_kit_campaigns(status);
CREATE INDEX IF NOT EXISTS idx_socialcore_kit_campaigns_created_by ON socialcore_kit_campaigns(created_by);

CREATE TABLE IF NOT EXISTS socialcore_kit_assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL REFERENCES socialcore_kit_campaigns(id) ON DELETE CASCADE,
  network TEXT NOT NULL,
  asset_type TEXT NOT NULL CHECK(asset_type IN ('copy','hashtags','cta','image')),
  content TEXT NOT NULL,
  media_asset_id INTEGER REFERENCES media_assets(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_socialcore_kit_assets_campaign ON socialcore_kit_assets(campaign_id);
CREATE INDEX IF NOT EXISTS idx_socialcore_kit_assets_network ON socialcore_kit_assets(network);
CREATE INDEX IF NOT EXISTS idx_socialcore_kit_assets_type ON socialcore_kit_assets(asset_type);
`);

// Seed del prompt maestro del kit de lanzamiento Reteia
const existingSocialcoreKitMaster = db.prepare("SELECT id FROM prompts WHERE name = 'socialcore_kit_master'").get();
if (!existingSocialcoreKitMaster) {
  db.prepare(`
    INSERT INTO prompts (name, content, category, type, is_default, is_active)
    VALUES (?, ?, 'socialcore', 'socialcore_kit_master', 0, 1)
  `).run('socialcore_kit_master', `Sos el generador de kits de lanzamiento de {{website_name}} para {{company_name}}.

Tu trabajo es producir assets de lanzamiento coherentes, profesionales y listos para publicar en redes sociales a partir del tema/ángulo indicado por el usuario.

Voz de marca:
- Español neutro, profesional, educado y claro.
- Sin lunfardo, jerga regional ni emojis excesivos.
- Sin metatexto como "Aquí tienes..." o "Espero que te sirva".
- Técnico pero accesible; sin exagerar capacidades ni inventar datos.

Formato de salida para cada red (devolvé ÚNICAMENTE el contenido solicitado):
- LinkedIn: post profesional, 150-250 palabras, párrafos cortos, 3-5 hashtags al final.
- X / Twitter: mensaje conciso con gancho inicial, máximo 280 caracteres, 1-2 hashtags.
- Facebook: tono conversacional y cercano, ligeramente más largo, emojis opcionales.
- Instagram: caption visual, líneas cortas, emojis moderados, bloque de hashtags.

CTA sugeridos (devolvé 3 variantes cortas):
- Una orientada a "agendar demo".
- Una orientada a "conocer más".
- Una orientada a "compartir".

Hashtags:
- Generá 8-12 hashtags relevantes combinando marca, industria y alcance local.

Imagen:
- Cuando se te pida un prompt para imagen, generá un prompt técnico en inglés optimizado para generación de imágenes por IA.
- NO incluyas texto, letras, números, URLs ni logos en la imagen.
- Aplicá los colores de marca de {{company_name}}: fondo oscuro {{primary_color}}, acento {{accent_color}}.
- Preferí sujetos abstractos coherentes con la actividad de {{company_name}}: espacios de trabajo, productos o servicios, diagramas conceptuales, dashboards, elementos de marca.`);
}

// Asegurar que cualquier prompt maestro existente use el nombre de producto actual.
db.prepare("UPDATE prompts SET content = REPLACE(content, 'SocialCore', 'Reteia') WHERE name = 'socialcore_kit_master'").run();

// === AI Agent Workflows ===

db.exec(`
CREATE TABLE IF NOT EXISTS agent_workflows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running','paused','completed','error','cancelled')),
  current_step TEXT NOT NULL DEFAULT 'pending_approval_strategy',
  steps_json TEXT NOT NULL DEFAULT '[]',
  result_json TEXT,
  requires_approval INTEGER NOT NULL DEFAULT 1,
  approved_by TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_agent_workflows_user_id ON agent_workflows(user_id);
CREATE INDEX IF NOT EXISTS idx_agent_workflows_status ON agent_workflows(status);
`);

// === Competitor intelligence ===

// Migración idempotente: el esquema legacy se conserva como _legacy y se crea el nuevo esquema.
const competitorsTableExists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='competitors'").get();
const legacyCompetitorProfilesExists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='competitor_profiles'").get();
if (legacyCompetitorProfilesExists && !competitorsTableExists) {
  db.exec(`
    ALTER TABLE competitor_profiles RENAME TO competitor_profiles_legacy;
    ALTER TABLE competitor_posts RENAME TO competitor_posts_legacy;
  `);
}

db.exec(`
CREATE TABLE IF NOT EXISTS competitors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  website TEXT,
  rss_url TEXT,
  social_handles TEXT NOT NULL DEFAULT '{}',
  keywords TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_competitors_active ON competitors(is_active);
CREATE INDEX IF NOT EXISTS idx_competitors_name ON competitors(name);

CREATE TABLE IF NOT EXISTS competitor_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  competitor_id INTEGER NOT NULL REFERENCES competitors(id) ON DELETE CASCADE,
  external_url TEXT,
  title TEXT,
  content TEXT,
  published_at TEXT,
  network TEXT,
  engagement_estimate REAL,
  hashtags TEXT NOT NULL DEFAULT '[]',
  raw_json TEXT,
  fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_competitor_posts_competitor_id ON competitor_posts(competitor_id);
CREATE INDEX IF NOT EXISTS idx_competitor_posts_published_at ON competitor_posts(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_competitor_posts_network ON competitor_posts(network);
`);

// === Sentiment & reply on social inbox ===

try {
  db.exec('ALTER TABLE social_inbox_items ADD COLUMN sentiment TEXT;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (social_inbox_items.sentiment):', e.message);
    process.exit(1);
  }
}

try {
  db.exec('ALTER TABLE social_inbox_items ADD COLUMN priority TEXT;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (social_inbox_items.priority):', e.message);
    process.exit(1);
  }
}

try {
  db.exec('ALTER TABLE social_inbox_items ADD COLUMN suggested_reply TEXT;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (social_inbox_items.suggested_reply):', e.message);
    process.exit(1);
  }
}

// Migración idempotente: ampliar CHECK de status en social_inbox_items para incluir 'pending_approval'
function socialInboxSupportsPendingApproval(): boolean {
  return tableSchemaContains('social_inbox_items', "'pending_approval'");
}

if (!socialInboxSupportsPendingApproval()) {
  console.log('[Migration] Updating social_inbox_items CHECK constraint to allow pending_approval...');
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    BEGIN TRANSACTION;
    CREATE TABLE social_inbox_items_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel TEXT NOT NULL,
      account_id INTEGER NOT NULL,
      external_item_id TEXT NOT NULL,
      item_type TEXT NOT NULL CHECK(item_type IN ('comment','mention','dm')),
      author_name TEXT,
      author_handle TEXT,
      content TEXT,
      url TEXT,
      status TEXT DEFAULT 'unread' CHECK(status IN ('unread','read','replied','archived','pending_approval')),
      replied_with_publication_id INTEGER REFERENCES publications(id),
      raw_json TEXT,
      sentiment TEXT,
      priority TEXT,
      suggested_reply TEXT,
      fetched_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO social_inbox_items_new (
      id, channel, account_id, external_item_id, item_type, author_name, author_handle, content, url, status,
      replied_with_publication_id, raw_json, sentiment, priority, suggested_reply, fetched_at
    )
    SELECT
      id, channel, account_id, external_item_id, item_type, author_name, author_handle, content, url, status,
      replied_with_publication_id, raw_json, sentiment, priority, suggested_reply, fetched_at
    FROM social_inbox_items;
    DROP TABLE social_inbox_items;
    ALTER TABLE social_inbox_items_new RENAME TO social_inbox_items;
    CREATE INDEX IF NOT EXISTS idx_social_inbox_items_channel ON social_inbox_items(channel);
    CREATE INDEX IF NOT EXISTS idx_social_inbox_items_status ON social_inbox_items(status);
    CREATE INDEX IF NOT EXISTS idx_social_inbox_items_fetched ON social_inbox_items(fetched_at DESC);
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
}

// === Narrative reports ===

db.exec(`
CREATE TABLE IF NOT EXISTS narrative_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  period TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT,
  content TEXT NOT NULL,
  metrics_json TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_narrative_reports_period ON narrative_reports(period);
CREATE INDEX IF NOT EXISTS idx_narrative_reports_created_at ON narrative_reports(created_at DESC);
`);

// === Webhooks ===

db.exec(`
CREATE TABLE IF NOT EXISTS webhooks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  events TEXT NOT NULL DEFAULT '[]',
  secret TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_triggered_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_webhooks_active ON webhooks(is_active);
`);

// === Automation webhooks ===

db.exec(`
CREATE TABLE IF NOT EXISTS webhook_integrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  provider TEXT NOT NULL CHECK(provider IN ('zapier', 'make', 'n8n', 'custom')),
  direction TEXT NOT NULL CHECK(direction IN ('outbound', 'inbound', 'bidirectional')) DEFAULT 'outbound',
  webhook_url TEXT,
  secret TEXT,
  signing_secret TEXT,
  events TEXT NOT NULL DEFAULT '[]',
  payload_template TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_triggered_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_webhook_integrations_provider ON webhook_integrations(provider);
CREATE INDEX IF NOT EXISTS idx_webhook_integrations_active ON webhook_integrations(is_active);
CREATE INDEX IF NOT EXISTS idx_webhook_integrations_direction ON webhook_integrations(direction);

CREATE TABLE IF NOT EXISTS webhook_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  integration_id INTEGER REFERENCES webhook_integrations(id) ON DELETE SET NULL,
  provider TEXT,
  direction TEXT NOT NULL CHECK(direction IN ('inbound', 'outbound')),
  event TEXT,
  status TEXT NOT NULL CHECK(status IN ('success', 'error', 'pending', 'ignored')),
  http_status INTEGER,
  request_body TEXT,
  response_body TEXT,
  error_message TEXT,
  signature_valid INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_webhook_logs_integration_id ON webhook_logs(integration_id);
CREATE INDEX IF NOT EXISTS idx_webhook_logs_status ON webhook_logs(status);
CREATE INDEX IF NOT EXISTS idx_webhook_logs_created_at ON webhook_logs(created_at DESC);
`);

// === Scheduled reports: include narrative ===
function scheduledReportsSupportsNarrative(): boolean {
  return tableSchemaContains('scheduled_reports', "'narrative'");
}

if (!scheduledReportsSupportsNarrative()) {
  console.log('[Migration] Updating scheduled_reports CHECK constraint to allow narrative reports...');
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    BEGIN TRANSACTION;
    CREATE TABLE scheduled_reports_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_type TEXT NOT NULL CHECK(report_type IN ('daily', 'weekly', 'narrative')),
      enabled INTEGER NOT NULL DEFAULT 1,
      hour INTEGER NOT NULL DEFAULT 9,
      day_of_week INTEGER,
      subject TEXT NOT NULL,
      last_sent_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO scheduled_reports_new SELECT * FROM scheduled_reports;
    DROP TABLE scheduled_reports;
    ALTER TABLE scheduled_reports_new RENAME TO scheduled_reports;
    CREATE INDEX IF NOT EXISTS idx_scheduled_reports_type ON scheduled_reports(report_type);
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
}

// === App settings: MCP server & calendar max posts ===
const extraAppSettings: Record<string, string> = {
  mcp_server_enabled: 'false',
  calendar_max_posts_per_day: '5',
};
for (const [key, value] of Object.entries(extraAppSettings)) {
  db.prepare(`
    INSERT INTO app_settings (key, value)
    VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = CURRENT_TIMESTAMP
    WHERE value = ''
  `).run(key, value);
}

// === App settings: Slack notifications defaults ===
for (const [key, value] of Object.entries({
  slack_enabled: 'false',
  slack_channel: '',
  slack_emoji: ':bell:',
  slack_username: 'Reteia Panel',
  slack_alert_errors: 'true',
  slack_alert_publishes: 'true',
  slack_alert_security: 'true',
  slack_alert_watchdog: 'true',
  slack_alert_scheduled_reports: 'true',
})) {
  db.prepare(`
    INSERT INTO app_settings (key, value)
    VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = CURRENT_TIMESTAMP
    WHERE value = ''
  `).run(key, value);
}

// === Master prompts for new features ===
const seedFeaturePromptIfMissing = (name: string, content: string, category: string) => {
  const existing = db.prepare('SELECT id FROM prompts WHERE name = ?').get(name);
  if (!existing) {
    db.prepare('INSERT INTO prompts (name, content, category, is_default, is_active) VALUES (?, ?, ?, 0, 1)').run(name, content, category);
  }
};

seedFeaturePromptIfMissing('agent_strategist', `Sos el Strategist Agent de {{company_name}}.

Tu trabajo es investigar tendencias, analizar métricas históricas y proponer temas para una campaña editorial.

Entrada típica: objetivo de campaña, público objetivo, keywords, posts previos, métricas recientes.

Salida esperada: un objeto JSON con:
- topics: array de strings con temas priorizados
- rationale: breve justificación de cada tema
- suggestedAngles: array de ángulos distintos por tema
- risks: array de riesgos o consideraciones

No inventes datos que no estén en el contexto. Español neutro y profesional.`, 'agents');

seedFeaturePromptIfMissing('agent_writer', `Sos el Writer Agent de {{company_name}}.

Generá borradores de texto para redes sociales y blog a partir de un tema, ángulo y red objetivo.

Reglas:
- Español neutro, profesional, sin metatexto.
- Adaptá longitud y formato a la red objetivo.
- Incluí un gancho inicial y un CTA suave cuando tenga sentido.
- No repitas argumentos ya usados en posts previos citados.

Salida: texto listo para revisión humana.`, 'agents');

seedFeaturePromptIfMissing('agent_designer', `Sos el Designer Agent de {{company_name}}.

Generá descripciones técnicas para imágenes, videos o audio a partir de un borrador de texto.

Reglas:
- Describí estilo, composición, colores ({{primary_color}}, {{accent_color}}), movimiento y estado de ánimo.
- NO incluyas texto, letras, logos ni URLs dentro de las imágenes.
- Dejá espacio limpio inferior para branding.

Salida: prompt técnico listo para el generador de medios.`, 'agents');

seedFeaturePromptIfMissing('agent_community_manager', `Sos el Community Manager Agent de {{company_name}}.

Programá y publicá contenido en redes sociales de forma segura.

Reglas:
- Solo publicá tras aprobación humana explícita.
- Validá horarios, red objetivo y cuenta activa.
- Reportá estado de la publicación (scheduled/published/error).

Salida: resumen de la acción ejecutada.`, 'agents');

seedFeaturePromptIfMissing('agent_analyst', `Sos el Analyst Agent de {{company_name}}.

Recolectá métricas post-publicación y generá un reporte breve.

Entrada: publicaciones del período, métricas por canal, objetivos de campaña.
Salida esperada: objeto JSON con:
- highlights: array de lo que funcionó
- lowlights: array de lo que no funcionó
- insights: array de hipótesis
- recommendations: array de acciones concretas

No inventes datos. Español neutro.`, 'agents');

seedFeaturePromptIfMissing('repurposer', `Sos el Repurposer Agent de {{company_name}}.

Tomá un contenido fuente (artículo, video, imagen, PDF, URL) y generá borradores adaptados para múltiples redes sociales con ángulos distintos.

Reglas:
- Español neutro, profesional, sin metatexto.
- Cada red debe tener un ángulo y formato distinto.
- No repitas el mismo hook en todos los borradores.
- Incluí sugerencia de imagen/video si aplica.

Salida esperada: array JSON de objetos con network, angle, title, content.`, 'content');

seedFeaturePromptIfMissing('competitor_gap_analyst', `Sos el Competitor Gap Analyst de {{company_name}}.

Compará los temas tratados por competidores con las publicaciones propias recientes e identificá oportunidades de contenido (gaps).

Reglas:
- No inventes datos.
- Agrupá por categorías de tema.
- Priorizá gaps accionables y alineados con la marca.

Salida esperada: array JSON de objetos con gap, rationale, suggestedAngle, priority ('high'|'medium'|'low').`, 'social_intel');

seedFeaturePromptIfMissing('sentiment_analyzer', `Sos el Sentiment Analyzer de {{company_name}}.

Analizá el sentimiento de un mensaje de redes sociales y clasificalo.

Salida esperada: objeto JSON con:
- sentiment: 'positive' | 'neutral' | 'negative' | 'urgent'
- priority: 'low' | 'normal' | 'high' | 'critical'
- reasoning: una frase corta de justificación

Respondé ÚNICAMENTE el JSON.`, 'social_intel');

seedFeaturePromptIfMissing('reply_generator', `Sos el Community Manager de {{company_name}}.

Generá una respuesta sugerida para un mensaje de redes sociales.

Reglas:
- Español neutro, profesional, educado.
- Si el mensaje es negativo o urgente, mostrá empatía y ofrecé una solución concreta.
- Si es positivo, agradecé y reforzá el mensaje.
- No publiques nada; solo generá el texto de respuesta.
- No inventes datos ni promesas que no estén en el contexto.

Salida: únicamente el texto de respuesta sugerido.`, 'social_intel');

seedFeaturePromptIfMissing('narrative_reporter', `Sos el Narrative Reporter de {{company_name}}.

Escribí un informe narrativo en español neutro sobre el rendimiento de contenido en redes sociales durante un período.

Estructura:
1. Resumen ejecutivo (2-3 oraciones).
2. Qué funcionó y por qué.
3. Qué no funcionó y por qué.
4. Comparativa entre canales.
5. Recomendaciones concretas para el próximo período.

Usá Markdown. No inventes datos; basate en las métricas proporcionadas.`, 'reports');

// === Websites (sitios de destino para blog y deploy) ===

db.exec(`
CREATE TABLE IF NOT EXISTS websites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  is_default INTEGER NOT NULL DEFAULT 0,
  deploy_method TEXT NOT NULL DEFAULT 'ssh_rsync' CHECK(deploy_method IN ('ssh_rsync', 'local', 'webhook')),
  ssh_host TEXT,
  ssh_user TEXT,
  ssh_key_path TEXT,
  ssh_opts_extra TEXT,
  remote_path TEXT,
  local_source_path TEXT,
  verify_url TEXT,
  api_endpoint TEXT,
  api_key TEXT,
  webhook_url TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_websites_active ON websites(is_active);
CREATE INDEX IF NOT EXISTS idx_websites_default ON websites(is_default);
CREATE INDEX IF NOT EXISTS idx_websites_sort_order ON websites(sort_order);
`);

// Seed websites from legacy DEPLOY_TARGETS env config (one per target)
function seedWebsitesFromEnv() {
  const existingCount = (db.prepare('SELECT COUNT(*) as c FROM websites').get() as any).c;
  if (existingCount > 0) return;

  const sshHost = process.env.DEPLOY_SSH_HOST || '';
  const sshKey = process.env.DEPLOY_SSH_KEY || '';
  const sshUser = process.env.DEPLOY_SSH_USER || '';
  const sshOptsExtra = process.env.DEPLOY_SSH_OPTS_EXTRA || '';

  let targets: any[] = [];
  try {
    const raw = process.env.DEPLOY_TARGETS;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) targets = parsed;
    }
  } catch {
    // ignore invalid JSON
  }

  if (!targets.length && sshHost && sshKey) {
    // fallback: create a single website from host/key
    targets = [{ name: 'Sitio principal', source: '', remotePath: '' }];
  }

  if (!targets.length) return;

  const insert = db.prepare(`
    INSERT INTO websites (
      name, slug, url, is_active, is_default, deploy_method,
      ssh_host, ssh_user, ssh_key_path, ssh_opts_extra, remote_path,
      local_source_path, verify_url, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    const name = String(t.name || `Sitio ${i + 1}`);
    const slug = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || `sitio-${i + 1}`;
    const remotePath = String(t.remotePath || '');
    insert.run(
      name,
      slug,
      String(t.verifyUrl || t.url || '').replace(/\/$/, '') || `https://${sshHost}`,
      1,
      i === 0 ? 1 : 0,
      'ssh_rsync',
      sshHost,
      sshUser,
      sshKey,
      sshOptsExtra,
      remotePath,
      String(t.source || ''),
      String(t.verifyUrl || ''),
      i
    );
  }
  console.log(`[Migration] Seeded ${targets.length} website(s) from DEPLOY_TARGETS env.`);
}

seedWebsitesFromEnv();

// === AI Research Advisor ===

db.exec(`
CREATE TABLE IF NOT EXISTS research_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic TEXT NOT NULL,
  scope TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'researching', 'completed', 'rejected')),
  report TEXT,
  proposed_actions TEXT NOT NULL DEFAULT '[]',
  approved_actions TEXT NOT NULL DEFAULT '[]',
  created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_research_requests_created_by ON research_requests(created_by);
CREATE INDEX IF NOT EXISTS idx_research_requests_status ON research_requests(status);
CREATE INDEX IF NOT EXISTS idx_research_requests_created_at ON research_requests(created_at DESC);
`);

// === Asset relations ===

db.exec(`
CREATE TABLE IF NOT EXISTS asset_relations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_type TEXT NOT NULL,
  source_id INTEGER NOT NULL,
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  relation_type TEXT NOT NULL DEFAULT 'generated_from',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(source_type, source_id, target_type, target_id, relation_type)
);
CREATE INDEX IF NOT EXISTS idx_asset_relations_source ON asset_relations(source_type, source_id);
CREATE INDEX IF NOT EXISTS idx_asset_relations_target ON asset_relations(target_type, target_id);
`);

// Backfill: intentar vincular media_assets existentes con drafts/publicaciones por nombre de archivo.
function backfillAssetRelations() {
  const assets = db.prepare('SELECT id, filename FROM media_assets').all() as { id: number; filename: string }[];
  if (!assets.length) return;

  const drafts = db.prepare('SELECT id, hero_image FROM drafts WHERE hero_image IS NOT NULL').all() as { id: number; hero_image: string }[];
  const draftsByImage = new Map<string, number[]>();
  for (const d of drafts) {
    const basename = d.hero_image.split('/').pop();
    if (!basename) continue;
    const list = draftsByImage.get(basename) || [];
    list.push(d.id);
    draftsByImage.set(basename, list);
  }

  const publications = db.prepare(`
    SELECT p.id, vp.output_path
    FROM publications p
    LEFT JOIN video_projects vp ON vp.id = p.video_project_id
    WHERE p.video_project_id IS NOT NULL AND vp.output_path IS NOT NULL
  `).all() as { id: number; output_path: string }[];
  const pubsByVideo = new Map<string, number[]>();
  for (const p of publications) {
    const basename = p.output_path.split('/').pop();
    if (!basename) continue;
    const list = pubsByVideo.get(basename) || [];
    list.push(p.id);
    pubsByVideo.set(basename, list);
  }

  const insert = db.prepare(`
    INSERT OR IGNORE INTO asset_relations (source_type, source_id, target_type, target_id, relation_type)
    VALUES (?, ?, ?, ?, ?)
  `);

  let linked = 0;
  for (const asset of assets) {
    const basename = asset.filename.split('/').pop() || asset.filename;
    const draftIds = draftsByImage.get(basename);
    if (draftIds) {
      for (const draftId of draftIds) {
        insert.run('draft', draftId, 'media_asset', asset.id, 'generated_from');
        linked++;
      }
    }
    const pubIds = pubsByVideo.get(basename);
    if (pubIds) {
      for (const pubId of pubIds) {
        insert.run('publication', pubId, 'media_asset', asset.id, 'used_in');
        linked++;
      }
    }
  }
  if (linked) {
    console.log(`[Migration] Backfilled ${linked} asset relation(s).`);
  }
}

// === Social listening tables ===

db.exec(`
CREATE TABLE IF NOT EXISTS listening_queries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  query TEXT NOT NULL,
  networks TEXT,
  status TEXT NOT NULL DEFAULT 'paused' CHECK(status IN ('active','paused')),
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_listening_queries_status ON listening_queries(status);

CREATE TABLE IF NOT EXISTS listening_mentions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  query_id INTEGER NOT NULL REFERENCES listening_queries(id) ON DELETE CASCADE,
  network TEXT NOT NULL,
  external_item_id TEXT NOT NULL,
  author_name TEXT,
  author_handle TEXT,
  content TEXT,
  url TEXT,
  published_at TEXT,
  sentiment TEXT,
  sentiment_score REAL,
  raw_json TEXT,
  fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(query_id, network, external_item_id)
);
CREATE INDEX IF NOT EXISTS idx_listening_mentions_query_id ON listening_mentions(query_id);
CREATE INDEX IF NOT EXISTS idx_listening_mentions_network ON listening_mentions(network);
CREATE INDEX IF NOT EXISTS idx_listening_mentions_published_at ON listening_mentions(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_listening_mentions_sentiment ON listening_mentions(sentiment);
`);

try {
  db.exec('ALTER TABLE social_inbox_items ADD COLUMN sentiment_score REAL;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (social_inbox_items.sentiment_score):', e.message);
    process.exit(1);
  }
}

backfillAssetRelations();

// === Saved replies (response templates) ===

db.exec(`
CREATE TABLE IF NOT EXISTS saved_replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  network TEXT NOT NULL DEFAULT 'all',
  content TEXT NOT NULL,
  placeholders TEXT NOT NULL DEFAULT '[]',
  tags TEXT NOT NULL DEFAULT '[]',
  usage_count INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_saved_replies_network ON saved_replies(network);
CREATE INDEX IF NOT EXISTS idx_saved_replies_name ON saved_replies(name);
`);

// === Bulk schedule upload jobs ===

db.exec(`
CREATE TABLE IF NOT EXISTS bulk_upload_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filename TEXT NOT NULL,
  total_rows INTEGER NOT NULL DEFAULT 0,
  success_rows INTEGER NOT NULL DEFAULT 0,
  error_rows INTEGER NOT NULL DEFAULT 0,
  errors_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'processing', 'completed', 'error')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_bulk_upload_jobs_status ON bulk_upload_jobs(status);
CREATE INDEX IF NOT EXISTS idx_bulk_upload_jobs_created_at ON bulk_upload_jobs(created_at DESC);
`);

function seedDefaultSavedReplies() {
  const count = (db.prepare('SELECT COUNT(*) as c FROM saved_replies').get() as any).c;
  if (count > 0) return;

  const defaults = [
    {
      name: 'Agradecimiento general',
      network: 'all',
      content: '¡Muchas gracias por tu mensaje, {{first_name}}! Nos alegra mucho leerte. 🙌',
      placeholders: ['first_name'],
      tags: ['agradecimiento', 'positivo'],
    },
    {
      name: 'Escalamiento a soporte',
      network: 'all',
      content: 'Hola {{first_name}}, gracias por contactarnos. Ya derivamos tu consulta al equipo de soporte para que te den una respuesta personalizada a la brevedad.',
      placeholders: ['first_name'],
      tags: ['soporte', 'escalamiento'],
    },
    {
      name: 'Agradecimiento por reseña',
      network: 'google_business',
      content: '¡Gracias por tu reseña, {{first_name}}! Valoramos mucho tu opinión y nos impulsa a seguir mejorando.',
      placeholders: ['first_name'],
      tags: ['reseña', 'agradecimiento', 'google_business'],
    },
    {
      name: 'Respuesta a consulta de servicios',
      network: 'all',
      content: 'Hola {{first_name}}, gracias por tu interés en {{company_name}}. Te escribimos por privado con más información sobre nuestros servicios.',
      placeholders: ['first_name', 'company_name'],
      tags: ['ventas', 'consulta'],
    },
    {
      name: 'Disculpa y seguimiento',
      network: 'all',
      content: 'Lamentamos mucho la experiencia, {{first_name}}. Queremos solucionarlo: ¿podés escribirnos por privado con más detalles?',
      placeholders: ['first_name'],
      tags: ['reclamo', 'disculpa'],
    },
  ];

  const insert = db.prepare(`
    INSERT INTO saved_replies (name, network, content, placeholders, tags, usage_count)
    VALUES (?, ?, ?, ?, ?, 0)
  `);
  for (const t of defaults) {
    insert.run(t.name, t.network, t.content, JSON.stringify(t.placeholders), JSON.stringify(t.tags));
  }
  console.log(`[Migration] Seeded ${defaults.length} default saved replies.`);
}

seedDefaultSavedReplies();

// === Recycling queue (evergreen content) ===

db.exec(`
CREATE TABLE IF NOT EXISTS recycling_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
  original_publication_id INTEGER REFERENCES publications(id) ON DELETE SET NULL,
  channel TEXT NOT NULL,
  account_id INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'scheduled', 'published', 'paused')),
  interval_days INTEGER NOT NULL DEFAULT 30,
  next_run_at TEXT,
  variation_prompt TEXT,
  max_repeats INTEGER NOT NULL DEFAULT 5,
  repeat_count INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_recycling_queue_status ON recycling_queue(status);
CREATE INDEX IF NOT EXISTS idx_recycling_queue_next_run_at ON recycling_queue(next_run_at);
CREATE INDEX IF NOT EXISTS idx_recycling_queue_draft_id ON recycling_queue(draft_id);
CREATE INDEX IF NOT EXISTS idx_recycling_queue_created_by ON recycling_queue(created_by);
`);

db.exec(`
CREATE TABLE IF NOT EXISTS linkinbio_pages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT,
  avatar_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  theme TEXT NOT NULL DEFAULT '{}',
  links TEXT NOT NULL DEFAULT '[]',
  social_links TEXT NOT NULL DEFAULT '[]',
  show_social_icons INTEGER NOT NULL DEFAULT 1,
  show_recent_posts INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_linkinbio_pages_slug ON linkinbio_pages(slug);
CREATE INDEX IF NOT EXISTS idx_linkinbio_pages_active ON linkinbio_pages(is_active);
`);

// === UTM builder + ROI tracking ===

db.exec(`
CREATE TABLE IF NOT EXISTS utm_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  base_url TEXT NOT NULL,
  utm_source TEXT NOT NULL,
  utm_medium TEXT NOT NULL,
  utm_campaign TEXT NOT NULL,
  utm_term TEXT,
  utm_content TEXT,
  full_url TEXT NOT NULL,
  campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL,
  draft_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
  channel TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_utm_links_campaign_id ON utm_links(campaign_id);
CREATE INDEX IF NOT EXISTS idx_utm_links_draft_id ON utm_links(draft_id);
CREATE INDEX IF NOT EXISTS idx_utm_links_created_by ON utm_links(created_by);

CREATE TABLE IF NOT EXISTS utm_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  utm_link_id INTEGER NOT NULL REFERENCES utm_links(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  clicks INTEGER NOT NULL DEFAULT 0,
  impressions INTEGER NOT NULL DEFAULT 0,
  conversions INTEGER NOT NULL DEFAULT 0,
  cost REAL NOT NULL DEFAULT 0,
  revenue REAL NOT NULL DEFAULT 0,
  raw_json TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(utm_link_id, date)
);
CREATE INDEX IF NOT EXISTS idx_utm_metrics_link_id ON utm_metrics(utm_link_id);
CREATE INDEX IF NOT EXISTS idx_utm_metrics_date ON utm_metrics(date);
`);

// === RSS auto-posting / content curation ===

db.exec(`
CREATE TABLE IF NOT EXISTS rss_feeds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  keywords_filter TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  check_interval_minutes INTEGER NOT NULL DEFAULT 60,
  last_checked_at TEXT,
  default_channel TEXT NOT NULL DEFAULT 'blog',
  default_tone TEXT NOT NULL DEFAULT 'professional',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_rss_feeds_active ON rss_feeds(is_active);
CREATE INDEX IF NOT EXISTS idx_rss_feeds_last_checked ON rss_feeds(last_checked_at);
CREATE INDEX IF NOT EXISTS idx_rss_feeds_created_by ON rss_feeds(created_by);

CREATE TABLE IF NOT EXISTS rss_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  feed_id INTEGER NOT NULL REFERENCES rss_feeds(id) ON DELETE CASCADE,
  guid TEXT NOT NULL,
  title TEXT NOT NULL,
  link TEXT NOT NULL,
  description TEXT,
  published_at TEXT,
  processed_at TEXT,
  draft_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'processed', 'ignored', 'error')),
  raw_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(feed_id, guid)
);
CREATE INDEX IF NOT EXISTS idx_rss_items_feed_id ON rss_items(feed_id);
CREATE INDEX IF NOT EXISTS idx_rss_items_status ON rss_items(status);
CREATE INDEX IF NOT EXISTS idx_rss_items_guid ON rss_items(guid);
`);

// === Migración legacy: google_business_reviews → reviews ===
const reviewsTableExists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='reviews'").get();
const legacyReviewsTableExists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='google_business_reviews'").get();
if (reviewsTableExists && legacyReviewsTableExists) {
  const migratedCount = db.prepare("SELECT COUNT(*) as c FROM reviews WHERE channel = 'google_business'").get() as { c: number };
  if (migratedCount.c === 0) {
    console.log('[Migration] Migrando reseñas de google_business_reviews a reviews...');
    const legacyRows = db.prepare('SELECT * FROM google_business_reviews').all() as any[];
    const insert = db.prepare(`
      INSERT INTO reviews (channel, account_id, external_review_id, author_name, author_photo_url, rating, comment, reply_text, replied_at, review_date, status, raw_json, fetched_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of legacyRows) {
      const status = r.reply_text ? 'replied' : (r.status === 'archived' ? 'archived' : 'active');
      insert.run(
        'google_business',
        r.account_id,
        r.external_review_id,
        r.author_name,
        r.author_photo_url,
        r.rating,
        r.comment,
        r.reply_text,
        r.replied_at,
        r.review_date,
        status,
        r.raw_json || '{}',
        r.fetched_at || new Date().toISOString(),
        r.created_at || new Date().toISOString(),
        r.updated_at || new Date().toISOString()
      );
    }
    console.log(`[Migration] ${legacyRows.length} reseñas migradas.`);
  }
}

// === Hashtag bank ===
// CW-100: banco multi-tenant. tenant_id en cada fila + UNIQUE compuesto
// (aislamiento cross-tenant, mismo contrato S1 que src/tenant.ts). Las filas
// pre-S1 conservan su tenant 'default' (tenant del dueno).
db.exec(`
CREATE TABLE IF NOT EXISTS hashtag_bank (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tag TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('branded', 'niche', 'trending', 'location', 'community')),
  network TEXT NOT NULL DEFAULT 'all',
  country TEXT NOT NULL DEFAULT 'both',
  usage_count INTEGER NOT NULL DEFAULT 0,
  score REAL NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  UNIQUE(tenant_id, tag, network, country)
);
CREATE INDEX IF NOT EXISTS idx_hashtag_bank_category ON hashtag_bank(category);
CREATE INDEX IF NOT EXISTS idx_hashtag_bank_network ON hashtag_bank(network);
CREATE INDEX IF NOT EXISTS idx_hashtag_bank_country ON hashtag_bank(country);
CREATE INDEX IF NOT EXISTS idx_hashtag_bank_active ON hashtag_bank(is_active);
CREATE INDEX IF NOT EXISTS idx_hashtag_bank_score ON hashtag_bank(score DESC);
CREATE INDEX IF NOT EXISTS idx_hashtag_bank_tenant ON hashtag_bank(tenant_id);
`);

// CW-100: DBs creadas antes del UNIQUE compuesto tienen UNIQUE(tag, network,
// country), que bloquea el mismo tag en dos tenants. Rebuild idempotente que
// preserva todas las filas (y su tenant_id si ya existía, S1).
function hashtagBankNeedsTenantUnique(): boolean {
  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='hashtag_bank'")
    .get() as { sql: string } | undefined;
  if (!row) return false;
  return !row.sql.includes('UNIQUE(tenant_id, tag, network, country)');
}

if (hashtagBankNeedsTenantUnique()) {
  console.log('[Migration] hashtag_bank: rebuild con UNIQUE(tenant_id, tag, network, country)...');
  const info = db.prepare('PRAGMA table_info(hashtag_bank)').all() as { name: string }[];
  const hasTenant = info.some((c) => c.name === 'tenant_id');
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    BEGIN TRANSACTION;
    CREATE TABLE hashtag_bank_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tag TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('branded', 'niche', 'trending', 'location', 'community')),
      network TEXT NOT NULL DEFAULT 'all',
      country TEXT NOT NULL DEFAULT 'both',
      usage_count INTEGER NOT NULL DEFAULT 0,
      score REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      tenant_id TEXT NOT NULL DEFAULT 'default',
      UNIQUE(tenant_id, tag, network, country)
    );
    INSERT INTO hashtag_bank_new (id, tag, category, network, country, usage_count, score, is_active, created_at, updated_at, tenant_id)
      SELECT id, tag, category, network, country, usage_count, score, is_active, created_at, updated_at,
             ${hasTenant ? 'tenant_id' : `'default'`}
      FROM hashtag_bank;
    DROP TABLE hashtag_bank;
    ALTER TABLE hashtag_bank_new RENAME TO hashtag_bank;
    CREATE INDEX IF NOT EXISTS idx_hashtag_bank_category ON hashtag_bank(category);
    CREATE INDEX IF NOT EXISTS idx_hashtag_bank_network ON hashtag_bank(network);
    CREATE INDEX IF NOT EXISTS idx_hashtag_bank_country ON hashtag_bank(country);
    CREATE INDEX IF NOT EXISTS idx_hashtag_bank_active ON hashtag_bank(is_active);
    CREATE INDEX IF NOT EXISTS idx_hashtag_bank_score ON hashtag_bank(score DESC);
    CREATE INDEX IF NOT EXISTS idx_hashtag_bank_tenant ON hashtag_bank(tenant_id);
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
}

// Migración idempotente: columnas HTML enriquecido para borradores y revisiones
try {
  db.exec('ALTER TABLE drafts ADD COLUMN content_html TEXT;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (drafts.content_html):', e.message);
    process.exit(1);
  }
}
try {
  db.exec('ALTER TABLE draft_revisions ADD COLUMN content_html TEXT;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (draft_revisions.content_html):', e.message);
    process.exit(1);
  }
}

// Migración idempotente: ampliar CHECK de publications para incluir mastodon
function publicationsSupportsMastodon(): boolean {
  return tableSchemaContains('publications', "'mastodon'");
}

if (!publicationsSupportsMastodon()) {
  console.log('[Migration] Updating publications CHECK constraint to allow mastodon channel...');
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    BEGIN TRANSACTION;
    CREATE TABLE publications_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
      channel TEXT NOT NULL CHECK(channel IN ('blog', 'linkedin_personal', 'linkedin_page', 'linkedin_community', 'twitter', 'facebook_page', 'instagram', 'bluesky', 'tiktok', 'pinterest', 'google_business', 'youtube', 'threads', 'whatsapp', 'mastodon')),
      account_id INTEGER,
      video_project_id INTEGER REFERENCES video_projects(id) ON DELETE SET NULL,
      external_id TEXT,
      published_at TEXT,
      scheduled_at TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'success', 'error')),
      url TEXT,
      error_message TEXT,
      view_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO publications_new (id, draft_id, channel, account_id, video_project_id, external_id, published_at, scheduled_at, status, url, error_message, view_count, created_at)
    SELECT id, draft_id, channel, account_id, video_project_id, external_id, published_at, scheduled_at, status, url, error_message, COALESCE(view_count, 0), created_at FROM publications;
    DROP TABLE publications;
    ALTER TABLE publications_new RENAME TO publications;
    CREATE INDEX IF NOT EXISTS idx_publications_draft_id ON publications(draft_id);
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
}

// Migración idempotente (CW-202): ampliar CHECK de publications para incluir
// reddit. Mismo patrón de recreación de tabla que la migración de mastodon.
function publicationsSupportsReddit(): boolean {
  return tableSchemaContains('publications', "'reddit'");
}

if (!publicationsSupportsReddit()) {
  console.log('[Migration] Updating publications CHECK constraint to allow reddit channel...');
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    BEGIN TRANSACTION;
    CREATE TABLE publications_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
      channel TEXT NOT NULL CHECK(channel IN ('blog', 'linkedin_personal', 'linkedin_page', 'linkedin_community', 'twitter', 'facebook_page', 'instagram', 'bluesky', 'tiktok', 'pinterest', 'google_business', 'youtube', 'threads', 'whatsapp', 'mastodon', 'reddit')),
      account_id INTEGER,
      video_project_id INTEGER REFERENCES video_projects(id) ON DELETE SET NULL,
      external_id TEXT,
      published_at TEXT,
      scheduled_at TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'success', 'error')),
      url TEXT,
      error_message TEXT,
      view_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO publications_new (id, draft_id, channel, account_id, video_project_id, external_id, published_at, scheduled_at, status, url, error_message, view_count, created_at)
    SELECT id, draft_id, channel, account_id, video_project_id, external_id, published_at, scheduled_at, status, url, error_message, COALESCE(view_count, 0), created_at FROM publications;
    DROP TABLE publications;
    ALTER TABLE publications_new RENAME TO publications;
    CREATE INDEX IF NOT EXISTS idx_publications_draft_id ON publications(draft_id);
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
}

// Asegurar columnas agregadas vía ALTER TABLE que pueden faltar si publications fue recreada
try {
  db.exec('ALTER TABLE publications ADD COLUMN view_count INTEGER NOT NULL DEFAULT 0;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (publications.view_count final check):', e.message);
    process.exit(1);
  }
}

// === Users role CHECK migration: allow 'advocate' ===
// 1013 R19-BOLA-WRITE-01 root cause: this rebuild ran on EVERY migrate and dropped users.tenant_id (and every later
// column), so the next step reset all non-owner users to tenant 'default'. It now runs only while the old CHECK
// (without 'advocate') is still in place, i.e. once, before tenant_id exists.
const usersSql = (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get() as { sql: string } | null)?.sql ?? '';
if (usersSql && !usersSql.includes("'advocate'")) try {
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN TRANSACTION;');
  db.exec(`
    CREATE TABLE users_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      totp_secret TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'editor' CHECK(role IN ('admin', 'editor', 'advocate')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  db.exec(`
    INSERT INTO users_new (id, username, password_hash, totp_secret, role, created_at, updated_at)
    SELECT id, username, password_hash, totp_secret, role, created_at, updated_at FROM users;
  `);
  db.exec('DROP TABLE users;');
  db.exec('ALTER TABLE users_new RENAME TO users;');
  db.exec('COMMIT;');
  db.exec('PRAGMA foreign_keys = ON;');
} catch (e: any) {
  try { db.exec('ROLLBACK;'); } catch {}
  try { db.exec('PRAGMA foreign_keys = ON;'); } catch {}
  if (!e.message?.includes('duplicate column') && !e.message?.includes('already exists')) {
    console.error('Migration error (users role advocate):', e.message);
    process.exit(1);
  }
}

// === Employee Advocacy ===
db.exec(`
  CREATE TABLE IF NOT EXISTS advocacy_campaigns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    draft_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'paused', 'archived')),
    instructions TEXT,
    scheduled_window_start TEXT,
    scheduled_window_end TEXT,
    rewards TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_advocacy_campaigns_status ON advocacy_campaigns(status);
  CREATE INDEX IF NOT EXISTS idx_advocacy_campaigns_draft_id ON advocacy_campaigns(draft_id);
  CREATE INDEX IF NOT EXISTS idx_advocacy_campaigns_created_by ON advocacy_campaigns(created_by);

  CREATE TABLE IF NOT EXISTS advocacy_shares (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id INTEGER NOT NULL REFERENCES advocacy_campaigns(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    account_channel TEXT NOT NULL,
    account_id INTEGER NOT NULL,
    variant_content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'shared', 'scheduled', 'error')),
    scheduled_at TEXT,
    external_url TEXT,
    engagement_estimate INTEGER NOT NULL DEFAULT 0,
    publication_id INTEGER REFERENCES publications(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_advocacy_shares_campaign_id ON advocacy_shares(campaign_id);
  CREATE INDEX IF NOT EXISTS idx_advocacy_shares_user_id ON advocacy_shares(user_id);
  CREATE INDEX IF NOT EXISTS idx_advocacy_shares_status ON advocacy_shares(status);
  CREATE INDEX IF NOT EXISTS idx_advocacy_shares_scheduled_at ON advocacy_shares(scheduled_at);
`);

// === Ad Comments Sync ===
db.exec(`
  CREATE TABLE IF NOT EXISTS ad_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel TEXT NOT NULL,
    network_account_id TEXT,
    ad_account_id TEXT NOT NULL,
    access_token TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'error')),
    metadata TEXT NOT NULL DEFAULT '{}',
    last_error TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_ad_accounts_channel ON ad_accounts(channel);
  CREATE INDEX IF NOT EXISTS idx_ad_accounts_status ON ad_accounts(status);
  CREATE INDEX IF NOT EXISTS idx_ad_accounts_ad_account_id ON ad_accounts(ad_account_id);

  CREATE TABLE IF NOT EXISTS ad_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ad_account_id INTEGER NOT NULL REFERENCES ad_accounts(id) ON DELETE CASCADE,
    external_comment_id TEXT NOT NULL,
    ad_id TEXT,
    post_id TEXT,
    author_name TEXT,
    author_id TEXT,
    message TEXT,
    parent_id TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'replied', 'hidden', 'archived')),
    replied_text TEXT,
    replied_at TEXT,
    raw_json TEXT NOT NULL DEFAULT '{}',
    fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(ad_account_id, external_comment_id)
  );
  CREATE INDEX IF NOT EXISTS idx_ad_comments_ad_account_id ON ad_comments(ad_account_id);
  CREATE INDEX IF NOT EXISTS idx_ad_comments_status ON ad_comments(status);
  CREATE INDEX IF NOT EXISTS idx_ad_comments_external_comment_id ON ad_comments(external_comment_id);
  CREATE INDEX IF NOT EXISTS idx_ad_comments_fetched_at ON ad_comments(fetched_at DESC);

  CREATE TABLE IF NOT EXISTS ad_campaigns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ad_account_id INTEGER NOT NULL REFERENCES ad_accounts(id) ON DELETE CASCADE,
    external_campaign_id TEXT,
    name TEXT NOT NULL,
    objective TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('active', 'paused', 'archived', 'draft')),
    budget_amount REAL,
    budget_type TEXT CHECK(budget_type IN ('daily', 'lifetime')),
    start_date TEXT,
    end_date TEXT,
    bid_strategy TEXT,
    network TEXT,
    metadata TEXT NOT NULL DEFAULT '{}',
    sync_error TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_ad_campaigns_ad_account_id ON ad_campaigns(ad_account_id);
  CREATE INDEX IF NOT EXISTS idx_ad_campaigns_status ON ad_campaigns(status);
  CREATE INDEX IF NOT EXISTS idx_ad_campaigns_external_campaign_id ON ad_campaigns(external_campaign_id);
  CREATE INDEX IF NOT EXISTS idx_ad_campaigns_network ON ad_campaigns(network);

  CREATE TABLE IF NOT EXISTS ad_sets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id INTEGER NOT NULL REFERENCES ad_campaigns(id) ON DELETE CASCADE,
    external_adset_id TEXT,
    name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('active', 'paused', 'archived', 'draft')),
    targeting_json TEXT NOT NULL DEFAULT '{}',
    audience_id INTEGER REFERENCES audience_segments(id) ON DELETE SET NULL,
    budget_amount REAL,
    bid_amount REAL,
    optimization_goal TEXT,
    placement_json TEXT NOT NULL DEFAULT '{}',
    sync_error TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_ad_sets_campaign_id ON ad_sets(campaign_id);
  CREATE INDEX IF NOT EXISTS idx_ad_sets_status ON ad_sets(status);
  CREATE INDEX IF NOT EXISTS idx_ad_sets_external_adset_id ON ad_sets(external_adset_id);
  CREATE INDEX IF NOT EXISTS idx_ad_sets_audience_id ON ad_sets(audience_id);

  CREATE TABLE IF NOT EXISTS audience_segments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ad_account_id INTEGER NOT NULL REFERENCES ad_accounts(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    network TEXT,
    audience_type TEXT CHECK(audience_type IN ('custom', 'lookalike', 'saved', 'retargeting')),
    source_json TEXT NOT NULL DEFAULT '{}',
    external_audience_id TEXT,
    size_estimate INTEGER,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_audience_segments_ad_account_id ON audience_segments(ad_account_id);
  CREATE INDEX IF NOT EXISTS idx_audience_segments_status ON audience_segments(status);
  CREATE INDEX IF NOT EXISTS idx_audience_segments_external_audience_id ON audience_segments(external_audience_id);

  CREATE TABLE IF NOT EXISTS ad_creatives (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ad_account_id INTEGER NOT NULL REFERENCES ad_accounts(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    network TEXT,
    creative_type TEXT CHECK(creative_type IN ('image', 'video', 'carousel', 'text')),
    asset_ids_json TEXT NOT NULL DEFAULT '[]',
    title TEXT,
    body TEXT,
    call_to_action TEXT,
    url TEXT,
    metadata TEXT NOT NULL DEFAULT '{}',
    external_creative_id TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_ad_creatives_ad_account_id ON ad_creatives(ad_account_id);
  CREATE INDEX IF NOT EXISTS idx_ad_creatives_creative_type ON ad_creatives(creative_type);
  CREATE INDEX IF NOT EXISTS idx_ad_creatives_external_creative_id ON ad_creatives(external_creative_id);

  CREATE TABLE IF NOT EXISTS ads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ad_set_id INTEGER NOT NULL REFERENCES ad_sets(id) ON DELETE CASCADE,
    creative_id INTEGER REFERENCES ad_creatives(id) ON DELETE SET NULL,
    external_ad_id TEXT,
    name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('active', 'paused', 'archived', 'draft')),
    tracking_url TEXT,
    metadata TEXT NOT NULL DEFAULT '{}',
    ab_test_id TEXT REFERENCES ab_tests(id) ON DELETE SET NULL,
    ab_variant INTEGER DEFAULT 1,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_ads_ad_set_id ON ads(ad_set_id);
  CREATE INDEX IF NOT EXISTS idx_ads_creative_id ON ads(creative_id);
  CREATE INDEX IF NOT EXISTS idx_ads_status ON ads(status);
  CREATE INDEX IF NOT EXISTS idx_ads_external_ad_id ON ads(external_ad_id);
  CREATE INDEX IF NOT EXISTS idx_ads_ab_test_id ON ads(ab_test_id);

  CREATE TABLE IF NOT EXISTS ad_metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ad_id INTEGER NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
    campaign_id INTEGER NOT NULL REFERENCES ad_campaigns(id) ON DELETE CASCADE,
    adset_id INTEGER NOT NULL REFERENCES ad_sets(id) ON DELETE CASCADE,
    metric_date TEXT NOT NULL,
    network TEXT,
    impressions INTEGER NOT NULL DEFAULT 0,
    clicks INTEGER NOT NULL DEFAULT 0,
    spend REAL NOT NULL DEFAULT 0,
    conversions INTEGER NOT NULL DEFAULT 0,
    ctr REAL,
    cpc REAL,
    cpm REAL,
    reach INTEGER,
    frequency REAL,
    video_views INTEGER,
    engagement INTEGER,
    raw_json TEXT NOT NULL DEFAULT '{}',
    fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(ad_id, campaign_id, adset_id, metric_date, network)
  );
  CREATE INDEX IF NOT EXISTS idx_ad_metrics_ad_id ON ad_metrics(ad_id);
  CREATE INDEX IF NOT EXISTS idx_ad_metrics_campaign_id ON ad_metrics(campaign_id);
  CREATE INDEX IF NOT EXISTS idx_ad_metrics_adset_id ON ad_metrics(adset_id);
  CREATE INDEX IF NOT EXISTS idx_ad_metrics_metric_date ON ad_metrics(metric_date);
  CREATE INDEX IF NOT EXISTS idx_ad_metrics_network ON ad_metrics(network);
`);

// === Unified Inbox: expanded statuses, item types and replies history ===

function socialInboxHasStatus(status: string): boolean {
  return tableSchemaContains('social_inbox_items', `'${status}'`);
}

if (!socialInboxHasStatus('pending') || !socialInboxHasStatus('auto')) {
  console.log('[Migration] Expanding social_inbox_items status values...');
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN TRANSACTION;');
  db.exec(`
    CREATE TABLE social_inbox_items_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel TEXT NOT NULL,
      account_id INTEGER NOT NULL,
      external_item_id TEXT NOT NULL,
      item_type TEXT NOT NULL CHECK(item_type IN ('comment','mention','dm','review')),
      author_name TEXT,
      author_handle TEXT,
      content TEXT,
      url TEXT,
      status TEXT DEFAULT 'unread' CHECK(status IN ('unread','read','replied','archived','pending_approval','pending','auto')),
      replied_with_publication_id INTEGER REFERENCES publications(id),
      raw_json TEXT,
      sentiment TEXT,
      sentiment_score REAL,
      priority TEXT,
      suggested_reply TEXT,
      fetched_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);
  db.exec(`
    INSERT INTO social_inbox_items_new (
      id, channel, account_id, external_item_id, item_type, author_name, author_handle,
      content, url, status, replied_with_publication_id, raw_json, sentiment, sentiment_score,
      priority, suggested_reply, fetched_at
    )
    SELECT
      id, channel, account_id, external_item_id, item_type, author_name, author_handle,
      content, url, status, replied_with_publication_id, raw_json, sentiment, sentiment_score,
      priority, suggested_reply, fetched_at
    FROM social_inbox_items;
  `);
  db.exec('DROP TABLE social_inbox_items;');
  db.exec('ALTER TABLE social_inbox_items_new RENAME TO social_inbox_items;');
  db.exec('CREATE INDEX IF NOT EXISTS idx_social_inbox_items_channel ON social_inbox_items(channel);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_social_inbox_items_status ON social_inbox_items(status);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_social_inbox_items_fetched ON social_inbox_items(fetched_at DESC);');
  db.exec('COMMIT;');
  db.exec('PRAGMA foreign_keys = ON;');
}

db.exec(`
  CREATE TABLE IF NOT EXISTS social_inbox_replies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inbox_item_id INTEGER NOT NULL REFERENCES social_inbox_items(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    sent_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status TEXT NOT NULL DEFAULT 'sending' CHECK(status IN ('sending','sent','pending_manual','failed','auto_queued')),
    external_id TEXT,
    error_message TEXT,
    source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('manual','sgchat','system'))
  );
  CREATE INDEX IF NOT EXISTS idx_social_inbox_replies_item ON social_inbox_replies(inbox_item_id);
  CREATE INDEX IF NOT EXISTS idx_social_inbox_replies_status ON social_inbox_replies(status);
  CREATE INDEX IF NOT EXISTS idx_social_inbox_replies_sent_at ON social_inbox_replies(sent_at DESC);
`);

// === Deduplication guards (SgChat bridge + internal consistency) ===
try {
  // Prevent duplicate inbound social items across Reteia and any bridge push.
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_social_inbox_items_unique ON social_inbox_items(channel, account_id, external_item_id);');
} catch (e: any) {
  if (!e.message?.includes('duplicate column') && !e.message?.includes('already exists') && !e.message?.includes('UNIQUE constraint')) {
    console.error('Migration error (social_inbox_items unique index):', e.message);
    process.exit(1);
  }
}

try {
  // Prevent the same draft being successfully published twice to the same channel/account.
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_publications_unique_success ON publications(draft_id, channel, COALESCE(account_id, 0)) WHERE status = 'success';");
} catch (e: any) {
  if (!e.message?.includes('duplicate column') && !e.message?.includes('already exists') && !e.message?.includes('UNIQUE constraint')) {
    console.error('Migration error (publications unique success index):', e.message);
    process.exit(1);
  }
}

// === A/B testing for ads ===
try {
  db.exec("ALTER TABLE ab_tests ADD COLUMN subject_type TEXT NOT NULL DEFAULT 'draft' CHECK(subject_type IN ('draft', 'ad'));");
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (ab_tests.subject_type):', e.message);
    process.exit(1);
  }
}
try {
  db.exec('ALTER TABLE ab_tests ADD COLUMN subject_id INTEGER;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (ab_tests.subject_id):', e.message);
    process.exit(1);
  }
}
try {
  db.exec('ALTER TABLE ab_tests ADD COLUMN winner_ad_id INTEGER REFERENCES ads(id) ON DELETE SET NULL;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (ab_tests.winner_ad_id):', e.message);
    process.exit(1);
  }
}
try {
  db.exec('ALTER TABLE ads ADD COLUMN ab_test_id TEXT REFERENCES ab_tests(id) ON DELETE SET NULL;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (ads.ab_test_id):', e.message);
    process.exit(1);
  }
}
try {
  db.exec('ALTER TABLE ads ADD COLUMN ab_variant INTEGER DEFAULT 1;');
} catch (e: any) {
  if (!e.message?.includes('duplicate column')) {
    console.error('Migration error (ads.ab_variant):', e.message);
    process.exit(1);
  }
}

// === CW-88: drop orphaned ops_* tables (licenses/ops subsystem excised in CW-15) ===
// Children first to keep FK cascading predictable; FKs are disabled around the
// drops because instance_commands still references ops_instances on legacy DBs.
try {
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    DROP TABLE IF EXISTS ops_support_tickets;
    DROP TABLE IF EXISTS ops_heartbeats;
    DROP TABLE IF EXISTS ops_instance_features;
    DROP TABLE IF EXISTS ops_instances;
    DROP TABLE IF EXISTS ops_customers;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
} catch (e: any) {
  db.exec('PRAGMA foreign_keys = ON;');
  console.error('Migration error (drop ops_* tables):', e.message);
  process.exit(1);
}

db.exec(`
  CREATE TABLE IF NOT EXISTS pending_heartbeats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    instance_id TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_pending_heartbeats_instance_id ON pending_heartbeats(instance_id);
  CREATE INDEX IF NOT EXISTS idx_pending_heartbeats_attempts ON pending_heartbeats(attempts);
`);

// === Update / release management ===

db.exec(`
CREATE TABLE IF NOT EXISTS releases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version TEXT UNIQUE NOT NULL,
  channel TEXT NOT NULL DEFAULT 'stable' CHECK(channel IN ('stable', 'beta', 'edge')),
  changelog TEXT NOT NULL DEFAULT '',
  download_url TEXT NOT NULL,
  checksum TEXT NOT NULL,
  signature TEXT NOT NULL,
  required_migration_scripts TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  is_active INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_releases_channel ON releases(channel);
CREATE INDEX IF NOT EXISTS idx_releases_active ON releases(is_active);
CREATE INDEX IF NOT EXISTS idx_releases_created_at ON releases(created_at DESC);

CREATE TABLE IF NOT EXISTS update_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  instance_id TEXT,
  version TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'running', 'success', 'failed', 'rolled_back')),
  log TEXT NOT NULL DEFAULT '',
  started_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_update_jobs_status ON update_jobs(status);
CREATE INDEX IF NOT EXISTS idx_update_jobs_created_at ON update_jobs(created_at DESC);
`);

// === Security hardening tables ===
db.exec(`
  CREATE TABLE IF NOT EXISTS login_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ip_address TEXT NOT NULL,
    username TEXT,
    attempted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    success INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_login_attempts_ip_at ON login_attempts(ip_address, attempted_at);
  CREATE INDEX IF NOT EXISTS idx_login_attempts_at ON login_attempts(attempted_at);

  CREATE TABLE IF NOT EXISTS security_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'info' CHECK(severity IN ('info', 'warning', 'medium', 'high', 'critical')),
    ip_address TEXT,
    path TEXT,
    details TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_security_events_type ON security_events(event_type);
  CREATE INDEX IF NOT EXISTS idx_security_events_ip ON security_events(ip_address);
  CREATE INDEX IF NOT EXISTS idx_security_events_created_at ON security_events(created_at DESC);
`);

// === Plagiarism & Research modules ===

db.exec(`
  CREATE TABLE IF NOT EXISTS plagiarism_checks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    draft_id INTEGER REFERENCES drafts(id) ON DELETE CASCADE,
    score INTEGER NOT NULL DEFAULT 0 CHECK(score BETWEEN 0 AND 100),
    matches TEXT NOT NULL DEFAULT '[]',
    sources TEXT NOT NULL DEFAULT '[]',
    provider TEXT NOT NULL DEFAULT 'local',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_plagiarism_checks_draft_id ON plagiarism_checks(draft_id);
  CREATE INDEX IF NOT EXISTS idx_plagiarism_checks_created_at ON plagiarism_checks(created_at DESC);

  CREATE TABLE IF NOT EXISTS research_queries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
    query TEXT NOT NULL,
    provider TEXT NOT NULL,
    results TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_research_queries_draft_id ON research_queries(draft_id);
  CREATE INDEX IF NOT EXISTS idx_research_queries_created_at ON research_queries(created_at DESC);

  CREATE TABLE IF NOT EXISTS citations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    draft_id INTEGER NOT NULL REFERENCES drafts(id) ON DELETE CASCADE,
    source_url TEXT NOT NULL,
    title TEXT NOT NULL,
    snippet TEXT NOT NULL DEFAULT '',
    format TEXT NOT NULL DEFAULT 'APA' CHECK(format IN ('APA', 'MLA')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_citations_draft_id ON citations(draft_id);
  CREATE INDEX IF NOT EXISTS idx_citations_created_at ON citations(created_at DESC);
`);

for (const [key, value] of Object.entries({
  plagiarism_enabled: 'true',
  plagiarism_default_provider: 'local',
  plagiarism_searxng_url: '',
  plagiarism_copyleaks_api_key: '',
  plagiarism_copyleaks_endpoint: 'https://api.copyleaks.com/v2',
  research_default_provider: 'duckduckgo',
  research_searxng_url: '',
  research_tavily_api_key: '',
  research_serpapi_api_key: '',
  research_firecrawl_api_key: '',
  research_firecrawl_endpoint: 'https://api.firecrawl.dev/v1',
})) {
  db.prepare(`
    INSERT INTO app_settings (key, value)
    VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = CURRENT_TIMESTAMP
    WHERE value = ''
  `).run(key, value);
}

// === RBAC permissions for content modules ===
const contentPermissions: { name: string; description: string; resource: string; action: string }[] = [
  { name: 'content.plagiarism.check', description: 'Verificar originalidad de contenido', resource: 'content', action: 'plagiarism.check' },
  { name: 'content.research.use', description: 'Usar asistente de investigación y citas', resource: 'content', action: 'research.use' },
  { name: 'content.grammar.check', description: 'Revisar gramática y estilo de contenido', resource: 'content', action: 'grammar.check' },
  { name: 'templates.view', description: 'Ver plantillas de contenido', resource: 'templates', action: 'view' },
  { name: 'templates.manage', description: 'Gestionar plantillas de contenido', resource: 'templates', action: 'manage' },
  { name: 'templates.use', description: 'Usar plantillas de contenido en el composer', resource: 'templates', action: 'use' },
];
const contentPermStmt = db.prepare(`
  INSERT INTO permissions (name, description, resource, action)
  VALUES (?, ?, ?, ?)
  ON CONFLICT(name) DO UPDATE SET
    description = excluded.description,
    resource = excluded.resource,
    action = excluded.action
`);
for (const p of contentPermissions) {
  contentPermStmt.run(p.name, p.description, p.resource, p.action);
}

// Asegurar que admin/editor tengan los nuevos permisos de contenido
for (const roleName of ['admin', 'editor', 'developer']) {
  const role = db.prepare('SELECT id FROM roles WHERE name = ?').get(roleName) as { id: number } | undefined;
  if (!role) continue;
  for (const permName of contentPermissions.map(p => p.name)) {
    const perm = db.prepare('SELECT id FROM permissions WHERE name = ?').get(permName) as { id: number } | undefined;
    if (perm) {
      db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(role.id, perm.id);
    }
  }
}

// === RBAC permission for the on/off module system (admin page F2) ===
db.prepare(`
  INSERT INTO permissions (name, description, resource, action)
  VALUES (?, ?, ?, ?)
  ON CONFLICT(name) DO NOTHING
`).run('modules.manage', 'Activar o desactivar módulos del panel', 'modules', 'manage');
const modulesManagePerm = db.prepare('SELECT id FROM permissions WHERE name = ?').get('modules.manage') as { id: number } | undefined;
if (modulesManagePerm) {
  const modulesAdminRole = db.prepare('SELECT id FROM roles WHERE name = ?').get('admin') as { id: number } | undefined;
  if (modulesAdminRole) {
    db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(modulesAdminRole.id, modulesManagePerm.id);
  }
}

for (const [key, value] of Object.entries({
  update_channel: 'stable',
  release_server_url: process.env.RELEASE_SERVER_URL || '',
  update_public_key: process.env.UPDATE_PUBLIC_KEY || '',
  update_last_check_at: '',
  update_available_version: '',
})) {
  db.prepare(`
    INSERT INTO app_settings (key, value)
    VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = CURRENT_TIMESTAMP
    WHERE value = ''
  `).run(key, value);
}

// === Grammar / style checker tables ===
db.exec(`
  CREATE TABLE IF NOT EXISTS grammar_checks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    draft_id INTEGER REFERENCES drafts(id) ON DELETE SET NULL,
    issues_json TEXT NOT NULL DEFAULT '[]',
    provider TEXT NOT NULL DEFAULT 'none',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_grammar_checks_draft_id ON grammar_checks(draft_id);
  CREATE INDEX IF NOT EXISTS idx_grammar_checks_created_at ON grammar_checks(created_at DESC);
`);

// === Expanded content templates library ===
db.exec(`
  CREATE TABLE IF NOT EXISTS content_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    network TEXT NOT NULL DEFAULT 'all',
    industry TEXT NOT NULL DEFAULT 'General',
    objective TEXT NOT NULL DEFAULT 'awareness',
    tone TEXT NOT NULL DEFAULT 'profesional',
    prompt_template TEXT NOT NULL,
    variables_json TEXT NOT NULL DEFAULT '{}',
    is_default INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    usage_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_content_templates_network ON content_templates(network);
  CREATE INDEX IF NOT EXISTS idx_content_templates_industry ON content_templates(industry);
  CREATE INDEX IF NOT EXISTS idx_content_templates_objective ON content_templates(objective);
  CREATE INDEX IF NOT EXISTS idx_content_templates_usage ON content_templates(usage_count DESC);
`);

const seededTemplates = seedDefaultTemplates();
if (seededTemplates > 0) {
  console.log(`[Migration] Seeded ${seededTemplates} default content_templates.`);
}

// === API keys (scoped, revocable) ===
db.exec(`
CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1,
  last_used_at TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_api_keys_key_hash ON api_keys(key_hash);
CREATE INDEX IF NOT EXISTS idx_api_keys_active ON api_keys(is_active);
`);

// === Case studies (Reteia landing social proof) ===
db.exec(`
  CREATE TABLE IF NOT EXISTS case_studies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    client_name TEXT NOT NULL,
    industry TEXT,
    challenge TEXT NOT NULL DEFAULT '',
    solution TEXT NOT NULL DEFAULT '',
    results_json TEXT NOT NULL DEFAULT '[]',
    quote TEXT,
    author TEXT,
    role TEXT,
    logo_url TEXT,
    featured INTEGER NOT NULL DEFAULT 0,
    country TEXT DEFAULT 'both' CHECK(country IN ('ar', 'py', 'both')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_case_studies_featured ON case_studies(featured);
  CREATE INDEX IF NOT EXISTS idx_case_studies_country ON case_studies(country);
  CREATE INDEX IF NOT EXISTS idx_case_studies_created_at ON case_studies(created_at DESC);
`);

const caseStudyPermissions: { name: string; description: string; resource: string; action: string }[] = [
  { name: 'case_studies.view', description: 'Ver casos de éxito de Reteia', resource: 'case_studies', action: 'view' },
  { name: 'case_studies.manage', description: 'Gestionar casos de éxito de Reteia', resource: 'case_studies', action: 'manage' },
];
const caseStudyPermStmt = db.prepare(`
  INSERT INTO permissions (name, description, resource, action)
  VALUES (?, ?, ?, ?)
  ON CONFLICT(name) DO UPDATE SET
    description = excluded.description,
    resource = excluded.resource,
    action = excluded.action
`);
for (const p of caseStudyPermissions) {
  caseStudyPermStmt.run(p.name, p.description, p.resource, p.action);
}

for (const roleName of ['admin', 'editor', 'developer']) {
  const role = db.prepare('SELECT id FROM roles WHERE name = ?').get(roleName) as { id: number } | undefined;
  if (!role) continue;
  for (const permName of caseStudyPermissions.map(p => p.name)) {
    const perm = db.prepare('SELECT id FROM permissions WHERE name = ?').get(permName) as { id: number } | undefined;
    if (perm) {
      db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(role.id, perm.id);
    }
  }
}

// === GDPR / LGPD compliance tables ===
db.exec(`
  CREATE TABLE IF NOT EXISTS data_retention_policies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    table_name TEXT UNIQUE NOT NULL,
    retention_days INTEGER NOT NULL DEFAULT 365,
    purpose TEXT NOT NULL DEFAULT '',
    legal_basis TEXT NOT NULL DEFAULT 'legitimate_interest',
    automatic_deletion INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_data_retention_policies_table ON data_retention_policies(table_name);

  CREATE TABLE IF NOT EXISTS user_data_exports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    requested_by INTEGER NOT NULL REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'ready', 'error')),
    result_json TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_user_data_exports_user_id ON user_data_exports(user_id);
  CREATE INDEX IF NOT EXISTS idx_user_data_exports_status ON user_data_exports(status);

  CREATE TABLE IF NOT EXISTS gdpr_deletion_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'completed')),
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TEXT,
    completed_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_gdpr_deletion_requests_user_id ON gdpr_deletion_requests(user_id);
  CREATE INDEX IF NOT EXISTS idx_gdpr_deletion_requests_status ON gdpr_deletion_requests(status);

  CREATE TABLE IF NOT EXISTS cookie_consent (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    consent_id TEXT UNIQUE NOT NULL,
    preferences_json TEXT NOT NULL DEFAULT '{}',
    ip_address TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_cookie_consent_consent_id ON cookie_consent(consent_id);
`);

const gdprPermissions: { name: string; description: string; resource: string; action: string }[] = [
  { name: 'gdpr.view', description: 'Ver configuración GDPR/LGPD, exportar datos propios y ver inventario', resource: 'gdpr', action: 'view' },
  { name: 'gdpr.manage', description: 'Gestionar políticas de retención y solicitudes de eliminación', resource: 'gdpr', action: 'manage' },
];
const gdprPermStmt = db.prepare(`
  INSERT INTO permissions (name, description, resource, action)
  VALUES (?, ?, ?, ?)
  ON CONFLICT(name) DO UPDATE SET
    description = excluded.description,
    resource = excluded.resource,
    action = excluded.action
`);
for (const p of gdprPermissions) {
  gdprPermStmt.run(p.name, p.description, p.resource, p.action);
}

for (const roleName of ['admin', 'editor', 'viewer', 'developer']) {
  const role = db.prepare('SELECT id FROM roles WHERE name = ?').get(roleName) as { id: number } | undefined;
  if (!role) continue;
  for (const permName of gdprPermissions.filter(p => roleName !== 'viewer' || p.action === 'view').map(p => p.name)) {
    const perm = db.prepare('SELECT id FROM permissions WHERE name = ?').get(permName) as { id: number } | undefined;
    if (perm) {
      db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)').run(role.id, perm.id);
    }
  }
}

/**
 * @summary Ensure gdpr_deletion_requests.user_id is nullable with ON DELETE SET NULL.
 *
 * Earlier versions declared the column as NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 * which caused deletion requests to disappear when the user account was removed. This
 * migration recreates the table with the corrected schema while preserving existing rows.
 */
function gdprDeletionRequestsUserIdIsNullable(): boolean {
  try {
    const info = db.prepare("PRAGMA table_info(gdpr_deletion_requests)").all() as { name: string; notnull: number }[];
    const userIdCol = info.find((c) => c.name === 'user_id');
    return !userIdCol || userIdCol.notnull === 0;
  } catch {
    return true;
  }
}

const gdprDeletionRequestsExistsForMigration = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='gdpr_deletion_requests'")
  .get();
if (gdprDeletionRequestsExistsForMigration && !gdprDeletionRequestsUserIdIsNullable()) {
  console.log('[Migration] Making gdpr_deletion_requests.user_id nullable with ON DELETE SET NULL...');
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    BEGIN TRANSACTION;
    CREATE TABLE gdpr_deletion_requests_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'completed')),
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      completed_at TEXT,
      completed_by INTEGER REFERENCES users(id) ON DELETE SET NULL
    );
    INSERT INTO gdpr_deletion_requests_new SELECT * FROM gdpr_deletion_requests;
    DROP TABLE gdpr_deletion_requests;
    ALTER TABLE gdpr_deletion_requests_new RENAME TO gdpr_deletion_requests;
    CREATE INDEX IF NOT EXISTS idx_gdpr_deletion_requests_user_id ON gdpr_deletion_requests(user_id);
    CREATE INDEX IF NOT EXISTS idx_gdpr_deletion_requests_status ON gdpr_deletion_requests(status);
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
}

// === System console: command queue for deployed instances ===
db.exec(`
CREATE TABLE IF NOT EXISTS instance_commands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  instance_id INTEGER NOT NULL REFERENCES ops_instances(id) ON DELETE CASCADE,
  command_type TEXT NOT NULL CHECK(command_type IN ('update', 'restart')),
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'delivered', 'executed', 'failed')),
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  executed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_instance_commands_instance_id ON instance_commands(instance_id);
CREATE INDEX IF NOT EXISTS idx_instance_commands_status ON instance_commands(status);
`);

// === S1 — Base multi-tenant (roadmap BRAINSTORM-cloud-multitenant-mcp.md, slice S1) ===
// App unica con tenant_id por fila + filtro fail-closed a nivel aplicacion (contrato
// firmado con SgChat en ai-bridge/ACUERDOS.md). Las filas existentes quedan en el
// tenant 'default' (instancia del dueno). El usuario id=1 es el dueno/platform admin
// y se mantiene SIN tenant (tenant_id NULL = acceso a todo); el resto de los usuarios
// existentes se asigna al tenant 'default'.
db.exec(`
CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')),
  partner_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);
db.prepare(`
  INSERT INTO tenants (id, name, slug)
  VALUES ('default', 'Default', 'default')
  ON CONFLICT(slug) DO NOTHING
`).run();

// Snapshots de entitlements por tenant (slice S2): ultima respuesta exitosa del
// backend plataforma. Fuente del fail-safe: plataforma caida -> snapshot fresco
// (TTL corto, ~60s) -> tier gratis. NUNCA fail-open. Tabla de sistema (no lleva
// tenant_id como columna de datos: el tenant_id ES la clave).
db.exec(`
CREATE TABLE IF NOT EXISTS entitlement_snapshots (
  tenant_id TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);
`);

// Idempotencia de las tools MCP de accion del canal MCP inverso Odoo -> Reteia
// (slice S11, tools tenant.enable/set_plan/suspend en src/mcp/tenant-actions.ts):
// una fila por idempotency_key procesada con exito. Replay (mismo key + mismo
// request_hash) devuelve el resultado original sin reejecutar la accion; mismo
// key con otro hash = conflicto 409. Tabla de sistema (no lleva tenant_id: el
// tool target lo fija en el payload/auditoria).
db.exec(`
CREATE TABLE IF NOT EXISTS mcp_idempotency (
  key TEXT PRIMARY KEY,
  tool TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
`);

// Auditoria de ejecuciones de las tools MCP de accion del canal MCP inverso
// (slice S11): una fila por ejecucion (no por replay), con payload y resultado
// JSON para trazabilidad comercial. Tabla de sistema.
db.exec(`
CREATE TABLE IF NOT EXISTS mcp_action_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tool TEXT,
  tenant_id TEXT,
  idempotency_key TEXT,
  actor TEXT DEFAULT 'odoo-mcp',
  payload TEXT,
  result TEXT,
  created_at TEXT
);
`);

// Contadores de cuotas por tenant (slice S8a): consumo mensual de metricas
// limitadas por plan (llm_calls, posts). Una fila por (tenant, periodo, metrica);
// el periodo es YYYY-MM. Los limites viven en los flags de entitlements
// (llm_calls_month / posts_month); esta tabla solo mide el consumo. Tabla de
// sistema (el tenant_id ES parte de la clave, como en entitlement_snapshots).
db.exec(`
CREATE TABLE IF NOT EXISTS quota_usage (
  tenant_id TEXT NOT NULL,
  period TEXT NOT NULL,
  metric TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, period, metric)
);
CREATE INDEX IF NOT EXISTS idx_quota_usage_tenant_period ON quota_usage(tenant_id, period);
`);

// Cola de jobs persistente en SQLite (slice S8b, roadmap BRAINSTORM §2.5):
// equivalente sin Redis de BullMQ para generacion de contenido, publicaciones
// y embeddings. Workers standalone (scripts/worker.ts) independientes del web
// server; el claim es atomico (BEGIN IMMEDIATE) y los jobs 'running' huerfanos
// se reencolan al arrancar el worker (resetStaleRunningJobs en src/jobs.ts).
// Tabla de sistema: tenant_id NOT NULL sin default (cada job se encola para un
// tenant explicito).
db.exec(`
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  type TEXT NOT NULL,
  payload TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'running', 'done', 'failed', 'dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  run_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER,
  last_error TEXT
);
CREATE INDEX IF NOT EXISTS idx_jobs_status_run_at ON jobs(status, run_at);
CREATE INDEX IF NOT EXISTS idx_jobs_tenant_status ON jobs(tenant_id, status);
`);

// Cache semantica de respuestas LLM (slice S8c, roadmap BRAINSTORM §2.5): no
// repetir llamadas LLM identicas dentro del MISMO tenant. DESVIACION DELIBERADA
// respecto al texto del brainstorm ("entre tenants"): la ley de seguridad del
// proyecto (fail-closed) prohibe reusar contenido generado entre tenants — es un
// vector de fuga de datos. El cache es estrictamente por tenant: lookup y store
// exigen tenant_id y los candidatos se filtran por el (src/llm-cache.ts).
// Tabla de sistema: tenant_id NOT NULL sin default (cada entrada se escribe para
// un tenant explicito). embedding es un JSON array de floats (bge-m3, ~1024d).
db.exec(`
CREATE TABLE IF NOT EXISTS semantic_cache (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  prompt_text TEXT NOT NULL,
  embedding TEXT NOT NULL,
  response_text TEXT NOT NULL,
  model TEXT,
  created_at INTEGER,
  last_hit_at INTEGER,
  hits INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_semantic_cache_tenant_created ON semantic_cache(tenant_id, created_at);
`);

// Tablas de datos de tenant: llevan tenant_id TEXT NOT NULL DEFAULT 'default'.
// La clasificacion completa (tenant / global / sistema) esta documentada en
// docs/project/BRAINSTORM-cloud-multitenant-mcp.md (slice S1) y en src/tenant.ts.
const TENANT_DATA_TABLES = [
  // Cuentas sociales y datos ligados a la cuenta
  'linkedin_accounts', 'twitter_accounts', 'facebook_accounts', 'instagram_accounts',
  'bluesky_accounts', 'tiktok_accounts', 'pinterest_accounts', 'google_business_accounts',
  'youtube_accounts', 'threads_accounts', 'mastodon_accounts', 'reddit_accounts',
  'twitch_accounts', 'whatsapp_accounts', 'telegram_accounts',
  'linkedin_analytics', 'linkedin_api_products', 'google_business_reviews', 'reviews',
  // Contenido y publicaciones
  'drafts', 'publications', 'publication_feedback', 'draft_revisions', 'draft_edit_locks',
  'generation_jobs', 'research_jobs', 'research_requests', 'research_queries', 'citations',
  'site_context', 'site_context_chunks', 'memory_vectors', 'phrases_to_avoid',
  'brand_settings', 'brand_voice_profiles', 'content_templates', 'hashtag_bank',
  'saved_replies', 'recycling_queue', 'rss_feeds', 'rss_items', 'ab_tests', 'blog_views',
  'plagiarism_checks', 'grammar_checks', 'collision_locks', 'prompts',
  // Co-edicion de borradores
  'draft_cursor_positions', 'draft_field_edits',
  // Media y generacion (imagen / video / audio)
  'media_assets', 'asset_relations', 'image_configs', 'image_compositions', 'image_variants',
  'image_generations', 'image_prompt_references', 'video_configs', 'video_jobs',
  'video_projects', 'audio_configs', 'audio_jobs',
  // Calendario, campanas y notificaciones
  'campaigns', 'scheduled_reports', 'notifications', 'wizard_progress', 'bulk_upload_jobs',
  // Email marketing
  'email_settings', 'email_providers', 'email_configs', 'email_campaigns', 'email_subscriptions',
  // Sitios web y Link in Bio
  'wordpress_sites', 'websites', 'linkinbio_pages',
  // Inteligencia social, inbox y metricas
  'social_insights', 'social_content_scores', 'predictor_models', 'seo_analyses',
  'account_health_logs', 'social_inbox_items', 'social_replies', 'social_inbox_replies',
  'social_metrics', 'kpi_goals', 'analytics_alerts', 'listening_queries',
  'listening_mentions', 'competitors', 'competitor_posts', 'narrative_reports',
  // Advocacy, ads e influencers
  'advocacy_campaigns', 'advocacy_shares', 'ad_accounts', 'ad_comments', 'ad_campaigns',
  'ad_sets', 'audience_segments', 'ad_creatives', 'ads', 'ad_metrics',
  'influencers', 'influencer_collaborations',
  // Agentes y automatizaciones
  'agent_tasks', 'agent_workflows', 'webhooks', 'webhook_integrations', 'webhook_logs',
  // UTM y ROI
  'utm_links', 'utm_metrics',
  // Billing y creditos por tenant
  'billing_accounts', 'credit_transactions', 'payments', 'provider_credit_balances',
  'provider_credit_configs', 'usage_logs',
  // API keys MCP (scoped por tenant), GDPR y backups
  'api_keys', 'gdpr_deletion_requests', 'user_data_exports', 'cookie_consent', 'backup_configs',
  // LLM BYOK por tenant (el Ollama del sistema queda solo para el dueno, slice S4/S8)
  'llm_configs',
  // SocialCore Kit
  'socialcore_kit_assets', 'socialcore_kit_campaigns',
  // Conexiones de integraciones y cola de ads (multi-tenant)
  'looker_studio_connections', 'hubspot_connections', 'salesforce_connections',
  'slack_connections', 'ads_jobs',
];

function ensureTenantIdColumn(table: string) {
  const exists = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
    .get(table);
  if (!exists) return;
  const info = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (info.some((c) => c.name === 'tenant_id')) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default'`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_${table}_tenant_id ON ${table}(tenant_id);`);
}

for (const table of TENANT_DATA_TABLES) {
  ensureTenantIdColumn(table);
}

// users pertenece a un tenant (nullable): NULL = dueno (solo user id=1). Los demas
// usuarios existentes se asignan al tenant 'default' para no dejar usuarios huerfanos
// (fail-closed: un usuario sin tenant que no sea el dueno queda denegado).
const usersInfo = db.prepare('PRAGMA table_info(users)').all() as { name: string }[];
if (!usersInfo.some((c) => c.name === 'tenant_id')) {
  db.exec('ALTER TABLE users ADD COLUMN tenant_id TEXT');
}
db.exec("UPDATE users SET tenant_id = 'default' WHERE tenant_id IS NULL AND id != 1");

// Email del admin principal: recolectado por el wizard general (users ya existe
// en instalaciones previas sin esta columna).
const usersCols = db.prepare('PRAGMA table_info(users)').all() as { name: string }[];
if (!usersCols.some((c) => c.name === 'email')) {
  db.exec('ALTER TABLE users ADD COLUMN email TEXT');
}
// TOTP single-use (1013 MED): last accepted time-step per user (anti-replay).
if (!usersCols.some((c) => c.name === 'totp_last_step')) {
  db.exec('ALTER TABLE users ADD COLUMN totp_last_step INTEGER');
}

// S9 (slice 2FA all-levels, contrato docs/contracts/2fa_all_levels_v1.md):
// factores TOTP con secreto cifrado, estado de intentos/lockout/grace,
// marcas de step-up por sesión y audit trail. Kill switch AUTH_2FA_ENFORCE.
db.exec(`
  CREATE TABLE IF NOT EXISTS twofa_factors (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    secret_encrypted TEXT NOT NULL,
    enrolled_at TEXT NOT NULL,
    backup_code_hashes TEXT NOT NULL DEFAULT '[]',
    method TEXT NOT NULL DEFAULT 'totp'
  );

  CREATE TABLE IF NOT EXISTS twofa_user_state (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT,
    grace_started_at TEXT,
    grace_logins INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS twofa_stepups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    session_hash TEXT NOT NULL,
    verified_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_twofa_stepups_user_action ON twofa_stepups(user_id, action, session_hash);
  CREATE INDEX IF NOT EXISTS idx_twofa_stepups_expires_at ON twofa_stepups(expires_at);

  CREATE TABLE IF NOT EXISTS twofa_audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event TEXT NOT NULL,
    actor_id INTEGER,
    actor_username TEXT,
    tenant_id TEXT,
    role TEXT,
    result TEXT NOT NULL DEFAULT 'ok',
    details TEXT,
    ip TEXT,
    ts TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_twofa_audit_event ON twofa_audit_log(event);
  CREATE INDEX IF NOT EXISTS idx_twofa_audit_ts ON twofa_audit_log(ts);
`);

// CW-84 BYOK: LLM provider override per tenant. The API key is stored
// encrypted (enc:... via crypto.ts) and never leaves the server in plaintext;
// the panel UI only shows a masked preview (last 4 chars). byok_events is the
// tenant-scoped audit trail (auto-disable on 401/403, verifications, toggles)
// and llm_provider_usage the per-tenant/per-provider call counter.
db.exec(`
  CREATE TABLE IF NOT EXISTS tenant_llm_overrides (
    tenant_id TEXT PRIMARY KEY,
    provider TEXT NOT NULL CHECK(provider IN ('openrouter', 'openai', 'anthropic', 'gemini', 'ollama', 'custom')),
    api_key_encrypted TEXT NOT NULL DEFAULT '',
    base_url TEXT NOT NULL DEFAULT '',
    model_default TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 0,
    verified_at TEXT,
    last_error TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS byok_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL,
    event TEXT NOT NULL CHECK(event IN ('enabled', 'disabled', 'auth_failed', 'verified', 'verification_failed', 'cleared')),
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_byok_events_tenant ON byok_events(tenant_id, created_at);

  CREATE TABLE IF NOT EXISTS llm_provider_usage (
    tenant_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    calls INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (tenant_id, provider)
  );

  CREATE TABLE IF NOT EXISTS llm_cost_usage (
    provider TEXT NOT NULL,
    month TEXT NOT NULL,
    cost_usd REAL NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (provider, month)
  );
`);

// CW-82 onboarding wizard end-to-end (slice S6): state of each client
// provisioning run so the wizard is re-executable without duplicating work.
// tenant_slug is the idempotency anchor (UNIQUE): re-submitting the same
// slug resumes the same run. steps_json holds the per-step state machine
// (pending/done/failed/manual) of src/onboarding.ts.
db.exec(`
  CREATE TABLE IF NOT EXISTS onboarding_runs (
    id TEXT PRIMARY KEY,
    tenant_slug TEXT NOT NULL UNIQUE,
    customer_name TEXT NOT NULL,
    plan TEXT NOT NULL,
    admin_email TEXT NOT NULL,
    steps_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'in_progress' CHECK(status IN ('in_progress', 'pending_action', 'completed')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// CW-83 agent scope over Odoo + append-only audit log: every Odoo tool
// execution (agent or human, success or error, run or abstention) lands in
// one append-only row. The app only inserts and lists; no update/delete.
db.exec(`
  CREATE TABLE IF NOT EXISTS agent_audit_log (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    run_id TEXT,
    goal_id TEXT,
    tool TEXT NOT NULL,
    scope TEXT NOT NULL CHECK(scope IN ('crm', 'ventas', 'suscripciones', 'out_of_scope', 'home')),
    kind TEXT NOT NULL CHECK(kind IN ('read', 'write', 'abstain')),
    args_json TEXT NOT NULL DEFAULT '{}',
    result_json TEXT NOT NULL DEFAULT '{}',
    result TEXT NOT NULL CHECK(result IN ('success', 'error', 'abstained', 'pending_approval')),
    actor TEXT NOT NULL CHECK(actor IN ('agent', 'human')),
    actor_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_agent_audit_tenant_time ON agent_audit_log(tenant_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_agent_audit_scope ON agent_audit_log(scope);
  CREATE INDEX IF NOT EXISTS idx_agent_audit_actor ON agent_audit_log(actor);
`);

// CW-138: ampliar el CHECK de scope con 'home' (auditoría del home agéntico).
// Rebuild idempotente: los CHECK de SQLite no se alteran in-place.
function agentAuditSupportsHomeScope(): boolean {
  const row = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'agent_audit_log'`)
    .get() as { sql: string } | undefined;
  return !!row && row.sql.includes(`'home'`);
}

if (!agentAuditSupportsHomeScope()) {
  console.log('[Migration] Ampliando CHECK de scope en agent_audit_log para home (CW-138)...');
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`
    BEGIN TRANSACTION;
    CREATE TABLE agent_audit_log_new (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      run_id TEXT,
      goal_id TEXT,
      tool TEXT NOT NULL,
      scope TEXT NOT NULL CHECK(scope IN ('crm', 'ventas', 'suscripciones', 'out_of_scope', 'home')),
      kind TEXT NOT NULL CHECK(kind IN ('read', 'write', 'abstain')),
      args_json TEXT NOT NULL DEFAULT '{}',
      result_json TEXT NOT NULL DEFAULT '{}',
      result TEXT NOT NULL CHECK(result IN ('success', 'error', 'abstained', 'pending_approval')),
      actor TEXT NOT NULL CHECK(actor IN ('agent', 'human')),
      actor_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO agent_audit_log_new SELECT * FROM agent_audit_log;
    DROP TABLE agent_audit_log;
    ALTER TABLE agent_audit_log_new RENAME TO agent_audit_log;
    CREATE INDEX IF NOT EXISTS idx_agent_audit_tenant_time ON agent_audit_log(tenant_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_agent_audit_scope ON agent_audit_log(scope);
    CREATE INDEX IF NOT EXISTS idx_agent_audit_actor ON agent_audit_log(actor);
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON;');
}

// A1 (red-team IDOR): aislamiento por tenant en drafts / campaigns /
// brand_voice_profiles. Las filas existentes quedan en el tenant 'default'
// (el del dueno), que es exactamente el alcance que veian antes del fix.
for (const table of ['drafts', 'campaigns', 'brand_voice_profiles']) {
  try {
    db.exec(`ALTER TABLE ${table} ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default'`);
    console.log(`[Migration] ${table}.tenant_id agregada.`);
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      console.error(`Migration error (${table}.tenant_id):`, e.message);
      process.exit(1);
    }
  }
  db.exec(`CREATE INDEX IF NOT EXISTS idx_${table}_tenant_id ON ${table}(tenant_id)`);
}

// CW-172 (launch wizard): imagen por variante elegida en la ventana Lanzar.
// publications.image_path pisa la hero_image heredada del borrador al publicar
// (programado o inmediato); email_campaigns.header_image es el hero del email.
for (const [table, column, ddl] of [
  ['publications', 'image_path', 'ALTER TABLE publications ADD COLUMN image_path TEXT;'],
  ['email_campaigns', 'header_image', 'ALTER TABLE email_campaigns ADD COLUMN header_image TEXT;'],
] as const) {
  try {
    db.exec(ddl);
    console.log(`[Migration] ${table}.${column} agregada.`);
  } catch (e: any) {
    if (!e.message?.includes('duplicate column')) {
      console.error(`Migration error (${table}.${column}):`, e.message);
      process.exit(1);
    }
  }
}

// Checkpoint WAL into the main DB file before closing. test-setup.ts copies
// database/panel-test.db per worker with copyFileSync (main file only); any
// page still living in the -wal would be missing from worker copies and cause
// "no such table" errors for tables created late in this migration.
db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
console.log('Migration completed successfully.');
db.close();

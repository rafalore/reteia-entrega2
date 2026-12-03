# ERD generado — panel Reteia

> ⚠️ **ARCHIVO GENERADO** — No editar a mano. Se regenera con:
> `bun scripts/generate-erd.ts`
>
> Fuente: `/home/claude/comway-FINAL/panel/database/panel.db` (solo lectura) — generado el 2026-09-21T04:01:24.293Z.
> Tablas: 182 · Columnas: 1942 · Claves foráneas: 111.

## Diagrama completo

```mermaid
erDiagram
    ab_tests {
        TEXT id PK
        TEXT name
        TEXT hypothesis
        TEXT status
        TEXT metric
        INTEGER winner_draft_id FK
        TEXT started_at
        TEXT ended_at
        TEXT created_at
        TEXT updated_at
        TEXT subject_type
        INTEGER subject_id
        INTEGER winner_ad_id FK
        TEXT tenant_id
    }
    account_health_logs {
        INTEGER id PK
        TEXT channel
        INTEGER account_id
        TEXT status
        TEXT scopes_json
        TEXT expires_at
        TEXT error_message
        TEXT checked_at
        TEXT tenant_id
    }
    ad_accounts {
        INTEGER id PK
        TEXT channel
        TEXT network_account_id
        TEXT ad_account_id
        TEXT access_token
        TEXT status
        TEXT metadata
        TEXT last_error
        INTEGER created_by FK
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    ad_campaigns {
        INTEGER id PK
        INTEGER ad_account_id FK
        TEXT external_campaign_id
        TEXT name
        TEXT objective
        TEXT status
        REAL budget_amount
        TEXT budget_type
        TEXT start_date
        TEXT end_date
        TEXT bid_strategy
        TEXT network
        TEXT metadata
        TEXT sync_error
        INTEGER created_by FK
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    ad_comments {
        INTEGER id PK
        INTEGER ad_account_id FK
        TEXT external_comment_id
        TEXT ad_id
        TEXT post_id
        TEXT author_name
        TEXT author_id
        TEXT message
        TEXT parent_id
        TEXT status
        TEXT replied_text
        TEXT replied_at
        TEXT raw_json
        TEXT fetched_at
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    ad_creatives {
        INTEGER id PK
        INTEGER ad_account_id FK
        TEXT name
        TEXT network
        TEXT creative_type
        TEXT asset_ids_json
        TEXT title
        TEXT body
        TEXT call_to_action
        TEXT url
        TEXT metadata
        TEXT external_creative_id
        TEXT status
        INTEGER created_by FK
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    ad_metrics {
        INTEGER id PK
        INTEGER ad_id FK
        INTEGER campaign_id FK
        INTEGER adset_id FK
        TEXT metric_date
        TEXT network
        INTEGER impressions
        INTEGER clicks
        REAL spend
        INTEGER conversions
        REAL ctr
        REAL cpc
        REAL cpm
        INTEGER reach
        REAL frequency
        INTEGER video_views
        INTEGER engagement
        TEXT raw_json
        TEXT fetched_at
        TEXT tenant_id
    }
    ad_rate_limit_state {
        TEXT platform PK
        TEXT bucket PK
        INTEGER remaining
        TEXT reset_at
        TEXT updated_at
    }
    ad_sets {
        INTEGER id PK
        INTEGER campaign_id FK
        TEXT external_adset_id
        TEXT name
        TEXT status
        TEXT targeting_json
        INTEGER audience_id FK
        REAL budget_amount
        REAL bid_amount
        TEXT optimization_goal
        TEXT placement_json
        TEXT sync_error
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    ads {
        INTEGER id PK
        INTEGER ad_set_id FK
        INTEGER creative_id FK
        TEXT external_ad_id
        TEXT name
        TEXT status
        TEXT tracking_url
        TEXT metadata
        INTEGER created_by FK
        TEXT created_at
        TEXT updated_at
        TEXT ab_test_id
        INTEGER ab_variant
        TEXT tenant_id
    }
    ads_jobs {
        INTEGER id PK
        TEXT type
        TEXT platform
        TEXT payload_json
        TEXT status
        INTEGER retries
        TEXT error
        TEXT run_after
        TEXT created_at
        TEXT updated_at
    }
    advocacy_campaigns {
        INTEGER id PK
        TEXT name
        INTEGER draft_id FK
        TEXT status
        TEXT instructions
        TEXT scheduled_window_start
        TEXT scheduled_window_end
        TEXT rewards
        INTEGER created_by FK
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    advocacy_shares {
        INTEGER id PK
        INTEGER campaign_id FK
        INTEGER user_id FK
        TEXT account_channel
        INTEGER account_id
        TEXT variant_content
        TEXT status
        TEXT scheduled_at
        TEXT external_url
        INTEGER engagement_estimate
        INTEGER publication_id FK
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    agent_goals {
        TEXT id PK
        TEXT tenant_id
        TEXT title
        TEXT description
        TEXT objective
        TEXT channels_json
        TEXT constraints_json
        TEXT tone
        TEXT brand_context_ref
        TEXT preset
        TEXT status
        TEXT plan_json
        TEXT dialogue_json
        TEXT created_by
        TEXT created_at
        TEXT updated_at
    }
    agent_roles {
        TEXT tenant_id PK
        TEXT role PK
        TEXT config_json
        INTEGER enabled
        TEXT preset
        TEXT created_at
        TEXT updated_at
    }
    agent_runs {
        TEXT id PK
        TEXT tenant_id
        TEXT goal_id
        TEXT status
        TEXT preset
        TEXT budget_json
        TEXT idempotency_key
        TEXT created_at
        TEXT updated_at
    }
    agent_tasks {
        INTEGER id PK
        INTEGER user_id FK
        TEXT task_type
        TEXT title
        TEXT prompt
        TEXT params
        TEXT status
        TEXT result
        TEXT logs
        INTEGER approved
        TEXT error_message
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    agent_workflows {
        INTEGER id PK
        INTEGER user_id FK
        INTEGER campaign_id FK
        TEXT status
        TEXT current_step
        TEXT steps_json
        TEXT result_json
        INTEGER requires_approval
        TEXT approved_by
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    analytics_alerts {
        INTEGER id PK
        TEXT kpi_key
        TEXT condition
        REAL threshold
        INTEGER enabled
        TEXT last_triggered_at
        TEXT created_at
        TEXT updated_at
        INTEGER is_read
        TEXT tenant_id
    }
    api_keys {
        INTEGER id PK
        TEXT name
        TEXT key_hash
        TEXT scopes
        INTEGER is_active
        TEXT last_used_at
        INTEGER created_by FK
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    app_settings {
        TEXT key PK
        TEXT value
        TEXT updated_at
    }
    approval_memory {
        TEXT id PK
        TEXT tenant_id
        TEXT run_id
        TEXT node_id
        TEXT decision
        TEXT reason
        TEXT created_at
    }
    asset_relations {
        INTEGER id PK
        TEXT source_type
        INTEGER source_id
        TEXT target_type
        INTEGER target_id
        TEXT relation_type
        TEXT created_at
        TEXT tenant_id
    }
    audience_segments {
        INTEGER id PK
        INTEGER ad_account_id FK
        TEXT name
        TEXT network
        TEXT audience_type
        TEXT source_json
        TEXT external_audience_id
        INTEGER size_estimate
        TEXT status
        INTEGER created_by FK
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    audio_configs {
        INTEGER id PK
        TEXT provider
        TEXT name
        TEXT api_key
        TEXT endpoint
        TEXT model
        INTEGER sort_order
        INTEGER is_default
        INTEGER is_active
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    audio_jobs {
        INTEGER id PK
        INTEGER draft_id FK
        INTEGER post_id
        INTEGER config_id FK
        TEXT provider
        TEXT status
        TEXT prompt
        TEXT audio_url
        TEXT local_path
        INTEGER duration
        TEXT error
        TEXT created_at
        TEXT updated_at
        TEXT metadata
        INTEGER video_project_id FK
        TEXT tenant_id
    }
    audit_logs {
        INTEGER id PK
        INTEGER user_id FK
        TEXT username
        TEXT action
        TEXT resource
        TEXT resource_id
        TEXT details
        TEXT ip_address
        TEXT created_at
    }
    backup_configs {
        INTEGER id PK
        TEXT provider
        TEXT name
        TEXT host
        INTEGER port
        TEXT username
        TEXT password
        TEXT private_key
        TEXT bucket
        TEXT path
        TEXT region
        INTEGER enabled
        TEXT last_backup_at
        TEXT last_error
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    billing_accounts {
        INTEGER id PK
        TEXT name
        TEXT email
        TEXT plan_name
        REAL monthly_amount
        TEXT currency
        TEXT status
        TEXT next_billing_date
        TEXT external_billing_id
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    billing_pricing_tiers {
        INTEGER id PK
        INTEGER min_accounts
        INTEGER max_accounts
        REAL monthly_price
        TEXT currency
        TEXT description
        INTEGER is_active
        TEXT created_at
    }
    blackboard_entries {
        TEXT run_id PK
        TEXT tenant_id
        TEXT key PK
        TEXT value_json
        TEXT ttl_expires_at
        TEXT created_at
    }
    blog_views {
        INTEGER id PK
        TEXT article_slug
        TEXT view_date
        TEXT referrer
        TEXT ip_hash
        TEXT created_at
        TEXT tenant_id
    }
    bluesky_accounts {
        INTEGER id PK
        TEXT handle
        TEXT app_password
        TEXT access_token
        TEXT did
        TEXT service
        TEXT status
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    brand_knowledge_base {
        INTEGER id PK
        INTEGER company_id
        TEXT identity
        TEXT audience
        TEXT tone
        TEXT differentiators
        TEXT glossary
        TEXT forbidden_phrases
        TEXT claims
        TEXT visual_style
        TEXT sources_summary
        TEXT status
        TEXT created_at
        TEXT updated_at
    }
    brand_settings {
        INTEGER id PK
        TEXT key
        TEXT value
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    brand_voice_profiles {
        INTEGER id PK
        INTEGER brand_id FK
        TEXT name
        TEXT description
        TEXT tone_words
        TEXT forbidden_words
        TEXT example_phrases
        TEXT example_drafts
        TEXT generated_rules
        INTEGER is_active
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    bulk_upload_jobs {
        INTEGER id PK
        TEXT filename
        INTEGER total_rows
        INTEGER success_rows
        INTEGER error_rows
        TEXT errors_json
        TEXT status
        INTEGER created_by FK
        TEXT created_at
        TEXT tenant_id
    }
    campaigns {
        INTEGER id PK
        TEXT name
        TEXT description
        TEXT objective
        TEXT target_audience
        TEXT keywords
        TEXT status
        INTEGER desired_posts
        INTEGER posts_created
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    case_studies {
        INTEGER id PK
        TEXT title
        TEXT client_name
        TEXT industry
        TEXT challenge
        TEXT solution
        TEXT results_json
        TEXT quote
        TEXT author
        TEXT role
        TEXT logo_url
        INTEGER featured
        TEXT country
        TEXT created_at
        TEXT updated_at
    }
    citations {
        INTEGER id PK
        INTEGER draft_id FK
        TEXT source_url
        TEXT title
        TEXT snippet
        TEXT format
        TEXT created_at
        TEXT tenant_id
    }
    collision_locks {
        INTEGER id PK
        TEXT resource_type
        TEXT resource_id
        INTEGER locked_by FK
        TEXT locked_at
        TEXT expires_at
        TEXT session_id
        TEXT tenant_id
    }
    competitor_posts {
        INTEGER id PK
        INTEGER competitor_id FK
        TEXT external_url
        TEXT title
        TEXT content
        TEXT published_at
        TEXT network
        REAL engagement_estimate
        TEXT hashtags
        TEXT raw_json
        TEXT fetched_at
        TEXT created_at
        TEXT tenant_id
    }
    competitor_posts_legacy {
        INTEGER id PK
        INTEGER competitor_id FK
        TEXT external_id
        TEXT content
        REAL engagement_score
        TEXT posted_at
        TEXT url
        TEXT raw_json
        TEXT fetched_at
    }
    competitor_profiles_legacy {
        INTEGER id PK
        TEXT name
        TEXT channel
        TEXT handle
        TEXT profile_url
        TEXT rss_url
        TEXT notes
        INTEGER is_active
        TEXT created_at
        TEXT updated_at
    }
    competitors {
        INTEGER id PK
        TEXT name
        TEXT website
        TEXT rss_url
        TEXT social_handles
        TEXT keywords
        INTEGER is_active
        TEXT notes
        INTEGER created_by FK
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    content_templates {
        INTEGER id PK
        TEXT name
        TEXT network
        TEXT industry
        TEXT objective
        TEXT tone
        TEXT prompt_template
        TEXT variables_json
        INTEGER is_default
        INTEGER created_by FK
        INTEGER usage_count
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    cookie_consent {
        INTEGER id PK
        TEXT consent_id
        TEXT preferences_json
        TEXT ip_address
        TEXT user_agent
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    credit_packages {
        INTEGER id PK
        TEXT name
        REAL credits
        REAL price
        TEXT currency
        INTEGER is_active
        TEXT created_at
    }
    credit_transactions {
        INTEGER id PK
        INTEGER billing_account_id FK
        REAL amount
        TEXT type
        TEXT concept
        TEXT related_entity_type
        INTEGER related_entity_id
        REAL balance_after
        TEXT created_at
        TEXT tenant_id
    }
    data_retention_policies {
        INTEGER id PK
        TEXT table_name
        INTEGER retention_days
        TEXT purpose
        TEXT legal_basis
        INTEGER automatic_deletion
        TEXT created_at
        TEXT updated_at
    }
    draft_cursor_positions {
        INTEGER id PK
        INTEGER draft_id FK
        INTEGER user_id FK
        TEXT username
        TEXT cursor_range
        TEXT updated_at
        TEXT tenant_id
    }
    draft_edit_locks {
        INTEGER id PK
        INTEGER draft_id FK
        INTEGER user_id FK
        TEXT username
        TEXT locked_at
        TEXT expires_at
        TEXT updated_at
        TEXT tenant_id
    }
    draft_field_edits {
        INTEGER id PK
        INTEGER draft_id FK
        INTEGER user_id FK
        TEXT username
        TEXT field_name
        TEXT value
        TEXT applied_at
        TEXT tenant_id
    }
    draft_revisions {
        INTEGER id PK
        INTEGER draft_id FK
        TEXT title
        TEXT content
        TEXT hero_image
        TEXT hero_alt
        TEXT category
        TEXT country
        TEXT changed_by
        TEXT created_at
        TEXT content_html
        TEXT tenant_id
    }
    drafts {
        INTEGER id PK
        TEXT title
        TEXT content
        TEXT content_type
        TEXT tone
        TEXT keywords
        TEXT target
        TEXT status
        TEXT created_at
        TEXT updated_at
        TEXT hero_image
        TEXT hero_alt
        TEXT category
        TEXT country
        TEXT ab_test_id
        INTEGER ab_variant
        TEXT network
        TEXT reference_image
        TEXT edit_instruction
        TEXT approved_by
        INTEGER campaign_id FK
        INTEGER campaign_order
        INTEGER is_thread_post
        INTEGER thread_parent_id FK
        INTEGER thread_order
        TEXT content_html
        TEXT tenant_id
    }
    email_campaigns {
        INTEGER id PK
        INTEGER draft_id FK
        TEXT subject
        TEXT subject_variants
        TEXT audience_json
        INTEGER provider_id FK
        TEXT status
        TEXT scheduled_at
        TEXT sent_at
        TEXT metrics
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    email_configs {
        INTEGER id PK
        TEXT name
        TEXT provider
        TEXT api_key_encrypted
        TEXT endpoint
        TEXT from_name
        TEXT from_email
        INTEGER is_default
        INTEGER enabled
        TEXT test_sent_at
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    email_providers {
        INTEGER id PK
        TEXT provider
        TEXT name
        TEXT api_key
        TEXT endpoint
        TEXT region
        TEXT from_address
        TEXT from_name
        INTEGER sort_order
        INTEGER is_default
        INTEGER is_active
        TEXT metadata
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    email_settings {
        INTEGER id PK
        TEXT smtp_host
        INTEGER smtp_port
        TEXT smtp_user
        TEXT smtp_pass
        INTEGER smtp_secure
        TEXT from_address
        TEXT from_name
        INTEGER enabled
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    email_subscriptions {
        INTEGER id PK
        TEXT email
        TEXT name
        TEXT events
        INTEGER enabled
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    entitlement_snapshots {
        TEXT tenant_id PK
        TEXT payload
        TEXT fetched_at
    }
    facebook_accounts {
        INTEGER id PK
        TEXT name
        TEXT page_id
        TEXT page_access_token
        TEXT user_access_token
        TEXT refresh_token
        TEXT expires_at
        TEXT scopes
        TEXT metadata
        TEXT status
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    feature_overrides {
        TEXT feature PK
        INTEGER enabled
        TEXT updated_at
    }
    gdpr_deletion_requests {
        INTEGER id PK
        INTEGER user_id FK
        TEXT status
        TEXT notes
        TEXT created_at
        TEXT completed_at
        INTEGER completed_by FK
        TEXT tenant_id
    }
    generation_jobs {
        INTEGER id PK
        INTEGER user_id FK
        TEXT topic
        TEXT format
        TEXT status
        TEXT params
        TEXT post_result
        TEXT article_result
        TEXT error_message
        TEXT created_at
        TEXT updated_at
        TEXT image_result
        TEXT tenant_id
    }
    google_business_accounts {
        INTEGER id PK
        TEXT name
        TEXT location_id
        TEXT account_email
        TEXT access_token
        TEXT refresh_token
        TEXT expires_at
        TEXT scopes
        TEXT metadata
        TEXT status
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    google_business_reviews {
        INTEGER id PK
        INTEGER account_id FK
        TEXT external_review_id
        TEXT author_name
        TEXT author_photo_url
        INTEGER rating
        TEXT comment
        TEXT reply_text
        TEXT replied_at
        TEXT review_date
        TEXT status
        TEXT raw_json
        TEXT fetched_at
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    grammar_checks {
        INTEGER id PK
        INTEGER draft_id FK
        TEXT issues_json
        TEXT provider
        TEXT created_at
        TEXT tenant_id
    }
    hashtag_bank {
        INTEGER id PK
        TEXT tag
        TEXT category
        TEXT network
        TEXT country
        INTEGER usage_count
        REAL score
        INTEGER is_active
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    help_progress {
        INTEGER id PK
        INTEGER user_id FK
        TEXT checklist_key
        INTEGER completed
        TEXT updated_at
    }
    hubspot_connections {
        INTEGER id PK
        TEXT name
        TEXT client_id
        TEXT client_secret_encrypted
        TEXT access_token_encrypted
        TEXT refresh_token_encrypted
        TEXT portal_id
        TEXT scopes
        TEXT redirect_uri
        TEXT webhook_secret_encrypted
        INTEGER enabled
        TEXT status
        TEXT last_tested_at
        TEXT created_at
        TEXT updated_at
    }
    image_compositions {
        INTEGER id PK
        TEXT name
        TEXT base_image_path
        INTEGER width
        INTEGER height
        TEXT layers
        TEXT output_path
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    image_configs {
        INTEGER id PK
        TEXT provider
        TEXT name
        TEXT api_key
        TEXT endpoint
        TEXT model
        TEXT size
        INTEGER steps
        INTEGER sort_order
        INTEGER is_default
        INTEGER is_active
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    image_generations {
        INTEGER id PK
        INTEGER user_id FK
        TEXT prompt
        TEXT result_path
        TEXT status
        TEXT error_message
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    image_prompt_references {
        INTEGER id PK
        TEXT prompt_name
        TEXT filename
        TEXT original_name
        TEXT description
        INTEGER sort_order
        TEXT created_at
        TEXT tenant_id
    }
    image_variants {
        INTEGER id PK
        TEXT master_path
        TEXT network
        TEXT variant_path
        TEXT created_at
        TEXT tenant_id
    }
    influencer_collaborations {
        INTEGER id PK
        INTEGER influencer_id FK
        TEXT campaign_name
        INTEGER draft_id FK
        TEXT status
        TEXT deliverables
        TEXT due_date
        REAL cost
        TEXT notes
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    influencers {
        INTEGER id PK
        TEXT name
        TEXT email
        TEXT phone
        TEXT niche
        TEXT location
        INTEGER followers_estimate
        REAL engagement_estimate
        TEXT notes
        TEXT tags
        TEXT status
        TEXT social_handles
        TEXT rate_currency
        REAL rate_amount
        INTEGER created_by FK
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    instagram_accounts {
        INTEGER id PK
        TEXT name
        TEXT instagram_id
        TEXT page_id
        TEXT access_token
        TEXT metadata
        TEXT status
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    instance_commands {
        INTEGER id PK
        INTEGER instance_id FK
        TEXT command_type
        TEXT payload_json
        TEXT status
        TEXT error_message
        TEXT created_at
        TEXT updated_at
        TEXT executed_at
    }
    jobs {
        TEXT id PK
        TEXT tenant_id
        TEXT type
        TEXT payload
        TEXT status
        INTEGER attempts
        INTEGER max_attempts
        INTEGER run_at
        INTEGER created_at
        INTEGER started_at
        INTEGER finished_at
        TEXT last_error
    }
    knowledge_connectors {
        INTEGER id PK
        INTEGER company_id
        TEXT type
        TEXT name
        TEXT config
        TEXT status
        TEXT last_sync_at
        TEXT last_error
        TEXT created_at
    }
    knowledge_sources {
        INTEGER id PK
        INTEGER company_id
        TEXT type
        TEXT uri
        TEXT extracted_text
        TEXT status
        TEXT created_at
    }
    kpi_goals {
        INTEGER id PK
        TEXT kpi_key
        REAL goal_value
        TEXT goal_type
        INTEGER enabled
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    linkedin_accounts {
        INTEGER id PK
        TEXT account_type
        TEXT name
        TEXT linkedin_id
        TEXT profile_url
        TEXT access_token
        TEXT refresh_token
        TEXT expires_at
        TEXT scopes
        TEXT status
        TEXT created_at
        TEXT updated_at
        TEXT organization_urn
        TEXT tenant_id
    }
    linkedin_analytics {
        INTEGER id PK
        INTEGER publication_id FK
        INTEGER likes
        INTEGER comments
        INTEGER shares
        INTEGER impressions
        INTEGER clicks
        TEXT raw_json
        TEXT fetched_at
        TEXT tenant_id
    }
    linkedin_api_products {
        INTEGER id PK
        TEXT product_name
        TEXT status
        TEXT requested_at
        TEXT approved_at
        TEXT expires_at
        TEXT renewal_url
        TEXT notes
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    linkinbio_pages {
        INTEGER id PK
        TEXT slug
        TEXT title
        TEXT subtitle
        TEXT avatar_url
        INTEGER is_active
        TEXT theme
        TEXT links
        TEXT social_links
        INTEGER show_social_icons
        INTEGER show_recent_posts
        INTEGER created_by FK
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    listening_mentions {
        INTEGER id PK
        INTEGER query_id FK
        TEXT network
        TEXT external_item_id
        TEXT author_name
        TEXT author_handle
        TEXT content
        TEXT url
        TEXT published_at
        TEXT sentiment
        REAL sentiment_score
        TEXT raw_json
        TEXT fetched_at
        TEXT created_at
        TEXT tenant_id
    }
    listening_queries {
        INTEGER id PK
        TEXT name
        TEXT query
        TEXT networks
        TEXT status
        INTEGER created_by
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    llm_calls {
        TEXT id PK
        TEXT run_id
        TEXT tenant_id
        TEXT agent_role
        TEXT provider
        TEXT model
        INTEGER tokens_in
        INTEGER tokens_out
        INTEGER latency_ms
        REAL cost_usd
        TEXT idempotency_key
        TEXT created_at
    }
    llm_configs {
        INTEGER id PK
        TEXT provider
        TEXT name
        TEXT endpoint
        TEXT api_key
        TEXT model
        REAL temperature
        INTEGER max_tokens
        INTEGER sort_order
        INTEGER is_default
        INTEGER is_active
        TEXT created_at
        TEXT updated_at
        INTEGER is_local
        REAL cost_cap_usd
        INTEGER timeout_ms
        INTEGER retries
        TEXT tenant_id
    }
    login_attempts {
        INTEGER id PK
        TEXT ip_address
        TEXT username
        TEXT attempted_at
        INTEGER success
    }
    looker_studio_connections {
        INTEGER id PK
        TEXT name
        TEXT project_id
        TEXT report_id
        TEXT data_source_id
        TEXT embed_url
        TEXT client_id_encrypted
        TEXT client_secret_encrypted
        TEXT redirect_uri
        TEXT refresh_token_encrypted
        TEXT access_token_encrypted
        TEXT token_expires_at
        TEXT scopes
        TEXT status
        TEXT last_error
        TEXT last_tested_at
        INTEGER enabled
        TEXT created_at
        TEXT updated_at
    }
    mastodon_accounts {
        INTEGER id PK
        TEXT name
        TEXT username
        TEXT instance_url
        TEXT access_token
        TEXT client_id
        TEXT client_secret
        TEXT scopes
        TEXT status
        TEXT profile_url
        TEXT metadata
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    mcp_action_audit {
        INTEGER id PK
        TEXT tool
        TEXT tenant_id
        TEXT idempotency_key
        TEXT actor
        TEXT payload
        TEXT result
        TEXT created_at
    }
    mcp_idempotency {
        TEXT key PK
        TEXT tool
        TEXT request_hash
        TEXT response
        INTEGER status_code
        TEXT created_at
    }
    media_assets {
        INTEGER id PK
        TEXT name
        TEXT type
        TEXT filename
        TEXT original_name
        TEXT folder
        TEXT tags
        TEXT description
        INTEGER sort_order
        TEXT created_at
        TEXT updated_at
        TEXT mime_type
        INTEGER size_bytes
        INTEGER created_by
        TEXT tenant_id
    }
    memory_vectors {
        INTEGER id PK
        TEXT source
        TEXT content
        TEXT embedding
        TEXT metadata
        TEXT created_at
        TEXT tenant_id
    }
    narrative_reports {
        INTEGER id PK
        TEXT period
        TEXT title
        TEXT summary
        TEXT content
        TEXT metrics_json
        TEXT sent_at
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    notifications {
        INTEGER id PK
        TEXT type
        TEXT title
        TEXT message
        TEXT link
        INTEGER is_read
        TEXT created_at
        TEXT tenant_id
    }
    payments {
        INTEGER id PK
        INTEGER billing_account_id FK
        REAL amount
        TEXT currency
        TEXT provider
        TEXT provider_payment_id
        TEXT status
        REAL credits_granted
        TEXT notes
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    pending_heartbeats {
        INTEGER id PK
        TEXT instance_id
        TEXT payload_json
        INTEGER attempts
        TEXT last_error
        TEXT created_at
        TEXT updated_at
    }
    permissions {
        INTEGER id PK
        TEXT name
        TEXT description
        TEXT resource
        TEXT action
        TEXT created_at
    }
    phrases_to_avoid {
        INTEGER id PK
        TEXT phrase
        TEXT category
        INTEGER is_active
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    pinterest_accounts {
        INTEGER id PK
        TEXT name
        TEXT board_id
        TEXT access_token
        TEXT refresh_token
        TEXT expires_at
        TEXT scopes
        TEXT metadata
        TEXT status
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    plagiarism_checks {
        INTEGER id PK
        INTEGER draft_id FK
        INTEGER score
        TEXT matches
        TEXT sources
        TEXT provider
        TEXT created_at
        TEXT tenant_id
    }
    predictor_models {
        INTEGER id PK
        TEXT name
        TEXT weights_json
        INTEGER is_active
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    prompt_versions {
        INTEGER id PK
        INTEGER company_id
        TEXT scope
        INTEGER version
        TEXT content
        TEXT kb_checksum
        REAL test_score
        TEXT test_report
        TEXT status
        TEXT created_at
        TEXT created_by
    }
    prompts {
        INTEGER id PK
        TEXT name
        TEXT content
        INTEGER is_default
        INTEGER is_active
        TEXT created_at
        TEXT updated_at
        TEXT category
        TEXT type
        TEXT quality_options
        TEXT tenant_id
    }
    provider_credit_balances {
        INTEGER id PK
        TEXT provider
        REAL balance
        TEXT balance_currency
        REAL usage_today
        REAL usage_month
        REAL limit_amount
        TEXT fetched_at
        TEXT raw_json
        TEXT error_message
        TEXT tenant_id
    }
    provider_credit_configs {
        INTEGER id PK
        TEXT provider
        TEXT label
        TEXT provider_type
        TEXT balance_url
        TEXT recharge_url
        TEXT api_endpoint
        TEXT api_key_reference
        INTEGER is_active
        INTEGER supports_auto_fetch
        TEXT created_at
        TEXT tenant_id
    }
    publication_feedback {
        INTEGER id PK
        INTEGER draft_id FK
        INTEGER rating
        TEXT comment
        TEXT created_by
        TEXT created_at
        TEXT tenant_id
    }
    publications {
        INTEGER id PK
        INTEGER draft_id FK
        TEXT channel
        INTEGER account_id
        INTEGER video_project_id FK
        TEXT external_id
        TEXT published_at
        TEXT scheduled_at
        TEXT status
        TEXT url
        TEXT error_message
        INTEGER view_count
        TEXT created_at
        TEXT tenant_id
    }
    quota_usage {
        TEXT tenant_id PK
        TEXT period PK
        TEXT metric PK
        INTEGER count
    }
    recycling_queue {
        INTEGER id PK
        INTEGER draft_id FK
        INTEGER original_publication_id FK
        TEXT channel
        INTEGER account_id
        TEXT status
        INTEGER interval_days
        TEXT next_run_at
        TEXT variation_prompt
        INTEGER max_repeats
        INTEGER repeat_count
        INTEGER created_by FK
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    reddit_accounts {
        INTEGER id PK
        TEXT name
        TEXT username
        TEXT client_id
        TEXT access_token
        TEXT refresh_token
        TEXT expires_at
        TEXT scopes
        TEXT status
        TEXT profile_url
        TEXT metadata
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    releases {
        INTEGER id PK
        TEXT version
        TEXT channel
        TEXT changelog
        TEXT download_url
        TEXT checksum
        TEXT signature
        TEXT required_migration_scripts
        TEXT created_at
        INTEGER is_active
    }
    research_jobs {
        INTEGER id PK
        INTEGER user_id FK
        TEXT topic
        TEXT objective
        TEXT status
        TEXT report
        TEXT plan
        INTEGER approved
        TEXT file_path
        TEXT error_message
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    research_queries {
        INTEGER id PK
        INTEGER draft_id FK
        TEXT query
        TEXT provider
        TEXT results
        TEXT created_at
        TEXT tenant_id
    }
    research_requests {
        INTEGER id PK
        TEXT topic
        TEXT scope
        TEXT status
        TEXT report
        TEXT proposed_actions
        TEXT approved_actions
        INTEGER created_by FK
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    reviews {
        INTEGER id PK
        TEXT channel
        INTEGER account_id
        TEXT external_review_id
        TEXT author_name
        TEXT author_photo_url
        INTEGER rating
        TEXT comment
        TEXT reply_text
        TEXT replied_at
        TEXT review_date
        TEXT status
        TEXT raw_json
        TEXT fetched_at
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    role_permissions {
        INTEGER role_id PK FK
        INTEGER permission_id PK FK
    }
    roles {
        INTEGER id PK
        TEXT name
        TEXT description
        INTEGER is_default
        TEXT created_at
        TEXT updated_at
    }
    rss_feeds {
        INTEGER id PK
        TEXT name
        TEXT url
        TEXT category
        TEXT keywords_filter
        INTEGER is_active
        INTEGER check_interval_minutes
        TEXT last_checked_at
        TEXT default_channel
        TEXT default_tone
        INTEGER created_by FK
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    rss_items {
        INTEGER id PK
        INTEGER feed_id FK
        TEXT guid
        TEXT title
        TEXT link
        TEXT description
        TEXT published_at
        TEXT processed_at
        INTEGER draft_id FK
        TEXT status
        TEXT raw_json
        TEXT created_at
        TEXT tenant_id
    }
    salesforce_connections {
        INTEGER id PK
        TEXT name
        TEXT client_id
        TEXT client_secret_encrypted
        TEXT access_token_encrypted
        TEXT refresh_token_encrypted
        TEXT instance_url
        TEXT username
        TEXT login_url
        TEXT scopes
        TEXT redirect_uri
        TEXT webhook_secret_encrypted
        INTEGER enabled
        TEXT status
        TEXT last_tested_at
        TEXT created_at
        TEXT updated_at
    }
    saved_replies {
        INTEGER id PK
        TEXT name
        TEXT network
        TEXT content
        TEXT placeholders
        TEXT tags
        INTEGER usage_count
        INTEGER created_by
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    scheduled_reports {
        INTEGER id PK
        TEXT report_type
        INTEGER enabled
        INTEGER hour
        INTEGER day_of_week
        TEXT subject
        TEXT last_sent_at
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    search_verifications {
        INTEGER id PK
        TEXT domain
        TEXT provider
        TEXT method
        TEXT token_encrypted
        TEXT status
        TEXT html_filename
        TEXT notes
        TEXT verified_at
        TEXT created_at
        TEXT updated_at
    }
    security_events {
        INTEGER id PK
        TEXT event_type
        TEXT severity
        TEXT ip_address
        TEXT path
        TEXT details
        TEXT created_at
    }
    semantic_cache {
        TEXT id PK
        TEXT tenant_id
        TEXT prompt_text
        TEXT embedding
        TEXT response_text
        TEXT model
        INTEGER created_at
        INTEGER last_hit_at
        INTEGER hits
    }
    seo_analyses {
        INTEGER id PK
        INTEGER draft_id FK
        TEXT keyword
        INTEGER score
        INTEGER readability_score
        TEXT recommendations_json
        TEXT gsc_data_json
        TEXT created_at
        TEXT tenant_id
    }
    site_context {
        INTEGER id PK
        TEXT source
        TEXT title
        TEXT content
        TEXT updated_at
        TEXT tenant_id
    }
    site_context_chunks {
        INTEGER id PK
        TEXT source
        INTEGER chunk_index
        TEXT content
        TEXT embedding
        TEXT updated_at
        TEXT tenant_id
    }
    sla_policies {
        TEXT tier PK
        INTEGER response_hours
        INTEGER resolution_hours
        REAL availability_target
        TEXT description
        TEXT updated_at
    }
    slack_connections {
        INTEGER id PK
        TEXT name
        TEXT app_id
        TEXT client_id
        TEXT client_secret_encrypted
        TEXT bot_token_encrypted
        TEXT user_token_encrypted
        TEXT signing_secret_encrypted
        TEXT webhook_url_encrypted
        TEXT team_id
        TEXT team_name
        TEXT channel_id
        TEXT scopes
        TEXT redirect_uri
        INTEGER enabled
        TEXT status
        TEXT last_tested_at
        TEXT created_at
        TEXT updated_at
    }
    social_content_scores {
        INTEGER id PK
        INTEGER publication_id FK
        TEXT channel
        REAL score
        TEXT factors_json
        TEXT created_at
        TEXT tenant_id
    }
    social_inbox_items {
        INTEGER id PK
        TEXT channel
        INTEGER account_id
        TEXT external_item_id
        TEXT item_type
        TEXT author_name
        TEXT author_handle
        TEXT content
        TEXT url
        TEXT status
        INTEGER replied_with_publication_id FK
        TEXT raw_json
        TEXT sentiment
        REAL sentiment_score
        TEXT priority
        TEXT suggested_reply
        TEXT fetched_at
        TEXT tenant_id
    }
    social_inbox_replies {
        INTEGER id PK
        INTEGER inbox_item_id FK
        TEXT content
        INTEGER sent_by FK
        TEXT sent_at
        TEXT status
        TEXT external_id
        TEXT error_message
        TEXT source
        TEXT tenant_id
    }
    social_insights {
        INTEGER id PK
        TEXT insight_type
        TEXT channel
        TEXT title
        TEXT description
        TEXT data_json
        TEXT generated_by
        INTEGER dismissed
        TEXT created_at
        TEXT tenant_id
    }
    social_metrics {
        INTEGER id PK
        INTEGER publication_id FK
        TEXT channel
        TEXT metric_date
        INTEGER impressions
        INTEGER reach
        INTEGER reactions
        INTEGER comments
        INTEGER shares
        INTEGER clicks
        INTEGER saves
        INTEGER followers
        TEXT raw_json
        TEXT created_at
        TEXT tenant_id
    }
    social_replies {
        INTEGER id PK
        INTEGER inbox_item_id FK
        TEXT platform
        TEXT text
        TEXT status
        TEXT error_message
        TEXT remote_post_id
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    socialcore_kit_assets {
        INTEGER id PK
        INTEGER campaign_id FK
        TEXT network
        TEXT asset_type
        TEXT content
        INTEGER media_asset_id FK
        TEXT created_at
        TEXT tenant_id
    }
    socialcore_kit_campaigns {
        INTEGER id PK
        TEXT theme
        TEXT networks
        TEXT status
        INTEGER created_by FK
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    telegram_accounts {
        INTEGER id PK
        TEXT name
        TEXT bot_token
        TEXT chat_id
        TEXT username
        TEXT status
        TEXT metadata
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    tenant_budgets {
        TEXT tenant_id PK
        TEXT period PK
        INTEGER tokens_limit
        INTEGER tokens_used
        REAL usd_limit
        REAL usd_used
        TEXT updated_at
    }
    tenants {
        TEXT id PK
        TEXT name
        TEXT slug
        TEXT status
        TEXT partner_id
        TEXT created_at
    }
    test_reports {
        INTEGER id PK
        TEXT status
        INTEGER passed
        INTEGER failed
        INTEGER skipped
        INTEGER duration_ms
        REAL coverage_percent
        REAL coverage_functions_percent
        REAL coverage_lines_percent
        INTEGER files_tested
        INTEGER files_total
        TEXT summary_json
        TEXT files_json
        TEXT flaky_tests_json
        TEXT html_report
        TEXT lcov_report
        TEXT raw_stdout
        TEXT raw_stderr
        TEXT started_at
        TEXT finished_at
        TEXT tests_json
    }
    threads_accounts {
        INTEGER id PK
        TEXT name
        TEXT username
        TEXT threads_id
        TEXT access_token
        TEXT refresh_token
        TEXT expires_at
        TEXT scopes
        TEXT status
        TEXT profile_url
        TEXT metadata
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    tiktok_accounts {
        INTEGER id PK
        TEXT name
        TEXT open_id
        TEXT access_token
        TEXT refresh_token
        TEXT expires_at
        TEXT scopes
        TEXT metadata
        TEXT status
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    trigger_definitions {
        TEXT id PK
        TEXT tenant_id
        TEXT name
        TEXT type
        INTEGER enabled
        TEXT goal_id
        INTEGER autonomy_level
        TEXT config_json
        TEXT denied_actions_json
        TEXT webhook_token
        TEXT last_fired_at
        TEXT next_fire_at
        TEXT created_at
        TEXT updated_at
    }
    trigger_events {
        TEXT id PK
        TEXT tenant_id
        TEXT trigger_id
        TEXT type
        TEXT status
        TEXT payload_json
        TEXT goal_id
        TEXT run_id
        TEXT created_at
    }
    tutorial_progress {
        INTEGER user_id PK FK
        INTEGER tutorial_id PK FK
        INTEGER progress_pct
        TEXT completed_at
        TEXT updated_at
    }
    twitch_accounts {
        INTEGER id PK
        TEXT name
        TEXT client_id
        TEXT client_secret
        TEXT access_token
        TEXT refresh_token
        TEXT broadcaster_id
        TEXT login
        TEXT scopes
        TEXT status
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    twitter_accounts {
        INTEGER id PK
        TEXT account_type
        TEXT name
        TEXT username
        TEXT access_token
        TEXT refresh_token
        TEXT expires_at
        TEXT status
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    twofa_audit_log {
        INTEGER id PK
        TEXT event
        INTEGER actor_id
        TEXT actor_username
        TEXT tenant_id
        TEXT role
        TEXT result
        TEXT details
        TEXT ip
        TEXT ts
    }
    twofa_factors {
        INTEGER user_id PK FK
        TEXT secret_encrypted
        TEXT enrolled_at
        TEXT backup_code_hashes
        TEXT method
    }
    twofa_stepups {
        INTEGER id PK
        INTEGER user_id FK
        TEXT action
        TEXT session_hash
        TEXT verified_at
        TEXT expires_at
    }
    twofa_user_state {
        INTEGER user_id PK FK
        INTEGER failed_attempts
        TEXT locked_until
        TEXT grace_started_at
        INTEGER grace_logins
    }
    update_jobs {
        INTEGER id PK
        TEXT instance_id
        TEXT version
        TEXT status
        TEXT log
        TEXT started_at
        TEXT completed_at
        TEXT created_at
    }
    usage_logs {
        INTEGER id PK
        INTEGER billing_account_id FK
        INTEGER user_id FK
        TEXT action
        REAL credits_debited
        TEXT details
        TEXT created_at
        TEXT tenant_id
    }
    user_data_exports {
        INTEGER id PK
        INTEGER user_id FK
        INTEGER requested_by FK
        TEXT status
        TEXT result_json
        TEXT error_message
        TEXT created_at
        TEXT completed_at
        TEXT tenant_id
    }
    user_roles {
        INTEGER user_id PK FK
        INTEGER role_id PK FK
    }
    users {
        INTEGER id PK
        TEXT username
        TEXT password_hash
        TEXT totp_secret
        TEXT role
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    utm_links {
        INTEGER id PK
        TEXT base_url
        TEXT utm_source
        TEXT utm_medium
        TEXT utm_campaign
        TEXT utm_term
        TEXT utm_content
        TEXT full_url
        INTEGER campaign_id FK
        INTEGER draft_id FK
        TEXT channel
        INTEGER created_by FK
        TEXT created_at
        TEXT tenant_id
    }
    utm_metrics {
        INTEGER id PK
        INTEGER utm_link_id FK
        TEXT date
        INTEGER clicks
        INTEGER impressions
        INTEGER conversions
        REAL cost
        REAL revenue
        TEXT raw_json
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    video_configs {
        INTEGER id PK
        TEXT provider
        TEXT name
        TEXT api_key
        TEXT endpoint
        TEXT model
        INTEGER sort_order
        INTEGER is_default
        INTEGER is_active
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    video_jobs {
        INTEGER id PK
        INTEGER user_id FK
        TEXT status
        TEXT params
        TEXT result_url
        TEXT error_message
        TEXT created_at
        TEXT updated_at
        INTEGER duration
        TEXT tenant_id
    }
    video_projects {
        INTEGER id PK
        TEXT name
        INTEGER video_job_id FK
        TEXT initial_image_path
        TEXT final_image_path
        TEXT text_overlays
        INTEGER audio_job_id FK
        INTEGER branding_enabled
        TEXT output_path
        TEXT status
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    video_tutorials {
        INTEGER id PK
        TEXT title
        TEXT description
        INTEGER duration_seconds
        TEXT video_url
        TEXT thumbnail_url
        TEXT category
        INTEGER sort_order
        INTEGER is_active
        TEXT created_at
    }
    webhook_integrations {
        INTEGER id PK
        TEXT name
        TEXT provider
        TEXT direction
        TEXT webhook_url
        TEXT secret
        TEXT signing_secret
        TEXT events
        TEXT payload_template
        INTEGER is_active
        TEXT last_triggered_at
        TEXT last_error
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    webhook_logs {
        INTEGER id PK
        INTEGER integration_id FK
        TEXT provider
        TEXT direction
        TEXT event
        TEXT status
        INTEGER http_status
        TEXT request_body
        TEXT response_body
        TEXT error_message
        INTEGER signature_valid
        TEXT created_at
        TEXT tenant_id
    }
    webhooks {
        INTEGER id PK
        TEXT name
        TEXT url
        TEXT events
        TEXT secret
        INTEGER is_active
        TEXT last_triggered_at
        TEXT last_error
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    websites {
        INTEGER id PK
        TEXT name
        TEXT slug
        TEXT url
        INTEGER is_active
        INTEGER is_default
        TEXT deploy_method
        TEXT ssh_host
        TEXT ssh_user
        TEXT ssh_key_path
        TEXT ssh_opts_extra
        TEXT remote_path
        TEXT local_source_path
        TEXT verify_url
        TEXT api_endpoint
        TEXT api_key
        TEXT webhook_url
        INTEGER sort_order
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    whatsapp_accounts {
        INTEGER id PK
        TEXT name
        TEXT phone_number_id
        TEXT business_account_id
        TEXT access_token
        TEXT status
        TEXT profile_url
        TEXT metadata
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    wizard_progress {
        INTEGER id PK
        INTEGER user_id FK
        TEXT wizard_id
        INTEGER step
        TEXT data_json
        INTEGER completed
        TEXT updated_at
        TEXT tenant_id
    }
    wordpress_sites {
        INTEGER id PK
        TEXT name
        TEXT url
        TEXT username
        TEXT app_password_encrypted
        INTEGER default_category
        TEXT default_tags
        INTEGER enabled
        TEXT last_tested_at
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    workflow_definitions {
        INTEGER id PK
        TEXT name
        TEXT tenant_id
        TEXT graph_json
        INTEGER version
        TEXT created_at
        TEXT updated_at
    }
    workflow_events {
        TEXT id PK
        TEXT run_id
        TEXT tenant_id
        INTEGER seq
        TEXT type
        TEXT payload_json
        TEXT idempotency_key
        TEXT created_at
    }
    youtube_accounts {
        INTEGER id PK
        TEXT name
        TEXT channel_id
        TEXT channel_title
        TEXT access_token
        TEXT refresh_token
        TEXT expires_at
        TEXT scopes
        TEXT status
        TEXT profile_url
        TEXT created_at
        TEXT updated_at
        TEXT tenant_id
    }
    youtube_quota_usage {
        TEXT day PK
        INTEGER units
        INTEGER alerted
    }
    ab_tests }o--|| ads : "winner_ad_id"
    ab_tests }o--|| drafts : "winner_draft_id"
    ad_accounts }o--|| users : "created_by"
    ad_campaigns }o--|| users : "created_by"
    ad_campaigns }o--|| ad_accounts : "ad_account_id"
    ad_comments }o--|| ad_accounts : "ad_account_id"
    ad_creatives }o--|| users : "created_by"
    ad_creatives }o--|| ad_accounts : "ad_account_id"
    ad_metrics }o--|| ad_sets : "adset_id"
    ad_metrics }o--|| ad_campaigns : "campaign_id"
    ad_metrics }o--|| ads : "ad_id"
    ad_sets }o--|| audience_segments : "audience_id"
    ad_sets }o--|| ad_campaigns : "campaign_id"
    ads }o--|| users : "created_by"
    ads }o--|| ad_creatives : "creative_id"
    ads }o--|| ad_sets : "ad_set_id"
    advocacy_campaigns }o--|| users : "created_by"
    advocacy_campaigns }o--|| drafts : "draft_id"
    advocacy_shares }o--|| publications : "publication_id"
    advocacy_shares }o--|| users : "user_id"
    advocacy_shares }o--|| advocacy_campaigns : "campaign_id"
    agent_tasks }o--|| users : "user_id"
    agent_workflows }o--|| campaigns : "campaign_id"
    agent_workflows }o--|| users : "user_id"
    api_keys }o--|| users : "created_by"
    audience_segments }o--|| users : "created_by"
    audience_segments }o--|| ad_accounts : "ad_account_id"
    audio_jobs }o--|| video_projects : "video_project_id"
    audio_jobs }o--|| audio_configs : "config_id"
    audio_jobs }o--|| drafts : "draft_id"
    audit_logs }o--|| users : "user_id"
    brand_voice_profiles }o--|| brand_settings : "brand_id"
    bulk_upload_jobs }o--|| users : "created_by"
    citations }o--|| drafts : "draft_id"
    collision_locks }o--|| users : "locked_by"
    competitor_posts }o--|| competitors : "competitor_id"
    competitor_posts_legacy }o--|| competitor_profiles_legacy : "competitor_id"
    competitors }o--|| users : "created_by"
    content_templates }o--|| users : "created_by"
    credit_transactions }o--|| billing_accounts : "billing_account_id"
    draft_cursor_positions }o--|| users : "user_id"
    draft_cursor_positions }o--|| drafts : "draft_id"
    draft_edit_locks }o--|| users : "user_id"
    draft_edit_locks }o--|| drafts : "draft_id"
    draft_field_edits }o--|| users : "user_id"
    draft_field_edits }o--|| drafts : "draft_id"
    draft_revisions }o--|| drafts : "draft_id"
    drafts }o--|| drafts : "thread_parent_id"
    drafts }o--|| campaigns : "campaign_id"
    email_campaigns }o--|| email_configs : "provider_id"
    email_campaigns }o--|| drafts : "draft_id"
    gdpr_deletion_requests }o--|| users : "completed_by"
    gdpr_deletion_requests }o--|| users : "user_id"
    generation_jobs }o--|| users : "user_id"
    google_business_reviews }o--|| google_business_accounts : "account_id"
    grammar_checks }o--|| drafts : "draft_id"
    help_progress }o--|| users : "user_id"
    image_generations }o--|| users : "user_id"
    influencer_collaborations }o--|| drafts : "draft_id"
    influencer_collaborations }o--|| influencers : "influencer_id"
    influencers }o--|| users : "created_by"
    instance_commands }o--|| ops_instances : "instance_id"
    linkedin_analytics }o--|| publications : "publication_id"
    linkinbio_pages }o--|| users : "created_by"
    listening_mentions }o--|| listening_queries : "query_id"
    payments }o--|| billing_accounts : "billing_account_id"
    plagiarism_checks }o--|| drafts : "draft_id"
    publication_feedback }o--|| drafts : "draft_id"
    publications }o--|| video_projects : "video_project_id"
    publications }o--|| drafts : "draft_id"
    recycling_queue }o--|| users : "created_by"
    recycling_queue }o--|| publications : "original_publication_id"
    recycling_queue }o--|| drafts : "draft_id"
    research_jobs }o--|| users : "user_id"
    research_queries }o--|| drafts : "draft_id"
    research_requests }o--|| users : "created_by"
    role_permissions }o--|| permissions : "permission_id"
    role_permissions }o--|| roles : "role_id"
    rss_feeds }o--|| users : "created_by"
    rss_items }o--|| drafts : "draft_id"
    rss_items }o--|| rss_feeds : "feed_id"
    seo_analyses }o--|| drafts : "draft_id"
    social_content_scores }o--|| publications : "publication_id"
    social_inbox_items }o--|| publications : "replied_with_publication_id"
    social_inbox_replies }o--|| users : "sent_by"
    social_inbox_replies }o--|| social_inbox_items : "inbox_item_id"
    social_metrics }o--|| publications : "publication_id"
    social_replies }o--|| social_inbox_items : "inbox_item_id"
    socialcore_kit_assets }o--|| media_assets : "media_asset_id"
    socialcore_kit_assets }o--|| socialcore_kit_campaigns : "campaign_id"
    socialcore_kit_campaigns }o--|| users : "created_by"
    tutorial_progress }o--|| video_tutorials : "tutorial_id"
    tutorial_progress }o--|| users : "user_id"
    twofa_factors }o--|| users : "user_id"
    twofa_stepups }o--|| users : "user_id"
    twofa_user_state }o--|| users : "user_id"
    usage_logs }o--|| users : "user_id"
    usage_logs }o--|| billing_accounts : "billing_account_id"
    user_data_exports }o--|| users : "requested_by"
    user_data_exports }o--|| users : "user_id"
    user_roles }o--|| roles : "role_id"
    user_roles }o--|| users : "user_id"
    utm_links }o--|| users : "created_by"
    utm_links }o--|| drafts : "draft_id"
    utm_links }o--|| campaigns : "campaign_id"
    utm_metrics }o--|| utm_links : "utm_link_id"
    video_jobs }o--|| users : "user_id"
    video_projects }o--|| audio_jobs : "audio_job_id"
    video_projects }o--|| video_jobs : "video_job_id"
    webhook_logs }o--|| webhook_integrations : "integration_id"
    wizard_progress }o--|| users : "user_id"
```

## Inventario de tablas

| Tabla | Columnas | FKs |
|---|---|---|
| `ab_tests` | 14 | 2 |
| `account_health_logs` | 9 | 0 |
| `ad_accounts` | 12 | 1 |
| `ad_campaigns` | 18 | 2 |
| `ad_comments` | 17 | 1 |
| `ad_creatives` | 17 | 2 |
| `ad_metrics` | 20 | 3 |
| `ad_rate_limit_state` | 5 | 0 |
| `ad_sets` | 15 | 2 |
| `ads` | 14 | 3 |
| `ads_jobs` | 10 | 0 |
| `advocacy_campaigns` | 12 | 2 |
| `advocacy_shares` | 14 | 3 |
| `agent_goals` | 16 | 0 |
| `agent_roles` | 7 | 0 |
| `agent_runs` | 9 | 0 |
| `agent_tasks` | 14 | 1 |
| `agent_workflows` | 12 | 2 |
| `analytics_alerts` | 10 | 0 |
| `api_keys` | 10 | 1 |
| `app_settings` | 3 | 0 |
| `approval_memory` | 7 | 0 |
| `asset_relations` | 8 | 0 |
| `audience_segments` | 13 | 2 |
| `audio_configs` | 12 | 0 |
| `audio_jobs` | 16 | 3 |
| `audit_logs` | 9 | 1 |
| `backup_configs` | 17 | 0 |
| `billing_accounts` | 12 | 0 |
| `billing_pricing_tiers` | 8 | 0 |
| `blackboard_entries` | 6 | 0 |
| `blog_views` | 7 | 0 |
| `bluesky_accounts` | 10 | 0 |
| `brand_knowledge_base` | 14 | 0 |
| `brand_settings` | 6 | 0 |
| `brand_voice_profiles` | 13 | 1 |
| `bulk_upload_jobs` | 10 | 1 |
| `campaigns` | 12 | 0 |
| `case_studies` | 15 | 0 |
| `citations` | 8 | 1 |
| `collision_locks` | 8 | 1 |
| `competitor_posts` | 13 | 1 |
| `competitor_posts_legacy` | 9 | 1 |
| `competitor_profiles_legacy` | 10 | 0 |
| `competitors` | 12 | 1 |
| `content_templates` | 14 | 1 |
| `cookie_consent` | 8 | 0 |
| `credit_packages` | 7 | 0 |
| `credit_transactions` | 10 | 1 |
| `data_retention_policies` | 8 | 0 |
| `draft_cursor_positions` | 7 | 2 |
| `draft_edit_locks` | 8 | 2 |
| `draft_field_edits` | 8 | 2 |
| `draft_revisions` | 12 | 1 |
| `drafts` | 27 | 2 |
| `email_campaigns` | 13 | 2 |
| `email_configs` | 13 | 0 |
| `email_providers` | 15 | 0 |
| `email_settings` | 12 | 0 |
| `email_subscriptions` | 8 | 0 |
| `entitlement_snapshots` | 3 | 0 |
| `facebook_accounts` | 13 | 0 |
| `feature_overrides` | 3 | 0 |
| `gdpr_deletion_requests` | 8 | 2 |
| `generation_jobs` | 13 | 1 |
| `google_business_accounts` | 13 | 0 |
| `google_business_reviews` | 16 | 1 |
| `grammar_checks` | 6 | 1 |
| `hashtag_bank` | 11 | 0 |
| `help_progress` | 5 | 1 |
| `hubspot_connections` | 15 | 0 |
| `image_compositions` | 10 | 0 |
| `image_configs` | 14 | 0 |
| `image_generations` | 9 | 1 |
| `image_prompt_references` | 8 | 0 |
| `image_variants` | 6 | 0 |
| `influencer_collaborations` | 12 | 2 |
| `influencers` | 18 | 1 |
| `instagram_accounts` | 10 | 0 |
| `instance_commands` | 9 | 1 |
| `jobs` | 12 | 0 |
| `knowledge_connectors` | 9 | 0 |
| `knowledge_sources` | 7 | 0 |
| `kpi_goals` | 8 | 0 |
| `linkedin_accounts` | 14 | 0 |
| `linkedin_analytics` | 10 | 1 |
| `linkedin_api_products` | 11 | 0 |
| `linkinbio_pages` | 15 | 1 |
| `listening_mentions` | 15 | 1 |
| `listening_queries` | 9 | 0 |
| `llm_calls` | 12 | 0 |
| `llm_configs` | 18 | 0 |
| `login_attempts` | 5 | 0 |
| `looker_studio_connections` | 19 | 0 |
| `mastodon_accounts` | 14 | 0 |
| `mcp_action_audit` | 8 | 0 |
| `mcp_idempotency` | 6 | 0 |
| `media_assets` | 15 | 0 |
| `memory_vectors` | 7 | 0 |
| `narrative_reports` | 10 | 0 |
| `notifications` | 8 | 0 |
| `payments` | 12 | 1 |
| `pending_heartbeats` | 7 | 0 |
| `permissions` | 6 | 0 |
| `phrases_to_avoid` | 7 | 0 |
| `pinterest_accounts` | 12 | 0 |
| `plagiarism_checks` | 8 | 1 |
| `predictor_models` | 7 | 0 |
| `prompt_versions` | 11 | 0 |
| `prompts` | 11 | 0 |
| `provider_credit_balances` | 11 | 0 |
| `provider_credit_configs` | 12 | 0 |
| `publication_feedback` | 7 | 1 |
| `publications` | 14 | 2 |
| `quota_usage` | 4 | 0 |
| `recycling_queue` | 15 | 3 |
| `reddit_accounts` | 14 | 0 |
| `releases` | 10 | 0 |
| `research_jobs` | 13 | 1 |
| `research_queries` | 7 | 1 |
| `research_requests` | 11 | 1 |
| `reviews` | 17 | 0 |
| `role_permissions` | 2 | 2 |
| `roles` | 6 | 0 |
| `rss_feeds` | 14 | 1 |
| `rss_items` | 13 | 2 |
| `salesforce_connections` | 17 | 0 |
| `saved_replies` | 11 | 0 |
| `scheduled_reports` | 10 | 0 |
| `search_verifications` | 11 | 0 |
| `security_events` | 7 | 0 |
| `semantic_cache` | 9 | 0 |
| `seo_analyses` | 9 | 1 |
| `site_context` | 6 | 0 |
| `site_context_chunks` | 7 | 0 |
| `sla_policies` | 6 | 0 |
| `slack_connections` | 19 | 0 |
| `social_content_scores` | 7 | 1 |
| `social_inbox_items` | 18 | 1 |
| `social_inbox_replies` | 10 | 2 |
| `social_insights` | 10 | 0 |
| `social_metrics` | 15 | 1 |
| `social_replies` | 10 | 1 |
| `socialcore_kit_assets` | 8 | 2 |
| `socialcore_kit_campaigns` | 8 | 1 |
| `telegram_accounts` | 10 | 0 |
| `tenant_budgets` | 7 | 0 |
| `tenants` | 6 | 0 |
| `test_reports` | 21 | 0 |
| `threads_accounts` | 14 | 0 |
| `tiktok_accounts` | 12 | 0 |
| `trigger_definitions` | 14 | 0 |
| `trigger_events` | 9 | 0 |
| `tutorial_progress` | 5 | 2 |
| `twitch_accounts` | 13 | 0 |
| `twitter_accounts` | 11 | 0 |
| `twofa_audit_log` | 10 | 0 |
| `twofa_factors` | 5 | 1 |
| `twofa_stepups` | 6 | 1 |
| `twofa_user_state` | 5 | 1 |
| `update_jobs` | 8 | 0 |
| `usage_logs` | 8 | 2 |
| `user_data_exports` | 9 | 2 |
| `user_roles` | 2 | 2 |
| `users` | 8 | 0 |
| `utm_links` | 14 | 3 |
| `utm_metrics` | 12 | 1 |
| `video_configs` | 12 | 0 |
| `video_jobs` | 10 | 1 |
| `video_projects` | 13 | 2 |
| `video_tutorials` | 10 | 0 |
| `webhook_integrations` | 15 | 0 |
| `webhook_logs` | 13 | 1 |
| `webhooks` | 11 | 0 |
| `websites` | 21 | 0 |
| `whatsapp_accounts` | 11 | 0 |
| `wizard_progress` | 8 | 1 |
| `wordpress_sites` | 12 | 0 |
| `workflow_definitions` | 7 | 0 |
| `workflow_events` | 8 | 0 |
| `youtube_accounts` | 13 | 0 |
| `youtube_quota_usage` | 3 | 0 |

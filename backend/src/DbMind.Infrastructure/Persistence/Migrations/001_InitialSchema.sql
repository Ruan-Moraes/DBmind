-- Initial schema for DBMind internal PostgreSQL database (app-db)
CREATE TABLE IF NOT EXISTS database_connections (
    id UUID PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    db_type VARCHAR(50) NOT NULL,
    masked_host VARCHAR(255) NOT NULL,
    database_name VARCHAR(255) NOT NULL,
    encrypted_connection_string TEXT NOT NULL, -- Stored encrypted with AES-256-GCM
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ai_provider_settings (
    id INT PRIMARY KEY,
    provider VARCHAR(50) NOT NULL,
    auth_mode VARCHAR(50) NOT NULL,
    model_name VARCHAR(100) NOT NULL,
    encrypted_api_key TEXT NULL, -- Stored encrypted with AES-256-GCM
    masked_api_key VARCHAR(64) NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS schema_semantic_catalog (
    connection_id UUID PRIMARY KEY,
    batch_count_processed INT NOT NULL DEFAULT 1,
    catalog_json JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS diagnostic_actions_history (
    id UUID PRIMARY KEY,
    connection_id UUID NOT NULL,
    rule_key VARCHAR(255) NOT NULL,
    category VARCHAR(50) NOT NULL,
    severity VARCHAR(50) NOT NULL,
    status VARCHAR(50) NOT NULL,
    ai_verdict VARCHAR(50) NOT NULL,
    title VARCHAR(500) NOT NULL,
    target_object VARCHAR(500) NOT NULL,
    analysis_sql TEXT NOT NULL,
    recommended_sql TEXT NOT NULL,
    applied_sql TEXT NULL,
    record_json JSONB NOT NULL,
    inspected_at TIMESTAMPTZ NULL,
    applied_at TIMESTAMPTZ NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (connection_id, rule_key)
);

CREATE TABLE IF NOT EXISTS audit_history (
    id UUID PRIMARY KEY,
    connection_id UUID NOT NULL REFERENCES database_connections(id),
    status VARCHAR(50) NOT NULL,
    findings_json JSONB,
    executed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

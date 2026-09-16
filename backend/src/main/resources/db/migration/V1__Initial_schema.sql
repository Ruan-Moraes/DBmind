-- Schema inicial do DBMind para armazenamento de conexões e histórico
CREATE TABLE database_connections (
    id UUID PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    db_type VARCHAR(50) NOT NULL,
    connection_string TEXT NOT NULL, -- Será armazenado encriptado
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE audit_history (
    id UUID PRIMARY KEY,
    connection_id UUID REFERENCES database_connections(id),
    status VARCHAR(50) NOT NULL,
    findings_json JSONB,
    executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

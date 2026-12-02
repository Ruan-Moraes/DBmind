# Infraestrutura, Variáveis e Segurança

## 1. Variáveis de Ambiente (`.env`)
Nunca commite chaves no repositório. Use o `.env.example` para gerar seu `.env` local:
* `APP_DB_*`: Credenciais do Postgres interno do DBMind (`app-db`).
* `DBMIND_MASTER_ENCRYPTION_KEY`: Chave mestre de 256 bits (Base64) utilizada pelo `AesGcmCredentialProtector` para cifrar Connection Strings em repouso.
* `RABBITMQ_*`: Autenticação da mensageria AMQP.
* `REDIS_PORT`: Configuração do cache.
* `TARGET_DB_PASSWORD`: Credencial padrão do container SQL Server de teste.
* `AI_PROVIDER_API_KEY`: Chave do LLM para uso local.

## 2. Regra Crítica de Segurança: Isolamento Zero-Trust e SQL Firewall
1. **Isolamento de Credenciais, Prevenção a Connection String Injection e SSRF (Vault Pattern):**
   * O usuário cadastra as credenciais via HTTPS no endpoint `POST /api/v1/connections`.
   * O `AdoNetConnectivityTester` rejeita delimitadores perigosos (`;`, `=`, `'`, `"`, quebras de linha) e hosts de metadados de nuvem (`169.254.169.254`, `metadata.google.internal`), constrói a Connection String via `SqlConnectionStringBuilder` / `NpgsqlConnectionStringBuilder`, valida a conectividade e cifra o valor com **AES-256-GCM** (Nonce de 96 bits + Tag de autenticação de 128 bits) antes de persistir no `app-db`.
   * O frontend e os fluxos de IA operam exclusivamente com o `connectionId` (`UUID`). A Connection String jamais retorna na API e jamais é injetada em prompts.
2. **Contexto Schema-Only e Prevenção a Indirect Prompt Injection:**
   * O `DapperSchemaExtractor` consulta exclusivamente visões de catálogo (`sys.tables`, `sys.columns`, `sys.indexes`, `information_schema`), gerando um objeto imutável `DatabaseSchemaContext` sem nenhum registro das tabelas de negócio.
   * Identificadores de banco são sanitizados (`SanitizeIdentifier`) contra quebras de linha e sequências de comentários SQL (`--`, `/* */`), e encapsulados em delimitadores `<database_schema>`.
   * O `AiSqlExecutionProxyUseCase` executa uma validação regex de saída (`EnsureZeroCredentialLeakage`) antes de enviar o DDL ao modelo de IA.
3. **Pre-Flight SQL Firewall (Validação AST sem ir ao banco) & Execução Read-Only:**
   * O `CompositeSqlFirewallValidator` faz o parse do SQL retornado pela IA em uma AST (`TSql170Parser` para SQL Server e `SqlParserCS` para PostgreSQL).
   * Comandos destrutivos (`DROP`, `TRUNCATE`, `ALTER`, `DELETE`, `UPDATE`, `INSERT`, `BULK INSERT`, `SHUTDOWN`, `BACKUP`, `RESTORE`, `DBCC`, `KILL`, `WAITFOR`) em tabelas físicas, consultas remotas ad-hoc (`OPENROWSET`, `OPENQUERY`, `OPENDATASOURCE`) e funções de sistema perigosas no PostgreSQL (`pg_read_file`, `pg_execute_server_program`, `lo_import`, `dblink`, `pg_sleep`, `pg_terminate_backend`, `set_config`) são recusados na camada de aplicação com `HTTP 403 Forbidden`, sem abrir conexão ou transação no SGBD.
   * Comandos `CREATE` e `DROP TABLE` em tabelas temporárias de sessão (`#temp` no SQL Server ou `CREATE TEMP TABLE` / `pg_temp` no PostgreSQL) são rastreados na Tabela de Símbolos da AST e permitidos com segurança. Quando nenhuma tabela temporária é utilizada no PostgreSQL, a sessão é forçada em modo `READ ONLY`.
4. **Prevenção a OS Command & Argument Injection (CLIs de Assinatura):**
   * O `SemanticAiSqlGenerator` executa binários CLI (`codex`, `gemini`, `gcloud`, `npx`) exclusivamente com `UseShellExecute = false`, passagem de argumentos isolados via `ProcessStartInfo.ArgumentList` (vetor `argv[]` sem interpolação de shell), validação de `ModelName` via allowlist regex (`ValidateSafeModelName`) e delimitador `--` para prompts não confiáveis.

## 3. Tratamento Global de Exceções (RFC 7807)
A API adere à **RFC 7807** (*Problem Details for HTTP APIs*) implementada em `GlobalProblemDetailsExceptionHandler.cs` (`IExceptionHandler` do ASP.NET Core 10):
* **Nenhum *stacktrace* ou Connection String vaza:** Erros de banco (`DbException`) são envelopados com mensagens seguras.
* Violações do SQL Firewall retornam status `403 Forbidden` com a lista estruturada de `violations` (código da regra, linha e coluna na AST).

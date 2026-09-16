# Infraestrutura, Variáveis e Segurança

## 1. Variáveis de Ambiente (`.env`)
Nunca commite chaves no repositório. Use o `.env.example` para gerar seu `.env` local:
* `APP_DB_*`: Credenciais do Postgres interno do DBMind.
* `RABBITMQ_*`: Autenticação da mensageria AMQP.
* `REDIS_PORT`: Configuração do cache.
* `TARGET_DB_PASSWORD`: Credencial padrão do container SQL Server de teste.
* `AI_PROVIDER_API_KEY`: Chave do LLM (apenas para testes locais; em produção o usuário insere via frontend - BYOK).

## 2. Tratamento Global de Exceções e Segurança
A API adere à **RFC 7807** (*Problem Details for HTTP APIs*).
Implementado no `@ControllerAdvice` (`GlobalExceptionHandler.java`), garante que:
* **Nenhum *stacktrace* vaza:** Erros internos (ex: `SQLException` ao conectar no banco do cliente) são envelopados.
* O frontend recebe uma estrutura JSON padrão contendo `type`, `title`, `status` e `detail`.
* A ofuscação de logs das querys analisadas **NÃO** é feita, por regra de negócio. O usuário consente que o payload (`EXPLAIN` e índices) trafegue integralmente até o LLM escolhido, logo as variáveis e o tráfego HTTP devem operar estritamente sob TLS em produção.

## 3. Containers (Docker Compose)
* **app-db:** PostgreSQL 16. Armazena `database_connections` e `audit_history`.
* **target-sqlserver:** MSSQL 2022. Usado pelos testes E2E para conectar externamente.
* **rabbitmq:** Intermedia o processamento assíncrono. Interface web na porta `15672`.
* **redis:** Armazena resultados temporários e status da auditoria para consumo rápido.

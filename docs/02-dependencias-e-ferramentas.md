# Dependências e Ferramentas

Seleção técnica baseada em maturidade, segurança e performance para suportar as operações críticas do DBMind.

## Backend (.NET 10 + C# 13)
* **.NET 10 (LTS) & ASP.NET Core Minimal APIs:** Escolhido pela altíssima performance de I/O assíncrono, baixo consumo de memória e suporte nativo a `ProblemDetails` (RFC 7807) e `System.Security.Cryptography.AesGcm`.
* **Dapper (2.1+) & ADO.NET (`Microsoft.Data.SqlClient` / `Npgsql`):** Adotados no lugar do Entity Framework Core. Como o DBMind executa introspecção de catálogos de sistema e scripts SQL dinâmicos gerados por IA (validados via AST), o acesso direto via ADO.NET e Dapper garante controle total sobre conexões, timeouts e ausência de overhead de ORM.
* **`Microsoft.SqlServer.TransactSql.ScriptDom` (170+):** Parser AST oficial da Microsoft para T-SQL. Permite inspecionar cada instrução e diferenciar tabelas físicas de tabelas temporárias locais (`#temp`) e variáveis de tabela (`@temp`) em memória, sem tocar no banco.
* **`SqlParserCS` (0.5+):** Parser AST para o dialeto PostgreSQL, permitindo rastrear `CREATE TEMP TABLE` / `pg_temp` e bloquear `DROP TABLE` ou mutações em tabelas físicas.
* **`Microsoft.Extensions.AI`:** Abstração unificada do .NET para integração com LLMs (OpenAI, Gemini, Anthropic) sob o modelo BYOK (Bring Your Own Key).
* **xUnit & Coverlet:** Suíte de testes unitários e aferição de cobertura de código.

## Frontend (Angular 17+ + TailwindCSS)
* **Angular 17+:** Framework robusto estruturado em **Feature-Sliced Design (FSD)**. Adota-se o uso de **Signals** para reatividade local sem dependência de bibliotecas pesadas.
* **TailwindCSS (3.3):** Estilização utilitária focada num design limpo e responsivo.
* **Jest & Cypress:** Execução rápida e isolada de testes unitários e E2E.

## Infraestrutura, Mensageria e Cache
* **PostgreSQL (16-alpine):** Banco primário da aplicação (`app-db`, armazena conexões com Connection Strings encriptadas em AES-256-GCM e histórico de auditorias).
* **Microsoft SQL Server (2022-latest):** Incluído no Docker local como banco-alvo para validação de auditorias e execução segura via SQL Firewall.
* **RabbitMQ (3-management):** Broker AMQP para orquestração assíncrona de auditorias pesadas.
* **Redis (7-alpine):** Cache de rápido acesso para progresso e status de auditorias.

# Arquitetura e Padrões

Este documento detalha os paradigmas arquiteturais fundamentais que regem o monorepo do DBMind.

## 1. Spec-Driven Development (SDD)
O desenvolvimento é estritamente guiado por contratos (API-First).
* **Fonte da Verdade:** O arquivo `/specs/openapi.yaml` é o único ponto de definição das rotas, requisições e respostas.
* **Fluxo:** Nenhuma feature de backend ou frontend é iniciada sem que o contrato seja previamente definido e aprovado.
* **Automação:** O frontend utiliza o `openapi-generator-cli` e clientes tipados em `shared/api` para garantir conformidade com o contrato.

## 2. Feature-Sliced Design (FSD) no Frontend
O Angular (v17+) está organizado sob a metodologia FSD, dividindo o código em camadas estritas de responsabilidade e escopo:
* `app/`: Configurações globais, roteamento raiz (`app.routes.ts`), injeção de dependências.
* `pages/`: Telas completas que compõem o roteamento (ex: `DashboardPageComponent`).
* `widgets/`: Blocos composicionais complexos (ex: `SqlFirewallWorkbenchComponent`).
* `features/`: Interações de valor de negócio (ex: `register-connection`, `ai-sql-copilot`).
* `entities/`: Entidades de negócio e seus estados lógicos com Angular Signals (ex: `database-connection`, `audit`).
* `shared/`: Código puramente reutilizável (UI Kits, Helpers, clientes da API em `shared/api`).

*Regra de Ouro do FSD:* Uma camada só pode importar recursos de camadas **inferiores** a ela (`pages -> widgets -> features -> entities -> shared`).

## 3. Clean Architecture no Backend (.NET 10)
O backend em **.NET 10 (C# 13)** está estruturado para isolar a lógica de negócio e os guardrails de segurança de frameworks e infraestrutura externa:
* `DbMind.Domain/`: Regras de negócio e segurança puras. Contém `DatabaseConnection`, `DatabaseSchemaContext` (Schema-Only), `ISqlFirewallValidator` e o capability token `ValidatedSqlCommand`.
* `DbMind.Application/`: Casos de uso (`ConnectionVaultUseCase`, `AiSqlExecutionProxyUseCase`) e portas (`ICredentialProtector`, `ISchemaExtractor`, `IAiSqlGenerator`, `ISafeSqlExecutor`).
* `DbMind.Infrastructure/`: Implementações técnicas sem Entity Framework Core. Acesso direto via **Dapper** e **ADO.NET** (`Microsoft.Data.SqlClient` e `Npgsql`), criptografia `AES-256-GCM`, AST Parsers (`Microsoft.SqlServer.TransactSql.ScriptDom` e `SqlParserCS`) e integração com LLMs (`Microsoft.Extensions.AI`).
* `DbMind.Api/`: Minimal APIs do ASP.NET Core 10 e tratamento global de erros aderente à RFC 7807 (`GlobalProblemDetailsExceptionHandler`).

## 4. SQL Firewall & Pre-Flight AST Validation
Toda query gerada por IA passa obrigatoriamente por uma camada intermediária (`ISqlFirewallValidator`) antes de abrir qualquer conexão com o banco-alvo:
* **Bloqueio Pre-Flight na Aplicação:** Comandos destrutivos (`DROP`, `TRUNCATE`, `ALTER`, `DELETE`, `UPDATE`, `INSERT`, `EXEC`) contra tabelas físicas são interceptados na Árvore Sintática Abstrata (AST) em memória, sem abrir transação no SGBD.
* **Exceção Inteligente para Tabelas Temporárias:** O motor AST rastreia o ciclo de vida de tabelas temporárias locais de sessão (`#temp` no SQL Server e `CREATE TEMP TABLE` / `pg_temp` no PostgreSQL), permitindo `CREATE`, manipulação DML e `DROP TABLE` exclusivamente sobre objetos temporários de sessão.

## 5. Test-Driven Development (TDD)
O backend é construído em ciclos estritos de **Red-Green-Refactor** utilizando **xUnit**:
* Escreve-se o teste validando as regras de AST e isolamento de credenciais.
* Implementa-se o código mínimo para o teste passar.
* Refatora-se o código garantindo o design limpo.

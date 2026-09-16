# Arquitetura e Padrões

Este documento detalha os paradigmas arquiteturais fundamentais que regem o monorepo do DBMind.

## 1. Spec-Driven Development (SDD)
O desenvolvimento é estritamente guiado por contratos (API-First).
* **Fonte da Verdade:** O arquivo `/specs/openapi.yaml` é o único ponto de definição das rotas, requisições e respostas.
* **Fluxo:** Nenhuma feature de backend ou frontend é iniciada sem que o contrato seja previamente definido e aprovado.
* **Automação:** O frontend utiliza o `openapi-generator-cli` para gerar os *clients* e *interfaces* TypeScript automaticamente, garantindo conformidade.

## 2. Feature-Sliced Design (FSD) no Frontend
O Angular (v17+) está organizado sob a metodologia FSD, dividindo o código em camadas estritas de responsabilidade e escopo:
* `app/`: Configurações globais, roteamento raiz, injeção de dependências.
* `pages/`: Telas completas que compõem o roteamento (ex: `DashboardPage`, `AuditHistoryPage`).
* `widgets/`: Blocos composicionais complexos (ex: `Sidebar`, `Header`, `AuditResultsBoard`).
* `features/`: Interações de valor de negócio (ex: `start-audit`, `configure-ai-provider`).
* `entities/`: Entidades de negócio e seus estados lógicos (ex: `audit`, `database-connection`).
* `shared/`: Código puramente reutilizável (UI Kits, Helpers, a API gerada pelo OpenAPI).

*Regra de Ouro do FSD:* Uma camada só pode importar recursos de camadas **inferiores** a ela.

## 3. Clean Architecture no Backend
O Java/Spring Boot está estruturado para isolar a lógica de negócio de frameworks e infraestrutura externa:
* `domain/`: Regras de negócio puras. Não conhece Spring, não conhece banco de dados (ex: `AuditResult`, `DatabaseAnomaly`).
* `application/`: Casos de uso e portas (Interfaces). Orquestra o domínio.
* `infrastructure/`: Implementações técnicas. Adapters para PostgreSQL/SQL Server, Spring AI (OpenAI/Gemini), RabbitMQ, Redis e os Controllers REST.

## 4. Test-Driven Development (TDD)
O backend é construído em ciclos estritos de **Red-Green-Refactor**.
* Escreve-se o teste (que irá falhar).
* Implementa-se o código mínimo para o teste passar.
* Refatora-se o código garantindo o design limpo.
* **Testcontainers:** Elimina a necessidade de *mocks* frágeis para repositórios. Os testes sobem instâncias Docker reais do PostgreSQL e SQL Server de forma efêmera durante o ciclo de build.

# Dependências e Ferramentas

Seleção técnica baseada em maturidade, segurança e escalabilidade para suportar as operações do DBMind.

## Backend (Java 21 + Spring Boot 3.2)
* **Java 21:** Escolhido por ser a versão LTS mais recente com suporte a *Virtual Threads* (Projeto Loom), ideal para lidar com conexões bloqueantes de I/O (consultas lentas a SGDBs).
* **Spring Boot 3.2:** Framework robusto e padrão de mercado. Oferece injeção de dependência e integração perfeita com a stack Java 21.
* **Spring AI (0.8.0):** Abstrai as integrações com LLMs (OpenAI, Gemini, Anthropic). Permite a funcionalidade BYOK (Bring Your Own Key) sem criar acoplamento com SDKs específicos de cada provedor.
* **Testcontainers (1.19.3):** Essencial para a estratégia TDD. Instancia bancos descartáveis via Docker.
* **Flyway:** Gerenciamento de versionamento de banco de dados (`migrations`). Garante que as mudanças de *schema* do banco de aplicação sejam reprodutíveis.
* **Jacoco & SonarLint:** Garantia de qualidade do código e cobertura de testes.

## Frontend (Angular 17+ + TailwindCSS)
* **Angular 17+:** Framework robusto. Adota-se o uso de **Signals** para reatividade local sem dependência de bibliotecas como NgRx.
* **TailwindCSS (3.3):** Estilização utilitária focada num design minimalista. Evita acúmulo de CSS legado e arquivos pesados de estilo. Alinha-se às diretrizes visuais limpas exigidas.
* **Jest & Cypress:** Substituem Karma/Jasmine para testes unitários e E2E, proporcionando execução mais rápida e isolada.

## Infraestrutura, Mensageria e Cache
* **PostgreSQL (16-alpine):** Banco primário da aplicação (armazena histórico, credenciais encriptadas). Robusto para alta concorrência.
* **Microsoft SQL Server (2022-latest):** Incluído no Docker local exclusivamente como banco "alvo" para validação das auditorias e testes E2E.
* **RabbitMQ (3-management):** Broker de mensageria amqp. A extração de dados `EXPLAIN` de queries gigantes em bancos externos pode levar tempo e causar timeouts HTTP. O RabbitMQ orquestra a auditoria de forma assíncrona.
* **Redis (7-alpine):** Armazenamento em cache de rápido acesso (status da auditoria). O frontend consultará o Redis via polling/SSE para saber o progresso da análise.

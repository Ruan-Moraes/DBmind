# Guia de Desenvolvimento

## 1. Fluxo de Trabalho e Git Flow
* **Branches:** `main` (produção), `develop` (integração). Novas funcionalidades devem partir de `develop` com a nomenclatura:
    * `feat/nome-da-feature`
    * `fix/nome-do-bug`
    * `docs/atualizacao-documentacao`
* **Commits:** Padronizados pelo *Commitlint*. Devem ser claros e imperativos (ex: `feat(firewall): add T-SQL AST visitor for temp tables`).
* **Husky + Lint-Staged:** Nenhum commit entra no repositório sem antes passar pelos formatadores (`Prettier` no Frontend e `dotnet format` no Backend) e linters estáticos.

## 2. Padrões de Código e Nomenclatura
* **Idioma:** Todo o código-fonte (variáveis, classes, métodos, namespaces) e tabelas de banco de dados devem ser escritos em **Inglês**.
* **Comentários:** Utilizados apenas para explicar o *porquê* de uma decisão complexa ou guardrail de segurança, não o *o que* o código faz.

## 3. Comandos Úteis
### Automação (Raiz)
* `npm run dev:infra`: Inicia toda a infraestrutura via Docker (`app-db`, `target-sqlserver`, `rabbitmq`, `redis`).

### Backend (`/backend` — .NET 10)
* `dotnet build DbMind.sln`: Compila todos os projetos da Solution validando warnings como erros.
* `dotnet test DbMind.sln`: Executa a suíte de testes unitários (xUnit) do SQL Firewall e isolamento de credenciais.
* `dotnet run --project src/DbMind.Api/DbMind.Api.csproj`: Inicia a API .NET 10.

### Frontend (`/frontend` — Angular FSD)
* `npm run generate-api`: Sincroniza os *clients* e modelos TypeScript com base no `/specs/openapi.yaml`.
* `npm test`: Roda os testes unitários via Jest.
* `npm start`: Inicia o servidor de desenvolvimento.

## 4. Pipeline de CI/CD (Integração Contínua)
A cada *Pull Request*, o pipeline executará:
1. Validação de Lint (`ng lint` e `dotnet format --verify-no-changes`).
2. Subida de containers (Postgres, SQL Server, RabbitMQ, Redis).
3. Execução da suíte de testes (`dotnet test` com Coverlet e `npm test`).
4. Verificação de Cobertura mínima de 80%.

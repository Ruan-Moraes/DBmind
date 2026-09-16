# Guia de Desenvolvimento

## 1. Fluxo de Trabalho e Git Flow
* **Branches:** `main` (produção), `develop` (integração). Novas funcionalidades devem partir de `develop` com a nomenclatura:
    * `feat/nome-da-feature`
    * `fix/nome-do-bug`
    * `docs/atualizacao-documentacao`
* **Commits:** Padronizados pelo *Commitlint*. Devem ser claros e imperativos (ex: `feat(audit): adiciona parser de explain query`).
* **Husky + Lint-Staged:** Nenhum commit entra no repositório sem antes passar pelos formatadores (Prettier/Spotless) e linters estáticos.

## 2. Padrões de Código e Nomenclatura
* **Idioma:** Todo o código-fonte (variáveis, classes, métodos) e tabelas de banco de dados devem ser escritos em **Inglês**.
* **Comentários:** Utilizados apenas para explicar o *porquê* de uma decisão complexa, não o *o que* o código faz (o código deve ser autoexplicativo).

## 3. Comandos Úteis
### Automação (Raiz)
* `npm run dev:infra`: Inicia toda a infraestrutura via Docker.

### Backend (`/backend`)
* `./mvnw clean install`: Baixa dependências, roda testes e o Jacoco, valida lints (Spotless) e compila o projeto.
* `./mvnw spring-boot:run`: Inicia a API.

### Frontend (`/frontend`)
* `npm run generate-api`: Sincroniza os *clients* e modelos TypeScript com base no `/specs/openapi.yaml`.
* `npm test`: Roda os testes unitários via Jest.
* `npm start`: Inicia o servidor de desenvolvimento.

## 4. Pipeline de CI/CD (Integração Contínua)
A cada *Pull Request*, o GitHub Actions (ou similar) executará:
1. Validação de Lint (Front e Back).
2. Subida de containers (Postgres, RabbitMQ, Redis).
3. Execução da suíte de testes (TDD).
4. Verificação de Cobertura (Jacoco mínima de 80%).
A publicação de versão só ocorre se todas as etapas passarem (Status Check `Green`).

# DBMind - Auditor e Executor Inteligente de Banco de Dados com IA

Bem-vindo ao repositório oficial do **DBMind**.
Este projeto adota práticas rigorosas de engenharia de software e Segurança Zero-Trust para garantir alta coesão, baixo acoplamento, escalabilidade e proteção absoluta contra comandos SQL destrutivos gerados por IA.

## Índice de Documentação Oficial
A documentação completa do projeto está localizada na pasta `/docs`. Antes de iniciar qualquer desenvolvimento, é obrigatória a leitura dos documentos abaixo:

1. [Arquitetura e Padrões](docs/01-arquitetura-e-padroes.md) - SDD, Angular FSD, .NET 10 Clean Architecture, SQL Firewall AST e TDD.
2. [Dependências e Ferramentas](docs/02-dependencias-e-ferramentas.md) - Stack .NET 10, Dapper, ADO.NET, ScriptDom AST, Angular 17+ e justificativas.
3. [Guia de Desenvolvimento](docs/03-guia-de-desenvolvimento.md) - Git Flow, convenções de código, testes e comandos CLI.
4. [Infraestrutura e Segurança](docs/04-infraestrutura-e-seguranca.md) - Isolamento de Credenciais (AES-256-GCM), Schema-Only Context, SQL Firewall Proxy e RFC 7807.
5. [Manutenção da Documentação](docs/05-manutencao-da-documentacao.md) - Regras para manter este repositório de conhecimento atualizado.

## Quick Start
```bash
# 1. Copie o arquivo de variáveis de ambiente
cp .env.example .env

# 2. Suba a infraestrutura local no diretório backend (PostgreSQL, SQL Server, RabbitMQ, Redis)
cd backend && docker compose up -d

# 3. Inicialize o Backend (.NET 10)
cd backend && dotnet run --project src/DbMind.Api/DbMind.Api.csproj

# 4. Inicialize o Frontend (Angular FSD)
cd frontend && npm install && npm start
```

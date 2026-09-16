# DBMind - Auditor de Banco de Dados com IA

Bem-vindo ao repositório oficial do DBMind (Auditor de Banco de Dados com IA). 
Este projeto adota práticas rigorosas de engenharia de software para garantir alta coesão, baixo acoplamento e escalabilidade.

## Índice de Documentação Oficial
A documentação completa do projeto está localizada na pasta `/docs`. Antes de iniciar qualquer desenvolvimento, é obrigatória a leitura dos documentos abaixo:

1. [Arquitetura e Padrões](docs/01-arquitetura-e-padroes.md) - SDD, FSD, Clean Architecture e TDD.
2. [Dependências e Ferramentas](docs/02-dependencias-e-ferramentas.md) - Tecnologias adotadas, versões e justificativas.
3. [Guia de Desenvolvimento](docs/03-guia-de-desenvolvimento.md) - Git Flow, convenções de código, testes e comandos.
4. [Infraestrutura e Segurança](docs/04-infraestrutura-e-seguranca.md) - Docker, Mensageria, `.env`, CI/CD e Tratamento de Exceções.
5. [Manutenção da Documentação](docs/05-manutencao-da-documentacao.md) - Regras para manter este repositório de conhecimento atualizado.

## Quick Start
```bash
# 1. Copie o arquivo de variáveis de ambiente
cp .env.example .env

# 2. Suba a infraestrutura local (PostgreSQL, SQL Server, RabbitMQ, Redis)
npm run dev:infra

# 3. Inicialize o Backend
cd backend && ./mvnw spring-boot:run

# 4. Inicialize o Frontend
cd frontend && npm install && npm start
```

# Manutenção da Documentação

A documentação do DBMind é um organismo vivo. Ela não apenas apoia o desenvolvimento, mas age como um contrato de arquitetura e regras de negócio.

## Regras de Atualização

1. **Alterações de Arquitetura e Bibliotecas (ADR):**
   Sempre que for necessário inserir uma nova biblioteca fundamental (ex: trocar RabbitMQ por Kafka, ou adicionar uma nova gem/plugin) ou mudar a arquitetura, o documento `02-dependencias-e-ferramentas.md` **deve** ser atualizado justificando a alteração.

2. **Alteração de Contrato da API:**
   Se uma rota, *payload* ou resposta mudar, o arquivo base `/specs/openapi.yaml` é o **primeiro** a ser alterado. O desenvolvedor deve executar o script de geração do frontend (`npm run generate-api`) na mesma *Pull Request*.

3. **Checklist de PR:**
   Toda Pull Request (PR) deve incluir um checklist verificando:
   * [ ] O código segue as restrições FSD/Clean Architecture?
   * [ ] Os testes unitários (TDD) foram escritos/atualizados?
   * [ ] As variáveis de ambiente (se alteradas) foram incluídas no `.env.example`?
   * [ ] O `openapi.yaml` foi atualizado (se aplicável)?
   * [ ] **A pasta `/docs` foi atualizada caso haja mudanças estruturais ou novas regras de negócio?**

Qualquer PR que quebre essas regras sofrerá *Request Changes* durante o Code Review.

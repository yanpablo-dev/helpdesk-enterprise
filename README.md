# HelpDesk Enterprise — Gestão de chamados e serviços de TI

[![Testes](https://github.com/yanpablo-dev/helpdesk-enterprise/actions/workflows/testes.yml/badge.svg)](https://github.com/yanpablo-dev/helpdesk-enterprise/actions/workflows/testes.yml)
[![Demo online](https://img.shields.io/badge/demo-online-46E3B7?logo=render&logoColor=white)](https://helpdesk-enterprise-demo.onrender.com)
![Node.js](https://img.shields.io/badge/Node.js-20%20%7C%2022-339933?logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-compose-2496ED?logo=docker&logoColor=white)
![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-green)

> 🚀 **Demonstração online:** **https://helpdesk-enterprise-demo.onrender.com** — escolha um dos perfis de demonstração na tela de login (senha `demo1234`). Os dados são fictícios e voltam ao estado inicial a cada reinício. No plano gratuito do Render, o primeiro acesso depois de um tempo parado pode levar até 1 minuto.

Simulação de uma **central de serviços corporativa (Service Desk)** no estilo ITSM: abertura e atendimento de chamados,
filas por equipe, prioridade pela matriz impacto × urgência, **SLA com alertas de vencimento e escalonamento automático**,
base de conhecimento e um painel com os indicadores que um coordenador de suporte acompanha — volume, **MTTR**, MTTA,
cumprimento de SLA e satisfação.

> **Todos os dados são demonstrativos.** A empresa, as pessoas, os e-mails (`@demo.helpdesk.local`) e os chamados
> foram inventados. Os registros têm a coluna `is_demo` e a interface mostra uma faixa "Ambiente de demonstração".

## O problema

Em muitas empresas o suporte de TI ainda funciona por e-mail, WhatsApp e "passa na minha mesa". Sem fila nem prazo,
ninguém sabe quantos pedidos estão parados, quais vão estourar o prazo, quem está sobrecarregado ou quanto tempo a TI
leva para resolver um problema. O HelpDesk Enterprise organiza esse fluxo e transforma o atendimento em números.

## O que faz

**Chamados**
- Abertura pelo portal (ou pelo técnico, em nome do usuário, para chamados por telefone/e-mail).
- Categoria → fila padrão e tipo (incidente ou requisição). Prioridade calculada pela **matriz impacto × urgência** (ITIL).
- Atribuição, transferência de fila, comentários públicos, **notas internas** (invisíveis ao solicitante) e **anexos** (até 5 MB, tipos permitidos).
- Fluxo de status validado no servidor: novo → em atendimento → aguardando solicitante → resolvido → fechado (ou cancelado), com reabertura.
- Linha do tempo com trilha de auditoria de tudo que aconteceu no chamado.
- Solução obrigatória ao resolver, avaliação de satisfação (1 a 5) e fechamento automático após 3 dias.

**SLA e escalonamento**
- Prazo de 1ª resposta e de solução por prioridade (configuráveis pelo administrador).
- O relógio **pausa** enquanto o chamado aguarda o solicitante e volta sozinho quando ele responde.
- Varredura periódica que: avisa a equipe quando o prazo passa do limite de alerta (75% por padrão), marca violações
  e **escalona automaticamente** chamados críticos/altos para a fila de nível 2 configurada, notificando os administradores.
- Escalonamento manual com motivo (hierárquico ou funcional).

**Base de conhecimento**
- Artigos com busca por relevância, categorias, contador de visualizações e "este artigo foi útil?".
- **Sugestões de artigos enquanto o usuário digita o chamado** (desvio de chamados / autoatendimento).
- Criação de artigo a partir da solução de um chamado resolvido.

**Indicadores**
- Abertos, resolvidos, backlog, MTTR (descontando pausas), MTTA, % de SLA de solução e de resposta, CSAT.
- Série diária abertos × resolvidos, SLA dos chamados em aberto, "vencendo primeiro", desempenho por prioridade, categoria, fila e técnico.
- Filtros de período (7/30/90 dias) e de fila.

**Perfis**

| Perfil | Pode |
|---|---|
| Solicitante | Abrir e acompanhar os próprios chamados, comentar, anexar, cancelar, reabrir, avaliar; ler a base de conhecimento |
| Técnico | Tudo do atendimento: filas, assumir, atribuir, status, prioridade, notas internas, escalonar, artigos, histórico por solicitante, painel |
| Administrador | Tudo do técnico + usuários e perfis, filas e escalonamento, categorias e políticas de SLA |

## Telas

> Capturas do ambiente de demonstração (dados fictícios).

**Painel de operação** — KPIs, abertos × resolvidos, SLA em aberto e chamados vencendo primeiro

![Painel de operação](docs/painel.jpg)

**Fila de chamados** — visões rápidas (meus, sem responsável, SLA em risco/violado), filtros e ordenação por prazo

![Lista de chamados](docs/chamados.jpg)

**Detalhe do chamado** — SLA em tempo real, linha do tempo, notas internas e ações de atendimento

![Detalhe do chamado](docs/detalhe-chamado.jpg)

**Abertura de chamado** — prioridade calculada e sugestões da base de conhecimento enquanto digita

![Abrir chamado](docs/abrir-chamado.jpg)

**Base de conhecimento**

![Base de conhecimento](docs/base-conhecimento.jpg)

**Início do solicitante** e **login com perfis de demonstração**

![Início do solicitante](docs/inicio-solicitante.jpg)
![Login](docs/login.jpg)

## Tecnologias

| Camada | Tecnologia |
|---|---|
| Front-end | React 19, React Router 7, Vite — CSS próprio com tema claro/escuro e gráficos em SVG (sem bibliotecas de UI) |
| Back-end | Node.js 20+, Express 5, API REST |
| Banco | PostgreSQL 16 (`pg`); sem `DATABASE_URL` usa **PGlite** (PostgreSQL em WebAssembly) para rodar sem instalar nada |
| Segurança | Senhas com scrypt, token assinado HMAC-SHA256, permissões por perfil no servidor, limite de tentativas de login, lista de tipos de anexo |
| Infra | Docker (imagem multi-stage) e docker compose com PostgreSQL; GitHub Actions |

## Como rodar

### Com Docker (PostgreSQL de verdade)

```bash
docker compose up --build
```

Acesse **http://localhost:3200**. Na primeira execução a base demonstrativa é criada automaticamente.

### Sem Docker (Node.js 20 ou superior)

```bash
npm run setup      # instala as dependências da API e do front-end
npm run build      # compila o React
npm start          # API + front-end em http://localhost:3200 (banco PGlite em memória)
```

No Windows, depois do `setup` e do `build`, basta dar dois cliques em `iniciar_helpdesk.bat`: ele sobe o sistema
com os dados salvos em `server/data` e abre o navegador.

Para guardar os dados entre execuções, defina `HELPDESK_DATA=./server/data`. Para usar um PostgreSQL existente,
defina `DATABASE_URL=postgres://usuario:senha@host:5432/banco`.

Desenvolvimento com recarga automática: `npm run dev:api` e, em outro terminal, `npm run dev:web` (http://localhost:5173).

### Contas de demonstração

Senha de todas: `demo1234` (também há botões de acesso rápido na tela de login).

| Perfil | E-mail |
|---|---|
| Solicitante | `solicitante@demo.helpdesk.local` |
| Técnico | `tecnico@demo.helpdesk.local` |
| Administrador | `admin@demo.helpdesk.local` |

`npm run seed` recria a base demonstrativa do zero.

### Variáveis de ambiente

| Variável | Padrão | Uso |
|---|---|---|
| `PORT` / `HOST` | `3200` / `127.0.0.1` | Endereço do servidor (`0.0.0.0` no Docker) |
| `DATABASE_URL` | — | PostgreSQL; sem ela usa PGlite |
| `HELPDESK_DATA` | — | Pasta do PGlite (sem ela, banco em memória) |
| `HELPDESK_SECRET` | aleatório | Chave de assinatura dos tokens |
| `HELPDESK_DEMO` | `true` | `false` desliga os dados e as contas de demonstração |
| `HELPDESK_SWEEP_SECONDS` | `60` | Intervalo da varredura de SLA |
| `HELPDESK_AUTO_CLOSE_DAYS` | `3` | Dias até fechar automaticamente um chamado resolvido |

## Testes

```bash
npm test
```

19 testes com `node:test` sobre um PostgreSQL real (PGlite em memória ou `DATABASE_URL`): regras de SLA (matriz,
prazos, pausa, violação), ciclo completo do chamado, permissões por perfil, notas internas, reabertura, transições
inválidas, varredura com alerta → violação → escalonamento para N2, anexos, filtros, histórico por solicitante,
base de conhecimento, administração e indicadores do painel.

O GitHub Actions roda os testes em **Ubuntu e Windows com Node 20 e 22**, repete os testes contra um **PostgreSQL 16**
em contêiner e sobe a aplicação com **docker compose** para checar a saúde.

## Estrutura

| Pasta / arquivo | Conteúdo |
|---|---|
| `server/src/app.js` | Rotas da API REST e entrega do front-end compilado |
| `server/src/tickets.js` | Regras de negócio: abertura, transições, comentários, escalonamento, varredura de SLA |
| `server/src/sla.js` | Matriz de prioridade, prazos, situação do SLA e transições (funções puras) |
| `server/src/dashboard.js` | Consultas dos indicadores (MTTR, MTTA, SLA, CSAT…) |
| `server/src/schema.sql` | Esquema PostgreSQL |
| `server/src/seed.js` | Gerador determinístico da base demonstrativa |
| `server/src/db.js` | Conexão com PostgreSQL (`pg`) ou PGlite |
| `server/test/` | Testes da API e das regras de SLA |
| `web/src/pages/` | Telas: painel, chamados, detalhe, abertura, base de conhecimento, solicitante, administração |
| `web/src/components/` | Layout, notificações, selos de status/prioridade/SLA, gráficos SVG |
| `Dockerfile`, `docker-compose.yml` | Imagem da aplicação e ambiente com PostgreSQL |

## API (resumo)

| Método | Rota | Perfil |
|---|---|---|
| POST | `/api/auth/login` | público |
| GET / POST | `/api/tickets` | todos (solicitante vê só os seus) |
| GET / PATCH | `/api/tickets/:id` | todos / equipe |
| POST | `/api/tickets/:id/comments`, `/attachments` | todos |
| POST | `/api/tickets/:id/assume`, `/escalate` | equipe |
| POST | `/api/tickets/:id/actions/{cancelar,reabrir,confirmar,avaliar}` | solicitante |
| GET | `/api/dashboard?days=30&team_id=` | equipe |
| GET | `/api/requesters/:id` | equipe |
| GET / POST / PATCH | `/api/kb` | leitura: todos · escrita: equipe |
| POST / PATCH / PUT | `/api/users`, `/api/teams`, `/api/categories`, `/api/sla/:prioridade` | administrador |

## Autor

Desenvolvido por Yan Pablo.

## Licença

Distribuído sob a licença MIT. Veja o arquivo [LICENSE](LICENSE).

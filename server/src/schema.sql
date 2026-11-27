-- HelpDesk Enterprise — esquema PostgreSQL
-- Todas as tabelas de negócio têm a coluna is_demo para identificar os dados demonstrativos.

CREATE TABLE IF NOT EXISTS teams (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL UNIQUE,
  description   TEXT NOT NULL DEFAULT '',
  -- fila para onde o chamado sobe no escalonamento funcional (N1 → N2)
  escalation_team_id INTEGER REFERENCES teams(id),
  is_demo       BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('solicitante', 'tecnico', 'admin')),
  department    TEXT NOT NULL DEFAULT '',
  phone         TEXT NOT NULL DEFAULT '',
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- técnicos podem pertencer a várias filas
CREATE TABLE IF NOT EXISTS team_members (
  team_id  INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (team_id, user_id)
);

CREATE TABLE IF NOT EXISTS categories (
  id              SERIAL PRIMARY KEY,
  name            TEXT NOT NULL UNIQUE,
  description     TEXT NOT NULL DEFAULT '',
  default_team_id INTEGER REFERENCES teams(id),
  ticket_type     TEXT NOT NULL DEFAULT 'incidente' CHECK (ticket_type IN ('incidente', 'requisicao')),
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo         BOOLEAN NOT NULL DEFAULT FALSE
);

-- prazos por prioridade, em minutos corridos (24x7)
CREATE TABLE IF NOT EXISTS sla_policies (
  priority           TEXT PRIMARY KEY CHECK (priority IN ('critica', 'alta', 'media', 'baixa')),
  response_minutes   INTEGER NOT NULL CHECK (response_minutes > 0),
  resolution_minutes INTEGER NOT NULL CHECK (resolution_minutes > 0),
  -- percentual do prazo consumido que dispara o alerta de vencimento
  warn_percent       INTEGER NOT NULL DEFAULT 75 CHECK (warn_percent BETWEEN 1 AND 99)
);

CREATE SEQUENCE IF NOT EXISTS ticket_number_seq START 1000;

CREATE TABLE IF NOT EXISTS tickets (
  id                  SERIAL PRIMARY KEY,
  number              INTEGER NOT NULL UNIQUE DEFAULT nextval('ticket_number_seq'),
  title               TEXT NOT NULL,
  description         TEXT NOT NULL,
  type                TEXT NOT NULL DEFAULT 'incidente' CHECK (type IN ('incidente', 'requisicao')),
  status              TEXT NOT NULL DEFAULT 'novo'
                        CHECK (status IN ('novo', 'em_atendimento', 'aguardando_solicitante', 'resolvido', 'fechado', 'cancelado')),
  impact              TEXT NOT NULL CHECK (impact IN ('alto', 'medio', 'baixo')),
  urgency             TEXT NOT NULL CHECK (urgency IN ('alta', 'media', 'baixa')),
  priority            TEXT NOT NULL CHECK (priority IN ('critica', 'alta', 'media', 'baixa')),
  requester_id        INTEGER NOT NULL REFERENCES users(id),
  assignee_id         INTEGER REFERENCES users(id),
  team_id             INTEGER REFERENCES teams(id),
  category_id         INTEGER REFERENCES categories(id),
  channel             TEXT NOT NULL DEFAULT 'portal',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  first_response_at   TIMESTAMPTZ,
  resolved_at         TIMESTAMPTZ,
  closed_at           TIMESTAMPTZ,
  response_due_at     TIMESTAMPTZ NOT NULL,
  resolution_due_at   TIMESTAMPTZ NOT NULL,
  -- relógio do SLA pausado enquanto aguarda o solicitante
  paused_since        TIMESTAMPTZ,
  paused_minutes      INTEGER NOT NULL DEFAULT 0,
  sla_warned          BOOLEAN NOT NULL DEFAULT FALSE,
  response_breached   BOOLEAN NOT NULL DEFAULT FALSE,
  resolution_breached BOOLEAN NOT NULL DEFAULT FALSE,
  escalation_level    INTEGER NOT NULL DEFAULT 0,
  solution            TEXT,
  satisfaction        INTEGER CHECK (satisfaction BETWEEN 1 AND 5),
  satisfaction_comment TEXT,
  is_demo             BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS tickets_status_idx    ON tickets (status);
CREATE INDEX IF NOT EXISTS tickets_requester_idx ON tickets (requester_id);
CREATE INDEX IF NOT EXISTS tickets_assignee_idx  ON tickets (assignee_id);
CREATE INDEX IF NOT EXISTS tickets_team_idx      ON tickets (team_id);
CREATE INDEX IF NOT EXISTS tickets_created_idx   ON tickets (created_at);

CREATE TABLE IF NOT EXISTS comments (
  id         SERIAL PRIMARY KEY,
  ticket_id  INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_id  INTEGER NOT NULL REFERENCES users(id),
  body       TEXT NOT NULL,
  internal   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS comments_ticket_idx ON comments (ticket_id);

CREATE TABLE IF NOT EXISTS attachments (
  id          SERIAL PRIMARY KEY,
  ticket_id   INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  uploaded_by INTEGER NOT NULL REFERENCES users(id),
  filename    TEXT NOT NULL,
  mime_type   TEXT NOT NULL,
  size_bytes  INTEGER NOT NULL,
  content     BYTEA NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS attachments_ticket_idx ON attachments (ticket_id);

-- linha do tempo / trilha de auditoria do chamado
CREATE TABLE IF NOT EXISTS ticket_events (
  id         SERIAL PRIMARY KEY,
  ticket_id  INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  actor_id   INTEGER REFERENCES users(id),
  kind       TEXT NOT NULL,
  data       JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ticket_events_ticket_idx ON ticket_events (ticket_id);

CREATE TABLE IF NOT EXISTS kb_articles (
  id            SERIAL PRIMARY KEY,
  title         TEXT NOT NULL,
  summary       TEXT NOT NULL DEFAULT '',
  body          TEXT NOT NULL,
  category_id   INTEGER REFERENCES categories(id),
  tags          TEXT NOT NULL DEFAULT '',
  author_id     INTEGER REFERENCES users(id),
  published     BOOLEAN NOT NULL DEFAULT TRUE,
  views         INTEGER NOT NULL DEFAULT 0,
  helpful_yes   INTEGER NOT NULL DEFAULT 0,
  helpful_no    INTEGER NOT NULL DEFAULT 0,
  source_ticket_id INTEGER REFERENCES tickets(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_demo       BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS notifications (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ticket_id  INTEGER REFERENCES tickets(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  message    TEXT NOT NULL,
  read       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, read);

CREATE TABLE IF NOT EXISTS app_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

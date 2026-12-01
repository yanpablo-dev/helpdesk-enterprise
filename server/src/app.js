// Aplicação HTTP (Express 5): rotas da API REST e entrega do front-end compilado.
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { authenticate, requireRole, signToken, verifyPassword, hashPassword, isStaff } from './auth.js';
import {
  HttpError, createTicket, updateTicket, addComment, escalate, requesterAction,
  loadTicket, assertCanView, decorate, getPolicies, logEvent, notify, code,
} from './tickets.js';
import { dashboard } from './dashboard.js';
import { toBuffer } from './db.js';
import { STATUS_LABEL, PRIORITY_LABEL, OPEN_STATUSES } from './sla.js';
import { DEMO_PASSWORD } from './seed.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIST = process.env.HELPDESK_WEB_DIST || path.resolve(here, '../../web/dist');

const ALLOWED_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf', '.txt', '.log', '.csv',
  '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.zip', '.json', '.xml', '.eml']);
const MAX_FILE = 5 * 1024 * 1024;

const normalize = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function createApp(db, { demo = true, online = false } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '200kb' }));
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });

  const api = express.Router();
  const auth = authenticate(db);
  const staff = requireRole('tecnico', 'admin');
  const admin = requireRole('admin');
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE, files: 5 } });

  // demonstração pública na internet: contas e anexos ficam somente leitura
  if (online) {
    api.use((req, res, next) => {
      if (req.method !== 'GET' && (/^\/users(\/|$)/.test(req.path) || /\/attachments$/.test(req.path))) {
        return res.status(403).json({ error: 'Na demonstração online esta operação está desativada.' });
      }
      next();
    });
  }

  // ------------------------------------------------------------ público
  api.get('/health', async (req, res) => {
    await db.query('SELECT 1');
    res.json({ ok: true, engine: db.engine, demo });
  });

  const attempts = new Map();
  api.post('/auth/login', async (req, res) => {
    const key = req.ip;
    const a = attempts.get(key) || { n: 0, until: 0 };
    if (a.until > Date.now()) throw new HttpError(429, 'Muitas tentativas. Aguarde um minuto.');
    const email = String(req.body.email || '').trim().toLowerCase();
    const { rows } = await db.query('SELECT * FROM users WHERE lower(email) = $1', [email]);
    const user = rows[0];
    if (!user || !user.active || !verifyPassword(String(req.body.password || ''), user.password_hash)) {
      a.n += 1;
      if (a.n >= 8) Object.assign(a, { n: 0, until: Date.now() + 60_000 });
      attempts.set(key, a);
      throw new HttpError(401, 'E-mail ou senha incorretos.');
    }
    attempts.delete(key);
    res.json({ token: signToken(user), user: publicUser(user) });
  });

  // contas de demonstração exibidas na tela de login (somente com dados demonstrativos)
  api.get('/auth/demo-accounts', async (req, res) => {
    if (!demo) return res.json({ demo: false, accounts: [] });
    const { rows } = await db.query(
      `SELECT DISTINCT ON (role) name, email, role, department FROM users
       WHERE is_demo AND active ORDER BY role, id`);
    res.json({ demo: true, password: DEMO_PASSWORD, accounts: rows });
  });

  api.use(auth);

  // ------------------------------------------------------------ sessão e cadastros de apoio
  api.get('/auth/me', (req, res) => res.json({ user: req.user }));

  api.get('/meta', async (req, res) => {
    const [teams, categories, techs, sla] = await Promise.all([
      db.query(`SELECT t.*, COALESCE(json_agg(m.user_id) FILTER (WHERE m.user_id IS NOT NULL), '[]') AS members
                FROM teams t LEFT JOIN team_members m ON m.team_id = t.id GROUP BY t.id ORDER BY t.name`),
      db.query('SELECT * FROM categories ORDER BY name'),
      db.query("SELECT id, name, role FROM users WHERE role IN ('tecnico','admin') AND active ORDER BY name"),
      db.query("SELECT * FROM sla_policies ORDER BY array_position(ARRAY['critica','alta','media','baixa'], priority)"),
    ]);
    res.json({
      demo,
      teams: teams.rows,
      categories: req.user.role === 'solicitante' ? categories.rows.filter((c) => c.active) : categories.rows,
      technicians: isStaff(req.user) ? techs.rows : [],
      sla: sla.rows,
      status_labels: STATUS_LABEL,
      priority_labels: PRIORITY_LABEL,
    });
  });

  // ------------------------------------------------------------ chamados
  api.get('/tickets', async (req, res) => {
    const where = [];
    const params = [];
    const p = (v) => { params.push(v); return `$${params.length}`; };
    const f = req.query;

    if (req.user.role === 'solicitante') where.push(`t.requester_id = ${p(req.user.id)}`);
    if (f.status === 'abertos') where.push("t.status IN ('novo','em_atendimento','aguardando_solicitante')");
    else if (f.status === 'encerrados') where.push("t.status IN ('resolvido','fechado','cancelado')");
    else if (f.status) where.push(`t.status = ${p(f.status)}`);
    if (f.priority) where.push(`t.priority = ${p(f.priority)}`);
    if (f.team_id) where.push(`t.team_id = ${p(Number(f.team_id))}`);
    if (f.category_id) where.push(`t.category_id = ${p(Number(f.category_id))}`);
    if (f.requester_id && isStaff(req.user)) where.push(`t.requester_id = ${p(Number(f.requester_id))}`);
    if (f.assignee === 'me') where.push(`t.assignee_id = ${p(req.user.id)}`);
    else if (f.assignee === 'none') where.push('t.assignee_id IS NULL');
    else if (f.assignee) where.push(`t.assignee_id = ${p(Number(f.assignee))}`);
    if (f.scope === 'minhas_filas') {
      where.push(`t.team_id IN (SELECT team_id FROM team_members WHERE user_id = ${p(req.user.id)})`);
    }
    if (f.q) {
      const term = String(f.q).trim();
      const num = term.replace(/^hd-?/i, '');
      where.push(`(t.title ILIKE ${p(`%${term}%`)} OR t.description ILIKE $${params.length}`
        + (/^\d+$/.test(num) ? ` OR t.number = ${p(Number(num))})` : ')'));
    }
    const sortMap = {
      recentes: 't.created_at DESC',
      antigos: 't.created_at ASC',
      prioridade: "array_position(ARRAY['critica','alta','media','baixa'], t.priority), t.created_at",
      prazo: 't.resolution_due_at + make_interval(mins => t.paused_minutes) ASC',
      atualizados: 't.updated_at DESC',
    };
    const order = sortMap[f.sort] || sortMap.recentes;
    const limit = Math.min(200, Math.max(1, Number(f.limit) || 50));
    const offset = Math.max(0, Number(f.offset) || 0);
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const { rows } = await db.query(
      `SELECT t.*, r.name AS requester_name, r.department AS requester_department, a.name AS assignee_name,
         tm.name AS team_name, c.name AS category_name,
         (SELECT COUNT(*) FROM comments cm WHERE cm.ticket_id = t.id AND NOT cm.internal)::int AS comment_count
       FROM tickets t
       JOIN users r ON r.id = t.requester_id
       LEFT JOIN users a ON a.id = t.assignee_id
       LEFT JOIN teams tm ON tm.id = t.team_id
       LEFT JOIN categories c ON c.id = t.category_id
       ${whereSql} ORDER BY ${order}`, params);

    const policies = await getPolicies(db);
    let items = rows.map((t) => decorate(t, policies));
    // filtro por situação do SLA usa o cálculo em tempo real (inclui pausas)
    if (f.sla) items = items.filter((t) => t.sla.status === f.sla);
    res.json({ total: items.length, items: items.slice(offset, offset + limit) });
  });

  api.post('/tickets', async (req, res) => {
    const ticket = await createTicket(db, req.user, req.body);
    res.status(201).json(decorate(ticket, await getPolicies(db)));
  });

  api.get('/tickets/:id', async (req, res) => {
    const t = await loadTicket(db, Number(req.params.id));
    assertCanView(req.user, t);
    const staffUser = isStaff(req.user);
    const [comments, events, files, people, history] = await Promise.all([
      db.query(`SELECT c.*, u.name AS author_name, u.role AS author_role FROM comments c JOIN users u ON u.id = c.author_id
                WHERE c.ticket_id = $1 ${staffUser ? '' : 'AND NOT c.internal'} ORDER BY c.created_at`, [t.id]),
      db.query(`SELECT e.*, u.name AS actor_name FROM ticket_events e LEFT JOIN users u ON u.id = e.actor_id
                WHERE e.ticket_id = $1 ORDER BY e.created_at, e.id`, [t.id]),
      db.query(`SELECT a.id, a.filename, a.mime_type, a.size_bytes, a.created_at, u.name AS uploaded_by_name
                FROM attachments a JOIN users u ON u.id = a.uploaded_by WHERE a.ticket_id = $1 ORDER BY a.created_at`, [t.id]),
      db.query(`SELECT r.id AS requester_id, r.name AS requester_name, r.email AS requester_email,
                  r.department AS requester_department, r.phone AS requester_phone,
                  a.name AS assignee_name, tm.name AS team_name, c.name AS category_name
                FROM users r LEFT JOIN users a ON a.id = $2 LEFT JOIN teams tm ON tm.id = $3
                LEFT JOIN categories c ON c.id = $4 WHERE r.id = $1`,
      [t.requester_id, t.assignee_id, t.team_id, t.category_id]),
      staffUser
        ? db.query(`SELECT id, number, title, status, priority, created_at FROM tickets
                    WHERE requester_id = $1 AND id <> $2 ORDER BY created_at DESC LIMIT 6`, [t.requester_id, t.id])
        : { rows: [] },
    ]);
    const visibleEvents = staffUser ? events.rows : events.rows.filter((e) => !['sla_alerta', 'escalonado'].includes(e.kind));
    res.json({
      ticket: decorate({ ...t, ...people.rows[0] }, await getPolicies(db)),
      comments: comments.rows,
      events: visibleEvents,
      attachments: files.rows,
      requester_history: history.rows.map((h) => ({ ...h, code: code(h.number) })),
    });
  });

  api.patch('/tickets/:id', staff, async (req, res) => {
    const t = await updateTicket(db, req.user, Number(req.params.id), req.body);
    res.json(decorate(t, await getPolicies(db)));
  });

  api.post('/tickets/:id/assume', staff, async (req, res) => {
    const current = await loadTicket(db, Number(req.params.id));
    const changes = { assignee_id: req.user.id };
    if (current.status === 'novo') changes.status = 'em_atendimento';
    const t = await updateTicket(db, req.user, current.id, changes);
    res.json(decorate(t, await getPolicies(db)));
  });

  api.post('/tickets/:id/comments', async (req, res) => {
    res.status(201).json(await addComment(db, req.user, Number(req.params.id), req.body));
  });

  api.post('/tickets/:id/escalate', staff, async (req, res) => {
    const t = await escalate(db, req.user, Number(req.params.id), req.body);
    res.json(decorate(t, await getPolicies(db)));
  });

  api.post('/tickets/:id/actions/:action', async (req, res) => {
    const t = await requesterAction(db, req.user, Number(req.params.id), req.params.action, req.body);
    res.json(decorate(t, await getPolicies(db)));
  });

  api.post('/tickets/:id/attachments', upload.array('files', 5), async (req, res) => {
    const t = await loadTicket(db, Number(req.params.id));
    assertCanView(req.user, t);
    if (['fechado', 'cancelado'].includes(t.status)) throw new HttpError(409, 'Chamado encerrado não recebe anexos.');
    if (!req.files?.length) throw new HttpError(400, 'Selecione pelo menos um arquivo.');
    const saved = [];
    for (const f of req.files) {
      const name = Buffer.from(f.originalname, 'latin1').toString('utf8');
      const ext = path.extname(name).toLowerCase();
      if (!ALLOWED_EXT.has(ext)) throw new HttpError(400, `Tipo de arquivo não permitido: ${ext || name}`);
      const { rows } = await db.query(
        `INSERT INTO attachments (ticket_id, uploaded_by, filename, mime_type, size_bytes, content)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, filename, mime_type, size_bytes, created_at`,
        [t.id, req.user.id, name, f.mimetype || 'application/octet-stream', f.size, f.buffer]);
      saved.push(rows[0]);
      await logEvent(db, t.id, req.user.id, 'anexo', { filename: name, size: f.size });
    }
    res.status(201).json(saved);
  });

  api.get('/attachments/:id', async (req, res) => {
    const { rows } = await db.query('SELECT * FROM attachments WHERE id = $1', [Number(req.params.id)]);
    const a = rows[0];
    if (!a) throw new HttpError(404, 'Anexo não encontrado.');
    assertCanView(req.user, await loadTicket(db, a.ticket_id));
    res.set({
      'Content-Type': a.mime_type,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(a.filename)}`,
    });
    res.send(toBuffer(a.content));
  });

  // ------------------------------------------------------------ solicitantes (histórico)
  api.get('/requesters/:id', staff, async (req, res) => {
    const { rows } = await db.query(
      'SELECT id, name, email, department, phone, role, created_at, is_demo FROM users WHERE id = $1', [Number(req.params.id)]);
    if (!rows[0]) throw new HttpError(404, 'Usuário não encontrado.');
    const { rows: tickets } = await db.query(
      `SELECT t.*, c.name AS category_name, a.name AS assignee_name FROM tickets t
       LEFT JOIN categories c ON c.id = t.category_id LEFT JOIN users a ON a.id = t.assignee_id
       WHERE t.requester_id = $1 ORDER BY t.created_at DESC`, [rows[0].id]);
    const policies = await getPolicies(db);
    const items = tickets.map((t) => decorate(t, policies));
    const rated = items.filter((t) => t.satisfaction);
    const cats = {};
    for (const t of items) cats[t.category_name || 'Sem categoria'] = (cats[t.category_name || 'Sem categoria'] || 0) + 1;
    res.json({
      user: rows[0],
      stats: {
        total: items.length,
        abertos: items.filter((t) => OPEN_STATUSES.includes(t.status)).length,
        reabertos: (await db.query(
          "SELECT COUNT(DISTINCT e.ticket_id)::int AS n FROM ticket_events e JOIN tickets t ON t.id = e.ticket_id WHERE e.kind = 'reaberto' AND t.requester_id = $1",
          [rows[0].id])).rows[0].n,
        csat: rated.length ? Math.round((rated.reduce((s, t) => s + t.satisfaction, 0) / rated.length) * 10) / 10 : null,
        categorias: Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([nome, total]) => ({ nome, total })),
      },
      tickets: items,
    });
  });

  // ------------------------------------------------------------ usuários
  api.get('/users', staff, async (req, res) => {
    const params = [];
    const where = [];
    if (req.query.role) { params.push(req.query.role); where.push(`u.role = $${params.length}`); }
    if (req.query.q) {
      params.push(`%${req.query.q}%`);
      where.push(`(u.name ILIKE $${params.length} OR u.email ILIKE $${params.length} OR u.department ILIKE $${params.length})`);
    }
    const { rows } = await db.query(
      `SELECT u.id, u.name, u.email, u.role, u.department, u.phone, u.active, u.is_demo, u.created_at,
         COALESCE(json_agg(m.team_id) FILTER (WHERE m.team_id IS NOT NULL), '[]') AS team_ids,
         (SELECT COUNT(*) FROM tickets t WHERE t.requester_id = u.id)::int AS tickets_abertos_por,
         (SELECT COUNT(*) FROM tickets t WHERE t.assignee_id = u.id AND t.status IN ('novo','em_atendimento','aguardando_solicitante'))::int AS fila_atual
       FROM users u LEFT JOIN team_members m ON m.user_id = u.id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       GROUP BY u.id ORDER BY u.active DESC, u.name LIMIT 300`, params);
    res.json(rows);
  });

  api.post('/users', admin, async (req, res) => {
    const b = req.body;
    const user = validateUser(b, true);
    const { rows: dup } = await db.query('SELECT 1 FROM users WHERE lower(email) = $1', [user.email]);
    if (dup.length) throw new HttpError(409, 'Já existe um usuário com este e-mail.');
    const created = await db.tx(async (q) => {
      const { rows } = await q.query(
        `INSERT INTO users (name, email, password_hash, role, department, phone) VALUES ($1,$2,$3,$4,$5,$6)
         RETURNING id, name, email, role, department, phone, active`,
        [user.name, user.email, hashPassword(b.password), user.role, user.department, user.phone]);
      await setTeams(q, rows[0].id, b.team_ids);
      return rows[0];
    });
    res.status(201).json(created);
  });

  api.patch('/users/:id', admin, async (req, res) => {
    const id = Number(req.params.id);
    const b = req.body;
    const user = validateUser(b, false);
    if (id === req.user.id && (b.active === false || (user.role && user.role !== 'admin'))) {
      throw new HttpError(400, 'Você não pode desativar nem rebaixar o próprio usuário.');
    }
    const updated = await db.tx(async (q) => {
      const set = {};
      for (const k of ['name', 'role', 'department', 'phone']) if (user[k] !== undefined) set[k] = user[k];
      if (user.email) set.email = user.email;
      if (typeof b.active === 'boolean') set.active = b.active;
      if (b.password) set.password_hash = hashPassword(b.password);
      const cols = Object.keys(set);
      if (cols.length) {
        await q.query(`UPDATE users SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`,
          [id, ...cols.map((c) => set[c])]);
      }
      if (b.team_ids) await setTeams(q, id, b.team_ids);
      const { rows } = await q.query('SELECT id, name, email, role, department, phone, active FROM users WHERE id = $1', [id]);
      if (!rows[0]) throw new HttpError(404, 'Usuário não encontrado.');
      return rows[0];
    });
    res.json(updated);
  });

  // ------------------------------------------------------------ filas, categorias e SLA (administração)
  api.post('/teams', admin, async (req, res) => {
    const name = String(req.body.name || '').trim();
    if (name.length < 2) throw new HttpError(400, 'Informe o nome da fila.');
    const { rows } = await db.query(
      'INSERT INTO teams (name, description, escalation_team_id) VALUES ($1,$2,$3) RETURNING *',
      [name, String(req.body.description || ''), req.body.escalation_team_id || null]);
    res.status(201).json(rows[0]);
  });

  api.patch('/teams/:id', admin, async (req, res) => {
    const id = Number(req.params.id);
    if (Number(req.body.escalation_team_id) === id) throw new HttpError(400, 'A fila não pode escalonar para ela mesma.');
    const { rows } = await db.query(
      `UPDATE teams SET name = COALESCE($2, name), description = COALESCE($3, description),
         escalation_team_id = $4 WHERE id = $1 RETURNING *`,
      [id, req.body.name || null, req.body.description ?? null, req.body.escalation_team_id || null]);
    if (!rows[0]) throw new HttpError(404, 'Fila não encontrada.');
    res.json(rows[0]);
  });

  api.post('/categories', admin, async (req, res) => {
    const b = req.body;
    if (String(b.name || '').trim().length < 2) throw new HttpError(400, 'Informe o nome da categoria.');
    const { rows } = await db.query(
      `INSERT INTO categories (name, description, default_team_id, ticket_type) VALUES ($1,$2,$3,$4) RETURNING *`,
      [b.name.trim(), b.description || '', b.default_team_id || null, b.ticket_type === 'requisicao' ? 'requisicao' : 'incidente']);
    res.status(201).json(rows[0]);
  });

  api.patch('/categories/:id', admin, async (req, res) => {
    const b = req.body;
    const { rows } = await db.query(
      `UPDATE categories SET name = COALESCE($2, name), description = COALESCE($3, description),
         default_team_id = $4, ticket_type = COALESCE($5, ticket_type), active = COALESCE($6, active)
       WHERE id = $1 RETURNING *`,
      [Number(req.params.id), b.name || null, b.description ?? null, b.default_team_id || null,
        ['incidente', 'requisicao'].includes(b.ticket_type) ? b.ticket_type : null,
        typeof b.active === 'boolean' ? b.active : null]);
    if (!rows[0]) throw new HttpError(404, 'Categoria não encontrada.');
    res.json(rows[0]);
  });

  api.put('/sla/:priority', admin, async (req, res) => {
    const r = Number(req.body.response_minutes);
    const s = Number(req.body.resolution_minutes);
    const w = Number(req.body.warn_percent || 75);
    if (!(r > 0 && s > 0) || r > s) throw new HttpError(400, 'O prazo de resposta deve ser positivo e menor que o de solução.');
    if (!(w >= 1 && w <= 99)) throw new HttpError(400, 'O alerta deve ficar entre 1% e 99% do prazo.');
    const { rows } = await db.query(
      `INSERT INTO sla_policies (priority, response_minutes, resolution_minutes, warn_percent) VALUES ($1,$2,$3,$4)
       ON CONFLICT (priority) DO UPDATE SET response_minutes = $2, resolution_minutes = $3, warn_percent = $4 RETURNING *`,
      [req.params.priority, r, s, w]);
    res.json(rows[0]);
  });

  // ------------------------------------------------------------ base de conhecimento
  api.get('/kb', async (req, res) => {
    const staffUser = isStaff(req.user);
    const { rows } = await db.query(
      `SELECT k.id, k.title, k.summary, k.tags, k.views, k.helpful_yes, k.helpful_no, k.published, k.updated_at,
         k.category_id, c.name AS category_name, u.name AS author_name, k.body
       FROM kb_articles k LEFT JOIN categories c ON c.id = k.category_id LEFT JOIN users u ON u.id = k.author_id
       ${staffUser ? '' : 'WHERE k.published'} ORDER BY k.views DESC`);
    let items = rows;
    if (req.query.category_id) items = items.filter((k) => k.category_id === Number(req.query.category_id));
    if (req.query.q) items = rankArticles(items, req.query.q);
    res.json(items.slice(0, Number(req.query.limit) || 100).map(({ body, ...k }) => k));
  });

  api.get('/kb/:id', async (req, res) => {
    const { rows } = await db.query(
      `UPDATE kb_articles SET views = views + 1 WHERE id = $1 ${isStaff(req.user) ? '' : 'AND published'}
       RETURNING *`, [Number(req.params.id)]);
    if (!rows[0]) throw new HttpError(404, 'Artigo não encontrado.');
    const { rows: extra } = await db.query(
      'SELECT c.name AS category_name, u.name AS author_name FROM kb_articles k LEFT JOIN categories c ON c.id = k.category_id LEFT JOIN users u ON u.id = k.author_id WHERE k.id = $1',
      [rows[0].id]);
    res.json({ ...rows[0], ...extra[0] });
  });

  api.post('/kb', staff, async (req, res) => {
    const a = validateArticle(req.body);
    const { rows } = await db.query(
      `INSERT INTO kb_articles (title, summary, body, category_id, tags, author_id, published, source_ticket_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [a.title, a.summary, a.body, a.category_id, a.tags, req.user.id, a.published, req.body.source_ticket_id || null]);
    if (req.body.source_ticket_id) {
      await logEvent(db, Number(req.body.source_ticket_id), req.user.id, 'artigo_criado', { article_id: rows[0].id, title: a.title });
    }
    res.status(201).json(rows[0]);
  });

  api.patch('/kb/:id', staff, async (req, res) => {
    const a = validateArticle(req.body);
    const { rows } = await db.query(
      `UPDATE kb_articles SET title = $2, summary = $3, body = $4, category_id = $5, tags = $6, published = $7,
         updated_at = now() WHERE id = $1 RETURNING *`,
      [Number(req.params.id), a.title, a.summary, a.body, a.category_id, a.tags, a.published]);
    if (!rows[0]) throw new HttpError(404, 'Artigo não encontrado.');
    res.json(rows[0]);
  });

  api.post('/kb/:id/feedback', async (req, res) => {
    const col = req.body.helpful ? 'helpful_yes' : 'helpful_no';
    const { rows } = await db.query(
      `UPDATE kb_articles SET ${col} = ${col} + 1 WHERE id = $1 RETURNING helpful_yes, helpful_no`, [Number(req.params.id)]);
    if (!rows[0]) throw new HttpError(404, 'Artigo não encontrado.');
    res.json(rows[0]);
  });

  // ------------------------------------------------------------ notificações
  api.get('/notifications', async (req, res) => {
    const { rows } = await db.query(
      `SELECT n.*, t.number FROM notifications n LEFT JOIN tickets t ON t.id = n.ticket_id
       WHERE n.user_id = $1 ORDER BY n.created_at DESC LIMIT 30`, [req.user.id]);
    const { rows: c } = await db.query('SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = $1 AND NOT read', [req.user.id]);
    res.json({ unread: c[0].n, items: rows });
  });

  api.post('/notifications/read', async (req, res) => {
    if (req.body.id) await db.query('UPDATE notifications SET read = TRUE WHERE id = $1 AND user_id = $2', [req.body.id, req.user.id]);
    else await db.query('UPDATE notifications SET read = TRUE WHERE user_id = $1', [req.user.id]);
    res.json({ ok: true });
  });

  // ------------------------------------------------------------ indicadores
  api.get('/dashboard', staff, async (req, res) => {
    res.json(await dashboard(db, { days: req.query.days, teamId: req.query.team_id || null }));
  });

  api.use((req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));
  app.use('/api', api);

  // ------------------------------------------------------------ front-end
  if (existsSync(WEB_DIST)) {
    app.use(express.static(WEB_DIST, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(WEB_DIST, 'index.html')));
  }

  // ------------------------------------------------------------ erros
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Arquivo maior que 5 MB.' : 'Envio de arquivos inválido.';
      return res.status(400).json({ error: msg });
    }
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido.' });
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    if (err.code === '23505') return res.status(409).json({ error: 'Registro duplicado.' });
    if (err.code === '22P02' || err.code === '23514' || err.code === '23503') {
      return res.status(400).json({ error: 'Dados inválidos.' });
    }
    console.error(err);
    res.status(500).json({ error: 'Erro interno. Tente novamente.' });
  });

  return app;
}

// ---------------------------------------------------------------- auxiliares

function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, role: u.role, department: u.department };
}

function validateUser(b, creating) {
  const out = {};
  if (creating || b.name !== undefined) {
    out.name = String(b.name || '').trim();
    if (out.name.length < 3) throw new HttpError(400, 'Informe o nome completo.');
  }
  if (creating || b.email !== undefined) {
    out.email = String(b.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) throw new HttpError(400, 'E-mail inválido.');
  }
  if (creating || b.role !== undefined) {
    out.role = b.role;
    if (!['solicitante', 'tecnico', 'admin'].includes(out.role)) throw new HttpError(400, 'Perfil inválido.');
  }
  if (creating && String(b.password || '').length < 8) throw new HttpError(400, 'A senha precisa ter pelo menos 8 caracteres.');
  if (!creating && b.password && String(b.password).length < 8) throw new HttpError(400, 'A senha precisa ter pelo menos 8 caracteres.');
  if (b.department !== undefined || creating) out.department = String(b.department || '').trim();
  if (b.phone !== undefined || creating) out.phone = String(b.phone || '').trim();
  return out;
}

async function setTeams(q, userId, teamIds) {
  if (!Array.isArray(teamIds)) return;
  await q.query('DELETE FROM team_members WHERE user_id = $1', [userId]);
  for (const tid of teamIds) {
    await q.query('INSERT INTO team_members (team_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [Number(tid), userId]);
  }
}

function validateArticle(b) {
  const title = String(b.title || '').trim();
  const body = String(b.body || '').trim();
  if (title.length < 5) throw new HttpError(400, 'Informe um título com pelo menos 5 caracteres.');
  if (body.length < 20) throw new HttpError(400, 'O conteúdo do artigo está muito curto.');
  return {
    title, body,
    summary: String(b.summary || '').trim(),
    tags: String(b.tags || '').trim(),
    category_id: b.category_id ? Number(b.category_id) : null,
    published: b.published !== false,
  };
}

/** Busca simples por relevância: título pesa mais que tags, resumo e corpo. */
export function rankArticles(items, query) {
  const words = normalize(query).split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  if (!words.length) return items;
  return items
    .map((k) => {
      const title = normalize(k.title);
      const tags = normalize(k.tags);
      const summary = normalize(k.summary);
      const body = normalize(k.body);
      let score = 0;
      for (const w of words) {
        if (title.includes(w)) score += 5;
        if (tags.includes(w)) score += 3;
        if (summary.includes(w)) score += 2;
        if (body.includes(w)) score += 1;
      }
      return { ...k, score };
    })
    .filter((k) => k.score > 0)
    .sort((a, b) => b.score - a.score || b.views - a.views);
}

export { notify };

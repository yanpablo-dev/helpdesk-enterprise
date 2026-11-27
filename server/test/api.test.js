// Testes de ponta a ponta da API com PostgreSQL (PGlite em memória ou DATABASE_URL no CI).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db.js';
import { createApp } from '../src/app.js';
import { seedDemo, DEMO_PASSWORD, DEMO_DOMAIN } from '../src/seed.js';
import { runSlaSweep } from '../src/tickets.js';

let db;
let server;
let base;
const tokens = {};

async function call(method, path, { as, body, form } = {}) {
  const headers = {};
  if (as) headers.authorization = `Bearer ${tokens[as]}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${base}/api${path}`, { method, headers, body: payload });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, data, headers: res.headers };
}

before(async () => {
  db = await openDatabase({ url: process.env.DATABASE_URL, dataDir: '' });
  await seedDemo(db, { tickets: 40, force: true });
  server = createApp(db, { demo: true }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const who of ['admin', 'tecnico', 'solicitante']) {
    const r = await call('POST', '/auth/login', { body: { email: `${who}@${DEMO_DOMAIN}`, password: DEMO_PASSWORD } });
    assert.equal(r.status, 200, `login ${who}`);
    tokens[who] = r.data.token;
  }
  const other = await call('POST', '/auth/login', { body: { email: `bruno.carvalho@${DEMO_DOMAIN}`, password: DEMO_PASSWORD } });
  tokens.outro = other.data.token;
});

after(async () => {
  server?.close();
  await db?.close();
});

test('login inválido e rota protegida', async () => {
  assert.equal((await call('POST', '/auth/login', { body: { email: `admin@${DEMO_DOMAIN}`, password: 'errada' } })).status, 401);
  assert.equal((await call('GET', '/tickets')).status, 401);
  const demo = await call('GET', '/auth/demo-accounts');
  assert.equal(demo.data.demo, true);
  assert.deepEqual(demo.data.accounts.map((a) => a.role).sort(), ['admin', 'solicitante', 'tecnico']);
});

test('ciclo completo: abertura, atendimento, pausa, solução, avaliação', async () => {
  const meta = await call('GET', '/meta', { as: 'solicitante' });
  const vpn = meta.data.categories.find((c) => c.name.startsWith('VPN'));

  const created = await call('POST', '/tickets', { as: 'solicitante', body: {
    title: 'VPN não conecta no notebook', description: 'Erro de tempo esgotado ao conectar de casa.',
    category_id: vpn.id, impact: 'medio', urgency: 'alta',
  } });
  assert.equal(created.status, 201);
  const t = created.data;
  assert.equal(t.priority, 'alta');
  assert.equal(t.status, 'novo');
  assert.equal(t.team_id, vpn.default_team_id, 'vai para a fila padrão da categoria');
  assert.match(t.code, /^HD-\d+$/);

  // solicitante não pode alterar pela rota da equipe
  assert.equal((await call('PATCH', `/tickets/${t.id}`, { as: 'solicitante', body: { status: 'resolvido' } })).status, 403);
  // outro solicitante não enxerga o chamado
  assert.equal((await call('GET', `/tickets/${t.id}`, { as: 'outro' })).status, 404);

  const assumed = await call('POST', `/tickets/${t.id}/assume`, { as: 'tecnico' });
  assert.equal(assumed.data.status, 'em_atendimento');
  assert.ok(assumed.data.first_response_at, 'primeira resposta registrada');

  await call('POST', `/tickets/${t.id}/comments`, { as: 'tecnico', body: { body: 'Nota só para a equipe', internal: true } });
  await call('POST', `/tickets/${t.id}/comments`, { as: 'tecnico', body: { body: 'Pode testar de novo?' } });
  const paused = await call('PATCH', `/tickets/${t.id}`, { as: 'tecnico', body: { status: 'aguardando_solicitante' } });
  assert.equal(paused.data.sla.status, 'pausado');

  // resposta do solicitante retoma o atendimento automaticamente
  await call('POST', `/tickets/${t.id}/comments`, { as: 'solicitante', body: { body: 'Testei e continua.' } });
  const view = await call('GET', `/tickets/${t.id}`, { as: 'solicitante' });
  assert.equal(view.data.ticket.status, 'em_atendimento');
  assert.ok(view.data.comments.every((c) => !c.internal), 'solicitante não vê nota interna');
  const staffView = await call('GET', `/tickets/${t.id}`, { as: 'tecnico' });
  assert.ok(staffView.data.comments.some((c) => c.internal));

  // resolver exige solução
  assert.equal((await call('PATCH', `/tickets/${t.id}`, { as: 'tecnico', body: { status: 'resolvido' } })).status, 400);
  const resolved = await call('PATCH', `/tickets/${t.id}`, { as: 'tecnico',
    body: { status: 'resolvido', solution: 'Cliente VPN atualizado e perfil reimportado.' } });
  assert.equal(resolved.data.status, 'resolvido');
  assert.equal(resolved.data.sla.status, 'cumprido');

  const rated = await call('POST', `/tickets/${t.id}/actions/avaliar`, { as: 'solicitante', body: { rating: 5 } });
  assert.equal(rated.data.satisfaction, 5);
  const closed = await call('POST', `/tickets/${t.id}/actions/confirmar`, { as: 'solicitante' });
  assert.equal(closed.data.status, 'fechado');
  assert.equal((await call('POST', `/tickets/${t.id}/comments`, { as: 'solicitante', body: { body: 'oi' } })).status, 409);

  const kinds = (await call('GET', `/tickets/${t.id}`, { as: 'tecnico' })).data.events.map((e) => e.kind);
  for (const k of ['aberto', 'atribuido', 'status', 'avaliado']) assert.ok(kinds.includes(k), `evento ${k}`);
});

test('reabertura pelo solicitante exige motivo', async () => {
  const c = await call('POST', '/tickets', { as: 'solicitante', body: {
    title: 'Impressora sem toner', description: 'A impressora do setor indica toner vazio.', impact: 'baixo', urgency: 'baixa' } });
  await call('PATCH', `/tickets/${c.data.id}`, { as: 'tecnico', body: { status: 'resolvido', solution: 'Toner trocado.' } });
  assert.equal((await call('POST', `/tickets/${c.data.id}/actions/reabrir`, { as: 'solicitante', body: {} })).status, 400);
  const r = await call('POST', `/tickets/${c.data.id}/actions/reabrir`, { as: 'solicitante', body: { reason: 'Continua falhando.' } });
  assert.equal(r.data.status, 'em_atendimento');
  assert.equal(r.data.resolved_at, null);
});

test('transição inválida é recusada', async () => {
  const c = await call('POST', '/tickets', { as: 'solicitante', body: {
    title: 'Teclado com defeito', description: 'Várias teclas não respondem.', impact: 'baixo', urgency: 'baixa' } });
  await call('POST', `/tickets/${c.data.id}/actions/cancelar`, { as: 'solicitante' });
  const r = await call('PATCH', `/tickets/${c.data.id}`, { as: 'tecnico', body: { status: 'em_atendimento' } });
  assert.equal(r.status, 409);
});

test('varredura de SLA alerta, viola e escalona para N2', async () => {
  const meta = await call('GET', '/meta', { as: 'admin' });
  const n1 = meta.data.teams.find((t) => t.name.startsWith('Service Desk'));
  const impressora = meta.data.categories.find((c) => c.default_team_id === n1.id);
  const c = await call('POST', '/tickets', { as: 'solicitante', body: {
    title: 'Todas as impressoras pararam', description: 'Nenhuma impressora do prédio funciona.',
    category_id: impressora.id, impact: 'alto', urgency: 'alta' } });
  const t = c.data; // crítica: resposta 15 min, solução 4 h
  const created = new Date(t.created_at).getTime();

  const s1 = await runSlaSweep(db, new Date(created + 200 * 60_000)); // 83% do prazo
  assert.ok(s1.alertas >= 1);
  assert.ok(s1.respostas_violadas >= 1);
  let after1 = (await call('GET', `/tickets/${t.id}`, { as: 'admin' })).data.ticket;
  assert.equal(after1.sla_warned, true);
  assert.equal(after1.response_breached, true);

  const s2 = await runSlaSweep(db, new Date(created + 250 * 60_000));
  assert.ok(s2.escalonados >= 1);
  after1 = (await call('GET', `/tickets/${t.id}`, { as: 'admin' })).data.ticket;
  assert.equal(after1.resolution_breached, true);
  assert.equal(after1.escalation_level, 1);
  assert.equal(after1.team_id, n1.escalation_team_id, 'escalonamento funcional para a fila N2');

  const notes = await call('GET', '/notifications', { as: 'admin' });
  assert.ok(notes.data.items.some((n) => n.kind === 'sla_violado' && n.ticket_id === t.id));
});

test('escalonamento manual e mudança de prioridade recalculam prazos', async () => {
  const c = await call('POST', '/tickets', { as: 'solicitante', body: {
    title: 'Sistema de BI lento', description: 'Os painéis demoram muito para carregar.', impact: 'baixo', urgency: 'baixa' } });
  const before = c.data;
  const p = await call('PATCH', `/tickets/${before.id}`, { as: 'tecnico', body: { impact: 'alto', urgency: 'alta', reason: 'Afeta a diretoria' } });
  assert.equal(p.data.priority, 'critica');
  assert.ok(new Date(p.data.resolution_due_at) < new Date(before.resolution_due_at));
  assert.equal((await call('POST', `/tickets/${before.id}/escalate`, { as: 'tecnico', body: { reason: '' } })).status, 400);
  const e = await call('POST', `/tickets/${before.id}/escalate`, { as: 'tecnico', body: { reason: 'Precisa de acesso ao servidor' } });
  assert.equal(e.data.escalation_level, 1);
});

test('anexos: envio, download e bloqueio de tipo', async () => {
  const c = await call('POST', '/tickets', { as: 'solicitante', body: {
    title: 'Erro ao abrir planilha', description: 'Aparece mensagem de arquivo corrompido.', impact: 'baixo', urgency: 'media' } });
  const form = new FormData();
  form.append('files', new Blob(['linha 1\nlinha 2'], { type: 'text/plain' }), 'erro.log');
  const up = await call('POST', `/tickets/${c.data.id}/attachments`, { as: 'solicitante', form });
  assert.equal(up.status, 201);
  const dl = await call('GET', `/attachments/${up.data[0].id}`, { as: 'tecnico' });
  assert.equal(dl.status, 200);
  assert.equal(dl.data.toString(), 'linha 1\nlinha 2');
  assert.equal((await call('GET', `/attachments/${up.data[0].id}`, { as: 'outro' })).status, 404);

  const bad = new FormData();
  bad.append('files', new Blob(['MZ']), 'programa.exe');
  assert.equal((await call('POST', `/tickets/${c.data.id}/attachments`, { as: 'solicitante', form: bad })).status, 400);
});

test('lista com filtros e visibilidade por perfil', async () => {
  const mine = await call('GET', '/tickets?limit=200', { as: 'solicitante' });
  const me = (await call('GET', '/auth/me', { as: 'solicitante' })).data.user;
  assert.ok(mine.data.items.every((t) => t.requester_id === me.id));
  const all = await call('GET', '/tickets?status=abertos&sort=prazo', { as: 'tecnico' });
  assert.ok(all.data.items.every((t) => ['novo', 'em_atendimento', 'aguardando_solicitante'].includes(t.status)));
  const crit = await call('GET', '/tickets?priority=critica', { as: 'tecnico' });
  assert.ok(crit.data.items.every((t) => t.priority === 'critica'));
  const byCode = await call('GET', `/tickets?q=${mine.data.items[0].code}`, { as: 'tecnico' });
  assert.equal(byCode.data.items[0].id, mine.data.items[0].id);
});

test('histórico por solicitante', async () => {
  const me = (await call('GET', '/auth/me', { as: 'solicitante' })).data.user;
  assert.equal((await call('GET', `/requesters/${me.id}`, { as: 'solicitante' })).status, 403);
  const h = await call('GET', `/requesters/${me.id}`, { as: 'tecnico' });
  assert.equal(h.status, 200);
  assert.equal(h.data.stats.total, h.data.tickets.length);
  assert.ok(h.data.stats.reabertos >= 1);
});

test('base de conhecimento: busca, leitura e permissão de edição', async () => {
  const r = await call('GET', `/kb?q=${encodeURIComponent('senha bloqueada')}`, { as: 'solicitante' });
  assert.ok(r.data.length > 0);
  assert.match(r.data[0].title, /senha/i);
  const art = await call('GET', `/kb/${r.data[0].id}`, { as: 'solicitante' });
  assert.equal(art.data.views, r.data[0].views + 1);
  assert.equal((await call('POST', '/kb', { as: 'solicitante', body: { title: 'x', body: 'y' } })).status, 403);
  const created = await call('POST', '/kb', { as: 'tecnico', body: {
    title: 'Como limpar o cache do navegador', body: 'Pressione Ctrl+Shift+Del e escolha o período "Todo o período".' } });
  assert.equal(created.status, 201);
  const fb = await call('POST', `/kb/${created.data.id}/feedback`, { as: 'solicitante', body: { helpful: true } });
  assert.equal(fb.data.helpful_yes, 1);
});

test('administração: apenas admin cria usuários e altera SLA', async () => {
  const novo = { name: 'Usuário Teste', email: 'teste@demo.helpdesk.local', password: 'senha-forte-1', role: 'tecnico' };
  assert.equal((await call('POST', '/users', { as: 'tecnico', body: novo })).status, 403);
  const u = await call('POST', '/users', { as: 'admin', body: novo });
  assert.equal(u.status, 201);
  assert.equal((await call('POST', '/users', { as: 'admin', body: novo })).status, 409);
  const sla = await call('PUT', '/sla/baixa', { as: 'admin', body: { response_minutes: 300, resolution_minutes: 5000, warn_percent: 80 } });
  assert.equal(sla.data.resolution_minutes, 5000);
  assert.equal((await call('PUT', '/sla/baixa', { as: 'admin', body: { response_minutes: 900, resolution_minutes: 60 } })).status, 400);
});

test('indicadores do painel', async () => {
  assert.equal((await call('GET', '/dashboard', { as: 'solicitante' })).status, 403);
  const d = await call('GET', '/dashboard?days=90', { as: 'admin' });
  assert.equal(d.status, 200);
  const k = d.data.kpis;
  assert.ok(k.abertos > 0 && k.resolvidos > 0);
  assert.ok(k.sla_solucao_pct >= 0 && k.sla_solucao_pct <= 100);
  assert.ok(k.mttr_min > 0);
  assert.equal(d.data.por_prioridade.length, 4);
  assert.equal(d.data.diario.length, 91);
});

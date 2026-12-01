// Ponto de entrada: abre o banco, cria os dados demonstrativos (se vazio), sobe a API e agenda a varredura de SLA.
import { openDatabase } from './db.js';
import { createApp } from './app.js';
import { seedDemo } from './seed.js';
import { runSlaSweep } from './tickets.js';

const PORT = Number(process.env.PORT || 3200);
const HOST = process.env.HOST || '127.0.0.1';
const DEMO = process.env.HELPDESK_DEMO !== 'false';
const SWEEP_SECONDS = Number(process.env.HELPDESK_SWEEP_SECONDS || 60);

const db = await openDatabase();
if (DEMO) {
  const r = await seedDemo(db);
  if (r.seeded) console.log(`Dados demonstrativos criados: ${r.tickets} chamados, ${r.users} usuários, ${r.articles} artigos.`);
}

const app = createApp(db, { demo: DEMO, online: process.env.HELPDESK_DEMO_ONLINE === '1' });
const server = app.listen(PORT, HOST, () => {
  console.log(`HelpDesk Enterprise em http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT} (banco: ${db.engine})`);
});

let sweeping = false;
async function sweep() {
  if (sweeping) return;
  sweeping = true;
  try {
    const s = await runSlaSweep(db);
    if (s.alertas || s.violacoes || s.respostas_violadas || s.fechados) console.log('Varredura de SLA:', s);
  } catch (err) {
    console.error('Falha na varredura de SLA:', err);
  } finally {
    sweeping = false;
  }
}
await sweep();
const timer = setInterval(sweep, SWEEP_SECONDS * 1000);

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    clearInterval(timer);
    server.close();
    await db.close();
    process.exit(0);
  });
}

// npm run seed — recria a base demonstrativa do zero (apaga os dados existentes).
import { openDatabase } from './db.js';
import { seedDemo } from './seed.js';

const db = await openDatabase();
const r = await seedDemo(db, { force: true });
console.log(`Base demonstrativa recriada (${db.engine}): ${r.tickets} chamados, ${r.users} usuários, ${r.articles} artigos.`);
await db.close();

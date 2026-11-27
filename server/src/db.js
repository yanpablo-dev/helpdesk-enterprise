// Camada de acesso ao PostgreSQL.
// - Com DATABASE_URL: usa um servidor PostgreSQL de verdade (Docker, produção, CI).
// - Sem DATABASE_URL: usa PGlite (PostgreSQL compilado para WebAssembly), gravando em
//   HELPDESK_DATA ou em memória — útil para rodar e testar sem instalar nada.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

export async function openDatabase({ url = process.env.DATABASE_URL, dataDir = process.env.HELPDESK_DATA } = {}) {
  const db = url ? await openPg(url) : await openPglite(dataDir);
  await migrate(db);
  return db;
}

async function openPg(url) {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  await pool.query('SELECT 1');
  return {
    engine: 'postgres',
    query: (text, params) => pool.query(text, params),
    exec: (text) => pool.query(text),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({ query: (t, p) => client.query(t, p) });
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

async function openPglite(dataDir) {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  await pg.waitReady;
  return {
    engine: dataDir ? 'pglite' : 'pglite-memory',
    query: (text, params) => pg.query(text, params),
    exec: (text) => pg.exec(text),
    tx: (fn) => pg.transaction((t) => fn({ query: (q, p) => t.query(q, p) })),
    close: () => pg.close(),
  };
}

async function migrate(db) {
  const sql = await readFile(path.join(here, 'schema.sql'), 'utf8');
  await db.exec(sql);
}

/** Converte bytea (Buffer no pg, Uint8Array no PGlite) para Buffer. */
export function toBuffer(value) {
  return Buffer.isBuffer(value) ? value : Buffer.from(value);
}

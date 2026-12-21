const fs = require('node:fs');
const { AsyncLocalStorage } = require('node:async_hooks');

function loadDatabaseSync() {
 if (typeof process.getBuiltinModule !== 'function') {
  throw Error('Node 22.3+ required for local SQLite fallback; set DATABASE_URL for Supabase Postgres.');
 }
 return process.getBuiltinModule('node:sqlite').DatabaseSync;
}

function toPgSql(sql) {
 let out = '';
 let idx = 0;
 let inSingle = false;
 for (let i = 0; i < sql.length; i++) {
  const ch = sql[i];
  if (inSingle) {
   out += ch;
   if (ch === "'" && sql[i + 1] === "'") {
    out += sql[++i];
   } else if (ch === "'") {
    inSingle = false;
   }
  } else if (ch === "'") {
   inSingle = true;
   out += ch;
  } else if (ch === '?') {
   out += '$' + (++idx);
  } else {
   out += ch;
  }
 }
 return out;
}

const SQLITE_SCHEMA = `PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY, company TEXT, role TEXT, url TEXT UNIQUE, source TEXT, stage TEXT, applied TEXT, via TEXT, recipient TEXT, due TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, job INTEGER REFERENCES jobs(id), day TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS leads(
 id INTEGER PRIMARY KEY, name TEXT NOT NULL, contact TEXT NOT NULL, channel TEXT NOT NULL,
 owner TEXT NOT NULL, stage TEXT NOT NULL, due TEXT, task TEXT NOT NULL,
 account TEXT NOT NULL DEFAULT '', last_contact TEXT,
 replied TEXT NOT NULL DEFAULT 'No', step TEXT NOT NULL DEFAULT '',
 version INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS lead_history(id INTEGER PRIMARY KEY, lead INTEGER NOT NULL REFERENCES leads(id), day TEXT NOT NULL, detail TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS gmail_receipts(mailbox TEXT, message TEXT, job INTEGER REFERENCES jobs(id), PRIMARY KEY(mailbox, message));
CREATE TABLE IF NOT EXISTS retries(k TEXT PRIMARY KEY, payload TEXT, response TEXT);`;

function wrapSqlite(raw) {
 const als = new AsyncLocalStorage();
 let queue = Promise.resolve();

 const adapter = {
  kind: 'sqlite',
  raw,
  async initSchema() {
   raw.exec(SQLITE_SCHEMA);
   const cols = new Set(raw.prepare('PRAGMA table_info(leads)').all().map(c => c.name));
   for (const [col, def] of [['account', "''"], ['last_contact', 'NULL'], ['replied', "'No'"], ['step', "''"]]) {
    if (!cols.has(col)) raw.exec(`ALTER TABLE leads ADD COLUMN ${col} TEXT DEFAULT ${def}`);
   }
  },
  async exec(sql) {
   raw.exec(sql);
  },
  async all(sql, params = []) {
   return raw.prepare(sql).all(...params);
  },
  async get(sql, params = []) {
   return raw.prepare(sql).get(...params);
  },
  async run(sql, params = []) {
   const r = raw.prepare(sql).run(...params);
   return { changes: Number(r.changes || 0), lastId: Number(r.lastInsertRowid || 0) };
  },
  async insert(sql, params = []) {
   const r = raw.prepare(sql).run(...params);
   return Number(r.lastInsertRowid);
  },
  async tx(fn) {
   if (als.getStore()) return fn(adapter);
   const next = queue.then(async () => {
    raw.exec('BEGIN IMMEDIATE');
    try {
     const res = await als.run(true, () => fn(adapter));
     raw.exec('COMMIT');
     return res;
    } catch (e) {
     try { raw.exec('ROLLBACK'); } catch {}
     throw e;
    }
   });
   queue = next.catch(() => {});
   return next;
  },
  async close() {
   raw.close();
  }
 };
 return adapter;
}

function createPostgres(connectionString, opts = {}) {
 const { Pool, types } = require('pg');
 // Return Postgres DATE columns as plain YYYY-MM-DD strings and BIGINT ids as JS numbers
 types.setTypeParser(1082, v => v);
 types.setTypeParser(20, v => Number(v));

 let ssl = false;
 const isLocal = /localhost|127\.0\.0\.1/.test(connectionString);
 if (!isLocal) {
  if (opts.caPath) {
   ssl = { ca: fs.readFileSync(/*turbopackIgnore: true*/ opts.caPath, 'utf8'), rejectUnauthorized: true };
  } else {
   ssl = { rejectUnauthorized: opts.sslStrict === true };
  }
 }

 const pool = new Pool({
  connectionString,
  ssl,
  max: Number(opts.poolMax || 5),
  idleTimeoutMillis: 10000,
  connectionTimeoutMillis: 10000
 });

 const als = new AsyncLocalStorage();
 const current = () => als.getStore() || pool;

 const adapter = {
  kind: 'postgres',
  pool,
  async initSchema() {
   // Verify connection and confirm tables exist (schema managed via Supabase migrations)
   await pool.query('SELECT 1 FROM public.jobs LIMIT 0');
   await pool.query('SELECT 1 FROM public.leads LIMIT 0');
   await pool.query('SELECT 1 FROM public.gmail_receipts LIMIT 0');
   await pool.query('SELECT 1 FROM public.retries LIMIT 0');
  },
  async exec(sql) {
   await current().query(sql);
  },
  async all(sql, params = []) {
   const r = await current().query(toPgSql(sql), params);
   return r.rows;
  },
  async get(sql, params = []) {
   const r = await current().query(toPgSql(sql), params);
   return r.rows[0];
  },
  async run(sql, params = []) {
   const r = await current().query(toPgSql(sql), params);
   return { changes: Number(r.rowCount || 0), lastId: 0 };
  },
  async insert(sql, params = []) {
   const pgSql = /\breturning\b/i.test(sql) ? toPgSql(sql) : toPgSql(sql) + ' RETURNING id';
   const r = await current().query(pgSql, params);
   return Number(r.rows[0].id);
  },
  async tx(fn) {
   if (als.getStore()) return fn(adapter);
   const client = await pool.connect();
   try {
    await client.query('BEGIN');
    const res = await als.run(client, () => fn(adapter));
    await client.query('COMMIT');
    return res;
   } catch (e) {
    try { await client.query('ROLLBACK'); } catch {}
    throw e;
   } finally {
    client.release();
   }
  },
  async close() {
   await pool.end();
  }
 };
 return adapter;
}

async function openDb(options = {}) {
 const databaseUrl = options.databaseUrl ?? process.env.DATABASE_URL;
 if (databaseUrl && databaseUrl.trim()) {
  const db = createPostgres(databaseUrl.trim(), {
   poolMax: options.poolMax ?? process.env.PG_POOL_MAX,
   caPath: options.caPath ?? process.env.PG_SSL_CA,
   sslStrict: process.env.PG_SSL_STRICT === 'true'
  });
  await db.initSchema();
  return db;
 }
 const DatabaseSync = loadDatabaseSync();
 const sqlitePath = options.sqlitePath ?? process.env.CRM_DB ?? 'crm.sqlite';
 const db = wrapSqlite(new DatabaseSync(sqlitePath));
 await db.initSchema();
 return db;
}

module.exports = { openDb, wrapSqlite, toPgSql };

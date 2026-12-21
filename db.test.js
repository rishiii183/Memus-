const {test} = require('node:test');
const assert = require('node:assert/strict');
const {DatabaseSync} = require('node:sqlite');
const {toPgSql, wrapSqlite} = require('./db');

test('toPgSql converts ? placeholders outside single-quoted literals', () => {
 assert.equal(
  toPgSql("UPDATE jobs SET note=COALESCE(NULLIF(?,''),'?'), due=? WHERE id=? AND via='what''s?'"),
  "UPDATE jobs SET note=COALESCE(NULLIF($1,''),'?'), due=$2 WHERE id=$3 AND via='what''s?'"
 );
});

test('wrapSqlite supports nested tx() and atomic rollback', async () => {
 const db = wrapSqlite(new DatabaseSync(':memory:'));
 await db.initSchema();

 await db.tx(async () => {
  const id = await db.insert('INSERT INTO jobs(company,role,stage) VALUES(?,?,?)', ['A', 'Dev', 'saved']);
  await db.tx(async () => {
   await db.run('INSERT INTO events(job,day,detail) VALUES(?,?,?)', [id, '2026-12-21', 'Opening saved']);
  });
 });
 assert.equal((await db.get('SELECT COUNT(*) AS n FROM jobs')).n, 1);
 assert.equal((await db.get('SELECT COUNT(*) AS n FROM events')).n, 1);

 await assert.rejects(() => db.tx(async () => {
  await db.insert('INSERT INTO jobs(company,role,stage) VALUES(?,?,?)', ['RollbackCo', 'Dev', 'saved']);
  throw Error('boom');
 }));
 assert.equal((await db.get('SELECT COUNT(*) AS n FROM jobs')).n, 1);
 await db.close();
});

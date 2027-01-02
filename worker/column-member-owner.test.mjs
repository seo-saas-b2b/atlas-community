import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import assert from 'node:assert/strict';
import { manage } from './collaboration.mjs';

test('owner grants, lists, replaces and revokes selected columns without changing membership or ACL', async (t) => {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec(`CREATE TABLE spaces(id TEXT PRIMARY KEY,version INTEGER,accessVersion INTEGER,acl TEXT);
    CREATE TABLE members(wid TEXT,uid TEXT,role TEXT);
    CREATE TABLE people(id TEXT,email TEXT,name TEXT);
    CREATE TABLE grants(hash TEXT PRIMARY KEY,wid TEXT,kind TEXT,role TEXT,pid TEXT,expires INTEGER,label TEXT,email TEXT,issuedBy TEXT);
    CREATE TABLE accessLog(id TEXT,wid TEXT,actor TEXT,action TEXT,detail TEXT,created INTEGER);
    INSERT INTO spaces VALUES('w',1,1,'{}');
    INSERT INTO members VALUES('w','owner','owner'),('w','guest','guest');
    INSERT INTO people VALUES('owner','owner@example.test','Owner'),('guest','guest@example.test','Guest');`);
  const stmt = (query, ...args) => ({ run: () => ({ meta: sql.prepare(query).run(...args) }) });
  const db = { prepare(query) { return { all: () => ({ results: sql.prepare(query).all() }), run: () => sql.prepare(query).run() }; }, batch(ops) { sql.exec('BEGIN'); try { const result = ops.map((op) => op.run()); sql.exec('COMMIT'); return result; } catch (e) { sql.exec('ROLLBACK'); throw e; } } };
  const data = { pages: [{ id: 'db', title: 'Database', db: { rows: [], properties: [{ id: 'private', type: 'text' }] } }] };
  const call = async (a, b = {}, uid = 'owner', role = 'owner', extra = {}) => {
    const s = { ...sql.prepare('SELECT * FROM spaces WHERE id=?').get('w'), role };
    return manage({ a, b: { pageId: 'db', ...b }, s, uid, name: uid, db, stmt,
      all: (query, ...args) => sql.prepare(query).all(...args),
      one: (query, ...args) => sql.prepare(query).get(...args),
      read: async () => data, ...extra });
  };
  assert.deepEqual((await call('columnMemberInfo')).grants, []);
  assert.ok(!sql.prepare('PRAGMA table_info(grants)').all().some((column) => column.name === 'readFields'));
  await assert.rejects(call('columnMemberGrant', { userId: 'guest', readFields: ['title'] }, 'guest', 'guest'));
  await assert.rejects(call('columnMemberGrant', { userId: 'missing', readFields: ['title'] }));
  await assert.rejects(call('columnMemberGrant', { userId: 'guest', readFields: ['notes'] }));
  const expiredSession = { currentSQL: 'SELECT 1 WHERE ?=1', currentArgs: () => [0] };
  await assert.rejects(call('columnMemberGrant', { userId: 'guest', readFields: ['title'] }, 'owner', 'owner', expiredSession), { status: 409 });
  assert.equal(sql.prepare('SELECT count(*) AS n FROM grants').get().n, 0);
  await call('columnMemberGrant', { userId: 'guest', readFields: ['title'] });
  let { grants } = await call('columnMemberInfo');
  assert.equal(grants.length, 1);
  assert.deepEqual(grants[0].readFields, ['title']);
  await assert.rejects(call('columnMemberRevoke', { hash: grants[0].hash }, 'owner', 'owner', expiredSession), { status: 409 });
  assert.equal((await call('columnMemberInfo')).grants.length, 1);
  assert.ok(grants[0].expires > Date.now() + 29 * 86400000 && grants[0].expires <= Date.now() + 30 * 86400000);
  await call('columnMemberGrant', { userId: 'guest', readFields: ['private'] });
  ({ grants } = await call('columnMemberInfo'));
  assert.equal(grants.length, 1);
  assert.deepEqual(grants[0].readFields, ['private']);
  assert.equal(sql.prepare('SELECT acl FROM spaces').get().acl, '{"teams":[],"pages":{}}');
  assert.equal(sql.prepare("SELECT role FROM members WHERE uid='guest'").get().role, 'guest');
  await call('columnMemberRevoke', { hash: grants[0].hash });
  assert.deepEqual((await call('columnMemberInfo')).grants, []);
  await call('columnMemberGrant', { userId: 'guest', readFields: ['title'] });
  await call('member', { userId: 'guest', role: 'remove' });
  sql.prepare("INSERT INTO members VALUES('w','guest','guest')").run();
  assert.deepEqual((await call('columnMemberInfo')).grants, []);
});

// End-to-end: signed Discord interactions against the real Express app, on the file store.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const GUILD = 'g1';
const today = new Date().toISOString().slice(0, 10);
const dir = mkdtempSync(path.join(os.tmpdir(), 'maptap-test-'));
writeFileSync(path.join(dir, 'scores.json'), JSON.stringify({
  [today]: { [GUILD]: { u1: { username: 'Ann', total: 700, finished: true, rounds: [] }, u2: { username: 'Bob', total: 900, finished: false, rounds: [] } } },
}));
Object.assign(process.env, {
  SCORES_DIR: dir, UPSTASH_REDIS_REST_URL: '', UPSTASH_REDIS_REST_TOKEN: '', KV_REST_API_URL: '', KV_REST_API_TOKEN: '',
  DISCORD_PUBLIC_KEY: publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex'),
});

let server, base;
before(async () => {
  const { default: app } = await import('../server/app.js');
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function interact(body, { tamper = false } = {}) {
  const raw = JSON.stringify(body);
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = crypto.sign(null, Buffer.from(ts + (tamper ? raw + ' ' : raw)), privateKey).toString('hex');
  const res = await fetch(`${base}/api/interactions`, {
    method: 'POST', body: raw,
    headers: { 'Content-Type': 'application/json', 'X-Signature-Ed25519': sig, 'X-Signature-Timestamp': ts },
  });
  return { status: res.status, json: res.ok ? await res.json() : null };
}
const command = (sub, userId = 'u1') => ({ type: 2, guild_id: GUILD, member: { user: { id: userId } }, data: { name: 'maptap', type: 1, options: [{ type: 1, name: sub }] } });

test('rejects a request whose signature does not match the body', async () => {
  assert.equal((await interact({ type: 1 }, { tamper: true })).status, 401);
});

test('answers Discord\'s ping', async () => {
  assert.deepEqual((await interact({ type: 1 })).json, { type: 1 });
});

test('/maptap weekly posts the standings publicly without pinging anyone', async () => {
  const { json } = await interact(command('weekly'));
  assert.equal(json.type, 4);
  assert.equal(json.data.flags, undefined); // not ephemeral
  assert.deepEqual(json.data.allowed_mentions, { parse: [] });
  assert.match(json.data.content, /MapTap this week/);
  assert.match(json.data.content, /🥇 Ann — \*\*700\*\* \(1 day\)/);
  assert.doesNotMatch(json.data.content, /Bob/); // unfinished puzzle doesn't count
});

test('/maptap silence then unsilence toggles the player and replies privately', async () => {
  const { store } = await import('../server/store.js');
  const on = await interact(command('silence', 'u9'));
  assert.equal(on.json.data.flags, 64);
  assert.deepEqual((await store.getMeta(GUILD, 'silenced')).users, ['u9']);
  await interact(command('unsilence', 'u9'));
  assert.deepEqual((await store.getMeta(GUILD, 'silenced')).users, []);
});

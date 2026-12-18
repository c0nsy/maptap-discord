import test from 'node:test';
import assert from 'node:assert/strict';
import { createCommandSync, MAPTAP_COMMAND } from '../server/commands.js';

function setup({ registered = [], fail = false } = {}) {
  const meta = {};
  const calls = [];
  let clock = 1_000_000;
  const discord = async (method, path, body) => {
    calls.push(`${method} ${path}`);
    if (fail) throw new Error('Discord down');
    if (path === '/applications/@me') return { id: 'app1', interactions_endpoint_url: 'https://h.test/api/interactions' };
    if (method === 'GET') return registered;
    registered = [{ ...body }];
    return body;
  };
  const store = { getMeta: async (a, b) => meta[`${a}:${b}`] ?? null, setMeta: async (a, b, v) => { meta[`${a}:${b}`] = v; } };
  const sync = createCommandSync({ store, discord, now: () => clock, log: () => {} });
  return { sync, calls, tick: (ms) => { clock += ms; } };
}
const posts = (calls) => calls.filter((c) => c.startsWith('POST'));

test('a new command definition is registered once, then costs no Discord calls', async () => {
  const stale = [{ ...MAPTAP_COMMAND, options: MAPTAP_COMMAND.options.slice(1) }]; // missing "weekly"
  const { sync, calls } = setup({ registered: stale });
  assert.deepEqual(await sync.syncIfChanged('h.test'), { ok: true, synced: true });
  assert.deepEqual(posts(calls), ['POST /applications/app1/commands']);
  calls.length = 0;
  assert.deepEqual(await sync.syncIfChanged('h.test'), { ok: true, synced: false });
  assert.deepEqual(calls, []);
});

test('nothing is posted when Discord already has the same command', async () => {
  const { sync, calls } = setup({ registered: [MAPTAP_COMMAND] });
  assert.equal((await sync.syncIfChanged('h.test')).ok, true);
  assert.deepEqual(posts(calls), []);
});

test('a failed attempt is not retried until the wait is over', async () => {
  const { sync, calls, tick } = setup({ fail: true });
  assert.equal((await sync.syncIfChanged('h.test')).ok, false);
  const after = calls.length;
  assert.equal((await sync.syncIfChanged('h.test')).ok, false);
  assert.equal(calls.length, after); // throttled: Discord not called again
  tick(6 * 60 * 1000);
  await sync.syncIfChanged('h.test');
  assert.ok(calls.length > after);
});

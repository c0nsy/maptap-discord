// The /maptap slash command and its registration with Discord. Discord I/O and storage are
// injected, so the sync rules can be tested without the network.
import crypto from 'node:crypto';

export const MAPTAP_COMMAND = {
  name: 'maptap', type: 1, description: 'MapTap leaderboard and reminder settings', contexts: [0], integration_types: [0],
  options: [
    { type: 1, name: 'weekly', description: 'Show this week\'s leaderboard for this server' },
    { type: 1, name: 'silence', description: 'Stop the daily streak reminder from pinging you' },
    { type: 1, name: 'unsilence', description: 'Get daily streak reminder pings again' },
  ],
};
export const SUBCOMMANDS = MAPTAP_COMMAND.options.map((o) => o.name);

const RETRY_MS = 5 * 60 * 1000;
const META = ['app', 'commands']; // store.getMeta(scope, name)

/**
 * `discord(method, path, body)` calls Discord's REST API as the bot; `store` has getMeta/setMeta.
 * - ensure(host): compares with what Discord has and fixes any difference. Never throws.
 * - syncIfChanged(host): cheap enough for a public route. It talks to Discord only when this
 *   deployment's command definition differs from the last one Discord accepted, and after a
 *   failure it waits RETRY_MS before trying again.
 */
export function createCommandSync({ store, discord, now = Date.now, log = console.log }) {
  async function ensure(host) {
    try {
      const url = `https://${host}/api/interactions`;
      const me = await discord('GET', '/applications/@me');
      if (me.interactions_endpoint_url !== url) {
        await discord('PATCH', '/applications/@me', { interactions_endpoint_url: url });
        log('[commands] interactions endpoint set to', url);
      }
      const existing = (await discord('GET', `/applications/${me.id}/commands`)).find((c) => c.type === 1 && c.name === MAPTAP_COMMAND.name);
      const same = existing && existing.options?.length === MAPTAP_COMMAND.options.length
        && MAPTAP_COMMAND.options.every((o) => existing.options.some((e) => e.name === o.name && e.description === o.description));
      if (!same) {
        await discord('POST', `/applications/${me.id}/commands`, MAPTAP_COMMAND);
        log('[commands] registered /maptap', SUBCOMMANDS.join(', '));
      }
      return { ok: true };
    } catch (e) {
      log('[commands] setup failed:', e.message);
      return { ok: false };
    }
  }

  async function syncIfChanged(host) {
    const signature = crypto.createHash('sha256').update(JSON.stringify([MAPTAP_COMMAND, host])).digest('hex');
    const state = (await store.getMeta(...META)) || {};
    if (state.signature === signature) return { ok: true, synced: false };
    if (now() - (state.attemptAt || 0) < RETRY_MS) return { ok: false, error: 'Last attempt failed; try again in a few minutes.' };
    await store.setMeta(...META, { attemptAt: now() });
    if (!(await ensure(host)).ok) return { ok: false, error: 'Discord did not accept the commands; see the server log.' };
    await store.setMeta(...META, { signature });
    return { ok: true, synced: true };
  }

  return { ensure, syncIfChanged };
}

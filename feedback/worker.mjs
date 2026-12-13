import { DurableObject } from 'cloudflare:workers';
import { relay, reserve } from './relay.mjs';

// One coordinator across all locations. Only keyed hashes and counters enter storage.
export class FeedbackGate extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS limits (id TEXT PRIMARY KEY, last INTEGER, used INTEGER)');
  }

  async reserve(network, install) {
    const storage = this.ctx.storage;
    if (await storage.getAlarm() === null) await storage.setAlarm(Date.now() + 86400000);
    return storage.transactionSync(() => reserve(storage.sql, network, install, Date.now()));
  }

  async alarm() {
    const storage = this.ctx.storage;
    storage.sql.exec('DELETE FROM limits WHERE last <= ?', Date.now() - 86400000);
    if (storage.sql.exec('SELECT 1 FROM limits LIMIT 1').toArray().length) await storage.setAlarm(Date.now() + 86400000);
  }
}

export default {
  async fetch(request, env) {
    try { return await relay(request, env); }
    catch { return new Response(null, { status: 503 }); } // Never return an upstream error or URL.
  },
};

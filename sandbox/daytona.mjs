// Daytona driver: a sandbox from the `burner` snapshot (scripts/setup-daytona.mjs builds it from image/Dockerfile),
// code-server reached through a signed preview URL. Needs DAYTONA_API_KEY.
// Calls checked against @daytona/sdk 2.17 (dist/cjs/v0/*.d.ts): daytona.v0.create / delete / list,
// sandbox.process.executeCommand(cmd, cwd?, env?, timeout?), sandbox.getSignedPreviewUrl(port, expiresInSeconds).
import { Daytona } from '@daytona/sdk';

export const SNAPSHOT = process.env.DAYTONA_SNAPSHOT || 'burner-code-server';
const PREVIEW_TTL = Number(process.env.BURNER_PREVIEW_TTL || 3600);

export class DaytonaDriver {
  name = 'daytona';
  constructor() {
    if (!process.env.DAYTONA_API_KEY) throw new Error('DAYTONA_API_KEY is not set (put it in .env)');
    this.dt = new Daytona().v0;
  }

  async create({ label }) {
    const sb = await this.dt.create(
      {
        snapshot: SNAPSHOT,
        labels: { app: 'burner', session: label },
        autoStopInterval: 30, // minutes idle before it stops itself
        ephemeral: true, // stopped = deleted: nothing survives the session
      },
      { timeout: 120 },
    );
    return { sb, id: sb.id };
  }

  describe(h) { return `sandbox ${h.id.slice(0, 12)}`; }

  async exec(h, cmd, timeoutSec = 120) {
    const q = `'${cmd.replace(/'/g, `'\\''`)}'`;
    const r = await h.sb.process.executeCommand(`bash -lc ${q}`, undefined, undefined, timeoutSec);
    return { code: r.exitCode ?? 0, out: r.result ?? '' };
  }

  async url(h, port) {
    const signed = await h.sb.getSignedPreviewUrl(port, PREVIEW_TTL);
    return signed.url;
  }

  async destroy(h) {
    await this.dt.delete(h.sb);
  }

  async cleanupAll() {
    const items = [];
    try { for await (const sb of this.dt.list({ labels: { app: 'burner' } })) items.push(sb); } catch {}
    await Promise.all(items.map((sb) => this.dt.delete(sb).catch(() => {})));
  }
}

// Local driver: a Docker container from image/ (`npm run image`), code-server published on a random host port.
import { execFile } from 'node:child_process';

const IMAGE = process.env.BURNER_IMAGE || 'burner-sandbox:latest';

function run(args, timeoutSec = 120) {
  return new Promise((resolve) => {
    execFile('docker', args, { timeout: timeoutSec * 1000, maxBuffer: 16 << 20 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: String(stdout) + String(stderr) });
    });
  });
}

export class DockerDriver {
  name = 'docker';

  async create({ label }) {
    const r = await run(['run', '-d', '--rm', '--label', 'app=burner', '--name', `burner-${label}`, '-p', '127.0.0.1:0:8080', IMAGE]);
    if (r.code !== 0) throw new Error('docker run failed: ' + r.out.trim().slice(-300));
    return { id: r.out.trim().slice(0, 12) };
  }

  describe(h) { return `container ${h.id}`; }

  exec(h, cmd, timeoutSec) {
    return run(['exec', h.id, 'bash', '-lc', cmd], timeoutSec);
  }

  async url(h, port) {
    const r = await run(['port', h.id, `${port}/tcp`]);
    const hostPort = r.out.trim().split('\n')[0].split(':').pop();
    if (!hostPort) throw new Error('no port mapping: ' + r.out);
    return `http://127.0.0.1:${hostPort}/`;
  }

  async destroy(h) {
    await run(['rm', '-f', h.id], 60);
  }

  async cleanupAll() {
    const r = await run(['ps', '-q', '--filter', 'label=app=burner']);
    const ids = r.out.trim().split('\n').filter(Boolean);
    if (ids.length) await run(['rm', '-f', ...ids], 60);
  }
}

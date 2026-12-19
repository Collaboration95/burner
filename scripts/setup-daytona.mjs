// One-time: build the Daytona snapshot every burner boots from, straight from image/Dockerfile
// (the same file `npm run image` builds locally, so Docker and Daytona run the same computer).
// Usage: npm run setup:daytona     (needs DAYTONA_API_KEY in .env)
import path from 'node:path';
import { Daytona } from '@daytona/sdk';
import v0 from '@daytona/sdk/v0';

const { Image } = v0;
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const NAME = process.env.DAYTONA_SNAPSHOT || 'burner-code-server';
const dt = new Daytona().v0;

const existing = await dt.snapshot.get(NAME).catch(() => null);
if (existing && existing.state === 'active' && !process.argv.includes('--force')) {
  console.log(`snapshot ${NAME} already active (pass --force to rebuild)`);
  process.exit(0);
}
if (existing) {
  console.log(`deleting old snapshot ${NAME} (state: ${existing.state})`);
  await dt.snapshot.delete(existing).catch((e) => console.log('  delete failed:', e.message));
}

const image = Image.fromDockerfile(path.join(ROOT, 'image', 'Dockerfile'));
const t = Date.now();
await dt.snapshot.create(
  { name: NAME, image, resources: { cpu: Number(process.env.BURNER_CPU || 2), memory: Number(process.env.BURNER_MEM_GB || 2), disk: Number(process.env.BURNER_DISK_GB || 6) } },
  { onLogs: (l) => process.stdout.write(l.endsWith('\n') ? l : l + '\n'), timeout: 900 },
);
console.log(`snapshot ${NAME} ready in ${((Date.now() - t) / 1000).toFixed(0)}s`);

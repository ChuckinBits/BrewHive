// Checks the Docker setup (Dockerfile, compose.yaml) as server/README.md says to use it: builds it, opens
// it over HTTPS, then makes sure links, sync and photos still work after taking it down and up again.
// Needs Docker. It has its own settings, data, names and ports (8780, 8743 and 8788), so it leaves a
// BrewHive you run with Docker alone, and whatever else is on 80 and 443.   node scripts/check-docker.cjs
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brewhive-docker-check-'));
const data = path.join(dir, 'data');
const settings = path.join(dir, 'settings');
const CODE = 'a long code for this check';
const ok = (c, m) => { if (!c) throw new Error('FAILED: ' + m); console.log('ok  ' + m); };

// Everything but the ports is as in compose.yaml.
const HTTP = 8780, HTTPS = 8743, APP = 8788;
const ownPorts = path.join(dir, 'ports.yaml');
fs.writeFileSync(ownPorts, `services:\n  https:\n    ports: !override ['127.0.0.1:${HTTP}:80', '127.0.0.1:${HTTPS}:443']\n`);
const files = process.env.COMPOSE_FILE || 'compose.yaml';

// COMPOSE_FILE can add a file of your own, such as one with a proxy for the build.
const compose = (args, { file = settings, show = false, ports = true } = {}) => {
  const env = { ...process.env, COMPOSE_FILE: ports ? files + path.delimiter + ownPorts : files };
  for (const name of ['ADDRESS', 'SYNC_CODE', 'REPORT_WEBHOOK', 'DATA_DIR', 'APP_PORT']) delete env[name];
  const r = spawnSync('docker', ['compose', '-p', 'brewhive-check', '--env-file', file, ...args], { cwd: root, env, encoding: 'utf8', stdio: show ? ['ignore', 'inherit', 'inherit'] : 'pipe' });
  if (r.error) throw r.error;
  return { ok: r.status === 0, said: `${r.stdout ?? ''}${r.stderr ?? ''}` };
};
const writeSettings = (address, file = settings) => {
  fs.writeFileSync(file, `ADDRESS=${address}\nSYNC_CODE=${CODE}\nDATA_DIR=${data}\nAPP_PORT=127.0.0.1:${APP}\n`);
  return file;
};
// The container's files aren't ours to read, so ask in there.
const inside = (...command) => compose(['exec', '-T', 'brewhive', ...command]).said.trim();

let ca;
const ask = (url, { method = 'GET', body, headers = {} } = {}) => new Promise((resolve, reject) => {
  const sent = body && !Buffer.isBuffer(body) ? JSON.stringify(body) : body;
  const req = https.request(new URL(url, `https://localhost:${HTTPS}`), { method, headers: { Host: 'localhost', ...headers }, ca, agent: false, timeout: 10000 }, (res) => {
    const parts = [];
    res.on('data', (d) => parts.push(d)).on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'] ?? '', text: Buffer.concat(parts).toString() }));
  });
  req.on('timeout', () => req.destroy(new Error('no answer'))).on('error', reject).end(sent);
});
const start = async (what) => {
  ok(compose(['up', '-d', '--build', '--wait', '--wait-timeout', '120'], { show: true }).ok, what);
  // Caddy makes a certificate of its own for localhost
  const end = Date.now() + 30000;
  for (;;) {
    ca = compose(['exec', '-T', 'https', 'cat', '/data/caddy/pki/authorities/local/root.crt']).said;
    if (ca.startsWith('-----BEGIN') && (await ask('/').catch(() => null))?.status === 200) return;
    if (Date.now() > end) throw new Error('FAILED: it never answered over HTTPS');
    await new Promise((r) => setTimeout(r, 500));
  }
};

(async () => {
  const { newDeleteCode, newSecret, lock, sha256 } = await import('../src/lib/shortLink.ts');
  const { lockDataKey, newDataKey, newDeviceToken, newRecoveryKey, recoveryOpener } = await import('../src/lib/syncKeys.ts');

  const wrong = compose(['build', 'brewhive'], { file: writeSettings('brew.example.com', path.join(dir, 'wrong')) });
  ok(!wrong.ok && /ADDRESS in \.env must start with https/.test(wrong.said), 'an address without https:// stops the build, and it says why');

  writeSettings('https://localhost');
  const usual = JSON.parse(compose(['config', '--format', 'json'], { ports: false }).said).services.https.ports.map((p) => `${p.published}:${p.target}/${p.protocol}`);
  ok(['80:80/tcp', '443:443/tcp', '443:443/udp'].every((p) => usual.includes(p)), 'it’s set up to answer on ports 80 and 443');
  await start('docker compose up builds and starts it');
  const page = await ask('/');
  ok(page.text.replaceAll('&#39;', "'").includes("connect-src 'self' https://localhost;"), 'the app opens over HTTPS, built to talk to its own address only');
  const script = await ask(page.text.match(/src="\.(\/assets\/[^"]+\.js)"/)[1]);
  ok(script.status === 200 && /javascript/.test(script.type), 'with its files');
  const plain = await fetch(`http://localhost:${HTTP}/`, { redirect: 'manual' });
  ok(plain.status === 308 && plain.headers.get('location') === 'https://localhost/', 'plain http goes to https');
  ok((await fetch(`http://127.0.0.1:${APP}/`)).ok, 'a web server of your own can reach it at APP_PORT');
  ok(inside('stat', '-c', '%U', '/data/brewhive.db') === 'node', 'the server doesn’t run as root');
  ok(!/settings|\.env|data/.test(inside('ls', '-A', '/brewhive')), 'your settings and data aren’t in the image');

  const link = await lock('a recipe', newSecret());
  ok((await ask('/links', { method: 'POST', body: { ...link, deleteHash: await sha256(newDeleteCode()) } })).status === 201, 'it keeps a short link');
  const token = newDeviceToken();
  const opener = await recoveryOpener(await newRecoveryKey());
  const account = { device: await sha256(token), recovery: await sha256(opener.token), wrapped: await lockDataKey(newDataKey(), opener) };
  ok((await ask('/sync/accounts', { method: 'POST', body: { ...account, code: 'a guess' } })).status === 403, 'sync refuses another code');
  ok((await ask('/sync/accounts', { method: 'POST', body: { ...account, code: CODE } })).status === 201, 'and turns on with SYNC_CODE');
  const mine = { Authorization: `Bearer ${token}` };
  const photo = Buffer.alloc(5_000_000, 7);
  ok((await ask('/sync/photos/a_photo_to_keep_safe_1', { method: 'PUT', body: photo, headers: { ...mine, 'Content-Length': photo.length } })).status < 300, 'a 5 MB photo goes through');
  ok(fs.existsSync(path.join(data, 'brewhive')) && fs.existsSync(path.join(data, 'https')), 'everything is kept in the data folder');

  ok(compose(['down']).ok, 'docker compose down stops it');
  await start('and up starts it again');
  ok(JSON.parse((await ask(`/links/${link.id}`)).text).data === link.data, 'the link is still there');
  ok(JSON.parse((await ask('/sync/space', { headers: mine })).text).photos === 1 && (await ask('/sync/photos/a_photo_to_keep_safe_1', { headers: mine })).text.length === photo.length, 'and so are the synced log and its photo');
})()
  .catch((e) => { console.error(e.message); console.error(compose(['logs', '--tail', '40']).said); process.exitCode = 1; })
  .finally(() => {
    compose(['down', '--rmi', 'local', '--volumes']);
    // Some of it belongs to the containers' users
    spawnSync('docker', ['run', '--rm', '-v', `${dir}:/check`, 'caddy:2-alpine', 'rm', '-rf', '/check/data']);
    fs.rmSync(dir, { recursive: true, force: true });
  });

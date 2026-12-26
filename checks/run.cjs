#!/usr/bin/env node
// Runs the browser checks: each file in this folder drives the built app in headless Chromium
// and exits non-zero when something it expects doesn't happen.
//
//   npm run build && npm run checks            every check, against `vite preview`
//   npm run checks -- stagefwd logstages       just these
//   npm run checks -- --shard=2/4             the second of four even shares, as CI splits them
//   npm run checks -- --save-times            and note how long each took, in times.json
//   BREWHIVE_URL=http://localhost:5173 npm run checks   against a server you already run
//
// A check that fails is run once more: passing the second time marks it flaky (a timing
// problem in the check, worth fixing) rather than failed. A step that takes over 20 seconds is
// named at the end: usually the check waits for something that isn't on the page.
// Screenshots go to checks/.shots.

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');

const here = __dirname;
const root = path.dirname(here);
const shots = path.join(here, '.shots');
const args = process.argv.slice(2);
const jobsArg = args.find((a) => a.startsWith('--jobs='));
const jobs = Math.max(1, Number(jobsArg ? jobsArg.slice(7) : process.env.CHECK_JOBS || 2));
const shardArg = args.find((a) => a.startsWith('--shard='));
const only = args.filter((a) => !a.startsWith('--'));
const saveTimes = args.includes('--save-times');
const TIMEOUT_MS = 240_000;
// Playwright gives up on something that isn't there after 30 seconds, and a check that catches that
// carries on as if nothing happened. No step of a sound check comes near this long.
const SLOW_STEP_MS = 20_000;

const all = fs
  .readdirSync(here)
  .filter((f) => f.endsWith('.cjs') && f !== 'run.cjs')
  .map((f) => f.replace(/\.cjs$/, ''))
  .sort();
const unknown = only.filter((name) => !all.includes(name));
if (unknown.length) {
  console.error(`No such check: ${unknown.join(', ')}. Checks: ${all.join(', ')}`);
  process.exit(2);
}

// How long each check takes, in seconds: used to share them out evenly, so it needn't be exact.
// One that isn't listed yet counts as a typical one.
const timesFile = path.join(here, 'times.json');
const times = JSON.parse(fs.readFileSync(timesFile, 'utf8'));
const known = Object.values(times).sort((a, b) => a - b);
const typical = known[Math.floor(known.length / 2)] ?? 5;
const time = (name) => times[name] ?? typical;
// Slowest first, so a long one never starts last and keeps everything waiting.
const picked = [...new Set(only.length ? only : all)].sort((a, b) => time(b) - time(a) || a.localeCompare(b));

// A share of the checks, for running them on several machines (--shard=2/4). Each check goes to the
// share with the least to do so far, so they all take about as long. Every machine works out the
// same shares, so each check falls in exactly one, and a new one needs no setting up.
let shard = null;
if (shardArg) {
  const [, n, of] = shardArg.match(/^--shard=(\d+)\/(\d+)$/) ?? [];
  shard = { n: Number(n), of: Number(of) };
  if (!(shard.n >= 1 && shard.n <= shard.of)) {
    console.error(`Not a share of the checks: ${shardArg}. Use --shard=1/4 to --shard=4/4, for four.`);
    process.exit(2);
  }
}
function shareOf(n, of) {
  const shares = Array.from({ length: of }, () => ({ names: [], seconds: 0 }));
  for (const name of picked) {
    const least = shares.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    least.names.push(name);
    least.seconds += time(name);
  }
  return shares[n - 1].names;
}
const names = shard ? shareOf(shard.n, shard.of) : picked;

const reachable = (url) =>
  new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(res.statusCode !== undefined && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(2000, () => {
      req.destroy();
      resolve(false);
    });
  });

async function startPreview() {
  if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) {
    console.error('No build to check: run `npm run build` first, or set BREWHIVE_URL to a running server.');
    process.exit(2);
  }
  const vite = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'vite.cmd' : 'vite');
  const server = spawn(vite, ['preview', '--port', '4173', '--strictPort'], { cwd: root, stdio: 'ignore', shell: process.platform === 'win32' });
  for (let i = 0; i < 60; i++) {
    if (await reachable('http://localhost:4173/')) return server;
    await new Promise((r) => setTimeout(r, 500));
  }
  server.kill();
  console.error('vite preview did not start on port 4173.');
  process.exit(2);
}

function runOne(name, url) {
  return new Promise((resolve) => {
    const started = Date.now();
    let output = '';
    const child = spawn(process.execPath, [path.join(here, `${name}.cjs`), shots], {
      cwd: root,
      env: { ...process.env, BREWHIVE_URL: url },
    });
    // A step is the time between two lines the check prints
    let last = started;
    const slow = [];
    const step = (what) => {
      const now = Date.now();
      if (now - last > SLOW_STEP_MS) slow.push({ seconds: Math.round((now - last) / 1000), before: what });
      last = now;
    };
    child.stdout.on('data', (d) => {
      step(String(d).trim().split('\n')[0].replace(/^ok\s+/, ''));
      output += d;
    });
    child.stderr.on('data', (d) => (output += d));
    const timer = setTimeout(() => {
      output += `\nTimed out after ${TIMEOUT_MS / 1000}s.`;
      child.kill('SIGKILL');
    }, TIMEOUT_MS);
    child.on('close', (code) => {
      clearTimeout(timer);
      step('the check ended');
      const passes = (output.match(/^ok /gm) || []).length;
      resolve({ name, ok: code === 0, output, passes, slow, seconds: Math.round((Date.now() - started) / 1000) });
    });
  });
}

(async () => {
  fs.mkdirSync(shots, { recursive: true });
  const url = (process.env.BREWHIVE_URL || 'http://localhost:4173').replace(/\/$/, '');
  const server = process.env.BREWHIVE_URL ? null : await startPreview();
  if (server) process.on('exit', () => server.kill());
  if (!(await reachable(url + '/'))) {
    console.error(`Nothing is answering at ${url}.`);
    process.exit(2);
  }

  const share = shard ? ` (share ${shard.n} of ${shard.of}, from ${picked.length})` : '';
  console.log(`Running ${names.length} checks${share} against ${url}, ${jobs} at a time.\n`);
  const results = [];
  const queue = [...names];
  const worker = async () => {
    for (let name = queue.shift(); name; name = queue.shift()) {
      let result = await runOne(name, url);
      if (!result.ok) {
        const retry = await runOne(name, url);
        result = retry.ok ? { ...retry, flaky: true, firstOutput: result.output } : result;
      }
      const mark = result.ok ? (result.flaky ? 'FLAKY' : 'pass ') : 'FAIL ';
      console.log(`${mark} ${name.padEnd(14)} ${String(result.passes).padStart(3)} assertions  ${result.seconds}s`);
      results.push(result);
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs, names.length) }, worker));

  const failed = results.filter((r) => !r.ok);
  const flaky = results.filter((r) => r.flaky);
  for (const r of flaky) console.log(`\n--- ${r.name} failed once, then passed. First run:\n${r.firstOutput.trim().split('\n').slice(-6).join('\n')}`);
  for (const r of failed) console.log(`\n--- ${r.name} failed twice. Output:\n${r.output.trim().split('\n').slice(-15).join('\n')}`);
  for (const r of results.filter((r) => r.ok)) {
    for (const s of r.slow) {
      const message = `${r.name} waited ${s.seconds}s before "${s.before}". Is it waiting for something that isn't on the page?`;
      console.log(`\nSLOW  ${message}`);
      // On GitHub it's shown on the pull request's checks too
      if (process.env.GITHUB_ACTIONS) console.log(`::warning file=checks/${r.name}.cjs,title=Slow check::${message.replace(/%/g, '%25')}`);
    }
  }
  if (saveTimes) {
    for (const r of results) if (r.ok) times[r.name] = Math.max(1, r.seconds);
    const kept = Object.keys(times).filter((name) => all.includes(name)).sort();
    fs.writeFileSync(timesFile, JSON.stringify(Object.fromEntries(kept.map((name) => [name, times[name]])), null, 2) + '\n');
    console.log('\nTimes saved in checks/times.json.');
  }
  const total = results.reduce((n, r) => n + r.passes, 0);
  console.log(`\n${results.length - failed.length} of ${results.length} checks passed (${total} assertions)${flaky.length ? `, ${flaky.length} flaky` : ''}.`);
  if (server) server.kill();
  process.exit(failed.length ? 1 : 0);
})();

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const root = path.resolve(__dirname, '..');
const dockerAvailable = cp.spawnSync('docker', ['--version'], { encoding: 'utf8' }).status === 0;

test('the runtime diagnostic is included in the Docker build context and runner image', () => {
  const ignored = fs.readFileSync(path.join(root, '.dockerignore'), 'utf8');
  assert.ok(ignored.includes('!tools/check-zalo-worker-env.cjs'));
  const dockerfile = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8');
  assert.ok(dockerfile.includes('/app/tools/check-zalo-worker-env.cjs ./tools/check-zalo-worker-env.cjs'));
  assert.ok(fs.existsSync(path.join(root, 'tools/check-zalo-worker-env.cjs')));
});

test('Compose starts the campaign runtime inside the API only', () => {
  const compose = fs.readFileSync(path.join(root, 'docker-compose.yml'), 'utf8');
  assert.doesNotMatch(compose, /^  marketing-worker:/m);
  assert.match(compose, /MARKETING_CAMPAIGN_IN_API: "true"/);
});

test('resolved Compose runs the Zalo sender in the API container and preserves its queue namespace', { skip: !dockerAvailable && 'Docker is unavailable' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zbs-compose-test-'));
  try {
    fs.writeFileSync(path.join(dir, '.env'), 'MARKETING_WORKER_ROLE=campaign\nMONGODB_URI=mongodb://host.docker.internal/test\n');
    const compose = prefix => {
      const result = cp.spawnSync('docker', ['compose', '-f', path.join(root, 'docker-compose.yml'), '--project-directory', dir, 'config', '--format', 'json'], {
        encoding: 'utf8', env: { ...process.env, IMAGE_TAG: 'production', CONTAINER_NAME: 'igen-erp-production', MARKETING_QUEUE_PREFIX: prefix },
      });
      assert.equal(result.status, 0, result.stderr || String(result.error || 'Compose failed'));
      return JSON.parse(result.stdout).services;
    };
    for (const prefix of ['', 'existing-prod-prefix']) {
      const services = compose(prefix);
      const api = services['igen-erp'];
      assert.equal(services['zalo-worker'], undefined);
      assert.equal(services['marketing-worker'], undefined);
      assert.equal(api.environment.MARKETING_CAMPAIGN_IN_API, 'true');
      assert.equal(api.environment.MARKETING_WORKER_ROLE, 'zbs');
      assert.equal(api.environment.MARKETING_WORKERS_ENABLED, 'true');
      assert.equal(api.environment.MARKETING_QUEUE_PREFIX, prefix || 'igen-erp-production-marketing');
      assert.ok(api.extra_hosts.some(value => value.includes('host.docker.internal')));
      assert.ok(api.healthcheck.test.includes('--heartbeat'));
    }
  } finally { fs.rmSync(dir, { recursive: true }); }
});

test('both deploy scripts have valid shell syntax and guard in-process Zalo worker readiness', () => {
  const lines = fs.readFileSync(path.join(root, '.github/workflows/cd.yml'), 'utf8').split(/\r?\n/);
  const scripts = [];
  for (let index = 0; index < lines.length; index++) {
    if (lines[index].trim() !== 'script: |') continue;
    const block = [];
    for (let next = index + 1; next < lines.length && (lines[next].startsWith('            ') || !lines[next].trim()); next++) block.push(lines[next].slice(12));
    scripts.push(block.join('\n'));
  }
  assert.equal(scripts.length, 2);
  const git = process.platform === 'win32' ? cp.spawnSync('where.exe', ['git'], { encoding: 'utf8' }).stdout.trim().split(/\r?\n/)[0] : '';
  const bash = git ? path.resolve(path.dirname(git), '../bin/bash.exe') : 'bash';
  for (const script of scripts) {
    const checked = cp.spawnSync(bash, ['-n'], { input: script, encoding: 'utf8' });
    assert.equal(checked.status, 0, checked.stderr || String(checked.error || 'Shell check failed'));
    assert.ok(script.includes('tools/check-zalo-worker-env.cjs'));
    assert.ok(script.includes('State.Health.Status'));
    assert.ok(script.includes('worker_healthy'));
    assert.ok(script.includes('label=com.docker.compose.service=zalo-worker'));
    assert.ok(!/up -d[^\n]*\bzalo-worker\b/.test(script));
    assert.doesNotMatch(script, /up -d[^\n]*\bmarketing-worker\b/);
    assert.match(script, /label=com.docker.compose.service=marketing-worker/);
    assert.ok(script.indexOf('docker stop -t 30') < script.indexOf(' up -d '));
    assert.ok(script.indexOf('for id in $campaign_ids') > script.indexOf('State.Health.Status'));
    const prepare = script.slice(script.indexOf('campaign_ids='), script.indexOf('IMAGE_TAG=', script.indexOf('campaign_ids=')));
    const cleanup = script.slice(script.indexOf('trap - EXIT'), script.indexOf('\n', script.indexOf('for id in $campaign_ids')));
    for (const rollback of [false, true]) {
      const simulation = cp.spawnSync(bash, ['-s'], { encoding: 'utf8', input: `
        set -eu
        CONTAINER_NAME=igen-test
        previous_image=old
        docker() {
          case "$1" in
            ps) echo worker1 ;;
            inspect) echo old ;;
            stop|start|rm) echo "$*" ;;
            *) exit 2 ;;
          esac
        }
        ${prepare}
        ${rollback ? 'exit 1' : cleanup}
      ` });
      assert.equal(simulation.status, rollback ? 1 : 0, simulation.stderr);
      assert.deepEqual(simulation.stdout.trim().split(/\r?\n/), ['stop -t 30 worker1', rollback ? 'start worker1' : 'rm worker1']);
    }
  }
  assert.ok(scripts[1].indexOf('ERP production health check passed.') < scripts[1].indexOf('in-process Zalo worker health checks passed.'));
  assert.ok(scripts[1].includes('expected_image'));
});

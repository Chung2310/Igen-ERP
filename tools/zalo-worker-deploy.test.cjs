const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const root = path.resolve(__dirname, '..');

test('the runtime diagnostic is included in the Docker build context and runner image', () => {
  const ignored = fs.readFileSync(path.join(root, '.dockerignore'), 'utf8');
  assert.ok(ignored.includes('!tools/check-zalo-worker-env.cjs'));
  const dockerfile = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8');
  assert.ok(dockerfile.includes('/app/tools/check-zalo-worker-env.cjs ./tools/check-zalo-worker-env.cjs'));
  assert.ok(fs.existsSync(path.join(root, 'tools/check-zalo-worker-env.cjs')));
});

test('resolved Compose starts an isolated Zalo sender by default and preserves the API queue namespace', () => {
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
      const sender = services['zalo-worker'];
      assert.equal(sender.profiles, undefined);
      assert.equal(sender.image, services['igen-erp'].image);
      assert.equal(sender.environment.MARKETING_WORKER_ROLE, 'zbs');
      assert.equal(sender.environment.MARKETING_WORKERS_ENABLED, 'true');
      assert.equal(sender.environment.MARKETING_QUEUE_PREFIX, prefix || 'igen-erp-production-marketing');
      assert.equal(sender.environment.MARKETING_QUEUE_PREFIX, services['igen-erp'].environment.MARKETING_QUEUE_PREFIX);
      assert.ok(sender.extra_hosts.some(value => value.includes('host.docker.internal')));
      assert.ok(sender.healthcheck.test.includes('--heartbeat'));
    }
  } finally { fs.rmSync(dir, { recursive: true }); }
});

test('both deploy scripts have valid shell syntax and guard worker readiness; production updates sender after API health', () => {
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
  }
  assert.ok(scripts[1].indexOf('ERP production health check passed.') < scripts[1].indexOf('up -d --no-deps zalo-worker'));
  assert.ok(scripts[1].includes('expected_image'));
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { inspectEnv, heartbeatOk } = require('./check-zalo-worker-env.cjs');
const env = { MONGODB_URI: 'mongodb://db/test', SUPERADMIN_ENCRYPTION_KEY: 'a'.repeat(64), JWT_ACCESS_SECRET: 'test-access', JWT_REFRESH_SECRET: 'test-refresh', MARKETING_WORKERS_ENABLED: 'true', MARKETING_WORKER_ROLE: 'zbs', MARKETING_QUEUE_PREFIX: 'production-test' };
test('Zalo sender needs no Redis or global App when the OA uses its own App', () => {
  assert.deepEqual(inspectEnv(env).filter(row => row.required && !row.ok), []);
  assert.equal(inspectEnv(env, true).filter(row => row.required && !row.ok).length, 2);
});
test('embedded campaign queues require a Redis host and support the default port', () => {
  const api = { ...env, MARKETING_CAMPAIGN_IN_API: 'true' };
  const missing = config => inspectEnv(config).filter(row => row.required && !row.ok).map(row => row.key);
  assert.deepEqual(missing(api), ['REDIS_HOST']);
  assert.deepEqual(missing({ ...api, REDIS_HOST: 'redis' }), []);
  assert.deepEqual(missing({ ...api, REDIS_HOST: 'redis', REDIS_PORT: '0' }), ['REDIS_PORT']);
});
test('rejects stopped/wrong role, malformed encryption key and missing database without exposing values', () => {
  const rows = inspectEnv({ ...env, MONGODB_URI: '', SUPERADMIN_ENCRYPTION_KEY: 'secret-value', MARKETING_WORKER_ROLE: 'campaign', MARKETING_WORKERS_ENABLED: 'false' });
  assert.equal(rows.filter(row => row.required && !row.ok).length >= 4, true);
  assert.equal(JSON.stringify(rows).includes('secret-value'), false);
});
test('inbox requires Redis, while separate Mongo credentials must be a complete pair', () => {
  const rows = inspectEnv({ ...env, MARKETING_WORKER_ROLE: 'inbox', MONGODB_USER: 'test-user', REDIS_HOST: 'redis', REDIS_PORT: 'wrong' });
  assert.deepEqual(rows.filter(row => row.required && !row.ok).map(row => row.key), ['MONGODB_USER / MONGODB_PASSWORD', 'REDIS_PORT']);
});
test('health rejects absent, invalid, stale and future heartbeats and accepts recent polling', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zbs-heartbeat-'));
  const file = path.join(dir, 'heartbeat');
  try {
    assert.equal(heartbeatOk(file), false);
    for (const value of ['bad', '', '1000', '9999999999999']) {
      fs.writeFileSync(file, value); assert.equal(heartbeatOk(file, 1000000), false);
    }
    fs.writeFileSync(file, '999000'); assert.equal(heartbeatOk(file, 1000000), true);
  } finally { fs.rmSync(dir, { recursive: true }); }
});

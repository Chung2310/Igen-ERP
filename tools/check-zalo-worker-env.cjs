const fs = require('node:fs');

function inspectEnv(env, defaultApp = false) {
  const rows = [];
  const present = key => Boolean(env[key]?.trim()) && !/^(xxx|your_.*|changeme)$/i.test(env[key].trim());
  const check = (key, valid) => rows.push({ key, ok: Boolean(valid), required: true });
  check('MONGODB_URI', present('MONGODB_URI') && /^mongodb(?:\+srv)?:\/\//.test(env.MONGODB_URI));
  check('SUPERADMIN_ENCRYPTION_KEY', /^[a-f\d]{64}$/i.test(env.SUPERADMIN_ENCRYPTION_KEY || ''));
  check('JWT_ACCESS_SECRET', present('JWT_ACCESS_SECRET'));
  check('JWT_REFRESH_SECRET', present('JWT_REFRESH_SECRET'));
  check('MARKETING_WORKERS_ENABLED', env.MARKETING_WORKERS_ENABLED === 'true');
  check('MARKETING_WORKER_ROLE', ['zbs', 'inbox', 'all'].includes(env.MARKETING_WORKER_ROLE));
  check('MARKETING_QUEUE_PREFIX', present('MARKETING_QUEUE_PREFIX'));
  if (env.MONGODB_USER || env.MONGODB_PASSWORD) {
    check('MONGODB_USER / MONGODB_PASSWORD', present('MONGODB_USER') && present('MONGODB_PASSWORD'));
  }
  if (env.MARKETING_WORKER_ROLE !== 'zbs' || env.MARKETING_CAMPAIGN_IN_API === 'true') {
    check('REDIS_HOST', present('REDIS_HOST'));
    const port = env.REDIS_PORT || '6379';
    check('REDIS_PORT', /^\d+$/.test(port) && Number(port) > 0 && Number(port) <= 65535);
  }
  for (const key of ['ZALO_APP_ID', 'ZALO_APP_SECRET']) rows.push({ key, ok: present(key), required: defaultApp });
  rows.push({ key: 'ZALO_OA_SECRET_KEY (webhook)', ok: present('ZALO_OA_SECRET_KEY'), required: false });
  return rows;
}

function heartbeatOk(path, now = Date.now()) {
  try {
    const value = fs.readFileSync(path, 'utf8').trim();
    const age = now - Number(value);
    return /^\d+$/.test(value) && age >= 0 && age < 180000;
  } catch { return false; }
}

if (require.main === module) {
  if (process.argv.includes('--heartbeat')) {
    process.exitCode = heartbeatOk(process.env.ZBS_WORKER_HEARTBEAT_FILE || '/tmp/zbs-worker-heartbeat') ? 0 : 1;
  } else {
    // Compose injects env_file. Local invocation can load .env without printing its contents.
    require('dotenv').config({ quiet: true });
    const rows = inspectEnv(process.env, process.argv.includes('--default-app'));
    for (const row of rows) console.log(`[${row.ok ? 'OK' : row.required ? 'MISSING/INVALID' : 'OPTIONAL EMPTY'}] ${row.key}`);
    console.log('App riêng của OA dùng cấu hình đã mã hóa trong DB; không bắt buộc App mặc định trong env.');
    console.log('Kiểm tra này không gọi Zalo, không gửi tin, không kiểm tra mạng/token OA.');
    process.exitCode = rows.some(row => row.required && !row.ok) ? 1 : 0;
  }
}
module.exports = { inspectEnv, heartbeatOk };

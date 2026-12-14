import { InvalidErpCredentials, verifyErpPassword } from "../../service/auth.service"
import { ddosConfig } from "../../config/ddos"
import { UserModel } from "../../model/user.model"
import { assertAccountUsable, AccountAccessError } from "../../security/account-access"
import mongoose from 'mongoose'
import { createHmac, createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { type IncomingMessage, type ServerResponse } from 'node:http'
import { ObjectId, type Collection, type Db, type Document } from 'mongodb'

const derivePassword = (password: string, salt: string) => new Promise<Buffer>((resolve, reject) => {
  scryptCallback(password, salt, 64, (error, key) => error ? reject(error) : resolve(Buffer.from(key)))
})
const allowedOrigins = new Set((process.env.IGENCUT_CORS_ORIGINS || 'http://127.0.0.1:4173,http://localhost:5173,http://127.0.0.1:5173').split(',').map(value => value.trim()).filter(Boolean))
const sessionLifetimeMs = 30 * 24 * 60 * 60 * 1000
const orderLifetimeMs = 30 * 60 * 1000
const maxBodyBytes = 128 * 1024

type User = Document & {
  _id: ObjectId
  email: string
  erpIdentity?: string
  passwordSalt?: string
  passwordHash?: string
  credits: number
  createdAt: Date
  subscription?: { planId: string; planName: string; expiresAt: Date }
}
type Plan = Document & { _id: string; name: string; amountVnd: number; credits: number; durationDays: number; description: string; active: boolean; sort: number; updatedAt: Date }
type Order = Document & { _id: string; userId: ObjectId; planId: string; planName: string; amountVnd: number; credits: number; durationDays: number; referenceCode: string; status: 'pending' | 'paid' | 'expired'; createdAt: Date; expiresAt: Date; paidAt?: Date; sepayTransactionId?: string }
type UpdatePolicy = Document & { _id: string; enabled: boolean; latestVersion: string; minimumVersion: string; force: boolean; notes: string; feedUrl: string; updatedAt: Date }
type ApiError = Error & { status?: number }

let db: Db
let initialized: Promise<void> | undefined
const rateBuckets = new Map<string, { count: number; failures: number; resetAt: number }>()

const json = (response: ServerResponse, status: number, value: unknown) => {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
  response.end(JSON.stringify(value))
}
function fail(status: number, message: string): never { throw Object.assign(new Error(message), { status }) as ApiError }
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')
const normalizedEmail = (value: unknown) => typeof value === 'string' ? value.trim().toLowerCase() : ''
const asText = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const isValidVersion = (value: string) => /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(value)
const compareVersion = (left: string, right: string) => {
  const parse = (value: string) => value.split('-', 1)[0].split('.').map(part => Number(part))
  const a = parse(left), b = parse(right)
  for (let index = 0; index < 3; index++) if ((a[index] || 0) !== (b[index] || 0)) return (a[index] || 0) > (b[index] || 0) ? 1 : -1
  if (left.includes('-') !== right.includes('-')) return left.includes('-') ? -1 : 1
  return 0
}
const safeEqual = (actual: string, expected: string) => {
  const a = Buffer.from(actual), b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

async function body(request: IncomingMessage): Promise<{ raw: Buffer; value: Record<string, unknown> }> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += part.length
    if (size > maxBodyBytes) fail(413, 'Yêu cầu vượt quá dung lượng cho phép.')
    chunks.push(part)
  }
  const raw = Buffer.concat(chunks)
  if (!raw.length) return { raw, value: {} as Record<string, unknown> }
  try {
    const value = JSON.parse(raw.toString('utf8')) as unknown
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'Dữ liệu JSON không hợp lệ.')
    return { raw, value: value as Record<string, unknown> }
  } catch (error) {
    if ((error as ApiError).status) throw error
    fail(400, 'Dữ liệu JSON không hợp lệ.')
  }
}

function cors(request: IncomingMessage, response: ServerResponse) {
  const origin = request.headers.origin
  if (origin && allowedOrigins.has(origin)) {
    response.setHeader('Access-Control-Allow-Origin', origin)
    response.setHeader('Vary', 'Origin')
    response.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,OPTIONS')
    response.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type')
  }
  if (request.method === 'OPTIONS') { response.writeHead(204); response.end(); return true }
  return false
}

function collection<T extends Document = Document>(name: string): Collection<T> { return db.collection<T>(name) }

async function createIndexes() {
  await Promise.all([
    collection<User>('users').createIndex({ email: 1 }, { unique: true }),
    collection<User>('users').createIndex({ erpIdentity: 1 }, { unique: true, sparse: true }),
    collection('sessions').createIndex({ tokenHash: 1 }, { unique: true }),
    collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    collection<Plan>('plans').createIndex({ active: 1, sort: 1 }),
    collection<Order>('orders').createIndex({ referenceCode: 1 }, { unique: true }),
    collection<Order>('orders').createIndex({ userId: 1, createdAt: -1 }),
    collection('sepayEvents').createIndex({ transactionId: 1 }, { unique: true }),
    collection('walletLedger').createIndex({ orderId: 1 }, { unique: true }),
    collection('walletLedger').createIndex({ userId: 1, createdAt: -1 }),
  ])
}

async function seedPlansFromEnvironment() {
  const source = process.env.IGENCUT_BILLING_PLANS_JSON?.trim()
  if (!source) return
  let plans: unknown
  try { plans = JSON.parse(source) } catch { throw new Error('BILLING_PLANS_JSON phải là một mảng JSON hợp lệ.') }
  if (!Array.isArray(plans)) throw new Error('BILLING_PLANS_JSON phải là một mảng JSON.')
  const normalized = plans.map((item, index) => validatePlan(item, index))
  if (!normalized.length) return
  await collection<Plan>('plans').bulkWrite(normalized.map(plan => {
    const { _id, ...fields } = plan
    return { updateOne: { filter: { _id }, update: { $set: { ...fields, active: true, updatedAt: new Date() } }, upsert: true } }
  }))
}

function validatePlan(value: unknown, index = 0): Plan {
  if (!value || typeof value !== 'object') fail(400, 'Thông tin gói không hợp lệ.')
  const input = value as Record<string, unknown>
  const id = asText(input.id)
  const name = asText(input.name)
  const amountVnd = Number(input.amountVnd)
  const credits = Number(input.credits ?? 0)
  const durationDays = Number(input.durationDays ?? 0)
  if (!/^[a-z0-9][a-z0-9_-]{1,39}$/i.test(id) || !name || name.length > 80 || !Number.isSafeInteger(amountVnd) || amountVnd < 1000 || !Number.isSafeInteger(credits) || credits < 0 || !Number.isSafeInteger(durationDays) || durationDays < 0 || (!credits && !durationDays)) fail(400, `Gói thứ ${index + 1} thiếu dữ liệu hoặc có giá trị không hợp lệ.`)
  return { _id: id, name, amountVnd, credits, durationDays, description: asText(input.description).slice(0, 240), active: true, sort: Number.isSafeInteger(input.sort) ? Number(input.sort) : index, updatedAt: new Date() }
}

async function findUser(request: IncomingMessage) {
  const token = request.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) fail(401, 'Vui lòng đăng nhập.')
  const session = await collection<{ tokenHash: string; userId: ObjectId; expiresAt: Date }>('sessions').findOne({ tokenHash: sha256(token), expiresAt: { $gt: new Date() } })
  if (!session) fail(401, 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.')
  const user = await collection<User>('users').findOne({ _id: session.userId })
  if (!user) fail(401, 'Không tìm thấy tài khoản.')
  return user
}

function requireAdmin(request: IncomingMessage) {
  const expected = process.env.IGENCUT_ADMIN_API_KEY || ''
  const actual = request.headers['x-admin-key'] || ''
  if (!expected || typeof actual !== 'string' || !safeEqual(actual, expected)) fail(403, 'Không có quyền quản trị.')
}

function enforceRateLimit(request: IncomingMessage, route: string, max: number, windowMs: number) {
  const forwarded = request.headers['x-forwarded-for']
  const ip = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : request.socket.remoteAddress || 'unknown'
  const key = `${route}:${ip}`
  const now = Date.now()
  let current = rateBuckets.get(key)
  if (!current || current.resetAt <= now) {
    current = { count: 0, failures: 0, resetAt: now + windowMs }
    rateBuckets.set(key, current)
  }
  if (++current.count > max) fail(429, 'Quá nhiều yêu cầu. Hãy thử lại sau ít phút.')
  if (rateBuckets.size > 10000) for (const [bucket, value] of rateBuckets) if (value.resetAt <= now) rateBuckets.delete(bucket)
  return current
}

function enforceLoginLimit(request: IncomingMessage, response: ServerResponse, route: 'erp-login' | 'login') {
  const bucket = enforceRateLimit(request, route, ddosConfig.authIpLimit, ddosConfig.authIpWindowMs)
  if (bucket.failures >= 20) fail(429, 'Quá nhiều lần đăng nhập sai. Hãy thử lại sau ít phút.')
  response.once('finish', () => {
    if (response.statusCode === 401) bucket.failures++
  })
}

async function register(response: ServerResponse, input: Record<string, unknown>) {
  const email = normalizedEmail(input.email)
  const password = typeof input.password === 'string' ? input.password : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) fail(400, 'Email không hợp lệ.')
  if (password.length < 10 || password.length > 128) fail(400, 'Mật khẩu cần có từ 10 đến 128 ký tự.')
  const salt = randomBytes(16).toString('hex')
  const passwordHash = (await derivePassword(password, salt)).toString('hex')
  const now = new Date()
  const user: User = { _id: new ObjectId(), email, passwordSalt: salt, passwordHash, credits: 0, createdAt: now }
  try { await collection<User>('users').insertOne(user) } catch (error) { if ((error as { code?: number }).code === 11000) fail(409, 'Email này đã được đăng ký.') ; throw error }
  await issueSession(response, user)
}

async function login(response: ServerResponse, input: Record<string, unknown>) {
  const email = normalizedEmail(input.email)
  const password = typeof input.password === 'string' ? input.password : ''
  const user = await collection<User>('users').findOne({ email })
  const actual = await derivePassword(password, user?.passwordSalt || '0'.repeat(32))
  const expected = Buffer.from(user?.passwordHash || '0'.repeat(128), 'hex')
  if (!user || actual.length !== expected.length || !timingSafeEqual(actual, expected)) fail(401, 'Email hoặc mật khẩu không đúng.')
  await issueSession(response, user)
}

function erpOrigin(request?: IncomingMessage) {
  const configured = process.env.IGEN_ERP_ORIGIN?.trim();
  let value = configured;
  if (!value && request) {
    const host = request.headers.host?.trim();
    const forwardedProto = request.headers["x-forwarded-proto"];
    const proto = (Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto)?.split(",")[0]?.trim().toLowerCase();
    const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host || "");
    const scheme = proto || (localHost ? "http" : "https");
    if (!host || host.includes(",") || !/^[a-z0-9.[\]:-]+$/i.test(host)) return null;
    value = `${scheme}://${host}`;
  }
  if (!value) return null;
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const validProtocol = url.protocol === "https:" || (local && url.protocol === "http:");
  if (!validProtocol || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    if (!configured) return null;
    throw new Error("IGEN_ERP_ORIGIN không hợp lệ.");
  }
  return url.origin;
}

async function loginErp(request: IncomingMessage, response: ServerResponse, input: Record<string, unknown>) {
  const origin = erpOrigin(request)
  if (!origin) fail(404, 'Máy chủ chưa bật đăng nhập IGen ERP.')
  const secret = process.env.IGENCUT_WORKER_SECRET
  if (!secret || secret.length < 32) fail(503,'Chưa cấu hình kết nối máy dựng.')
  const email = normalizedEmail(input.email)
  if (!email || email.length > 254 || typeof input.password !== 'string' || !input.password || input.password.length > 1024) fail(400,'Hãy nhập email và mật khẩu ERP.')
  let account
  try { account = await verifyErpPassword(email,input.password) }
  catch (error) {
    if (error instanceof AccountAccessError) fail(403,error.message)
    if (error instanceof InvalidErpCredentials) fail(401,'Email hoặc mật khẩu ERP không đúng.')
    throw error
  }
  const erpIdentity = origin + '/' + account.id
  const users = collection<User>('users')
  let user = await users.findOne({ erpIdentity })
  if (!user) {
    const existing = await users.findOne({ email })
    if (existing && !existing.erpIdentity) {
      if (!input.localPassword) {
        json(response, 409, { code: 'link_required', error: 'Nhập mật khẩu iGenCut hiện tại để liên kết hai tài khoản.' })
        return
      }
      if (typeof input.localPassword !== 'string' || input.localPassword.length > 128 || !existing.passwordSalt || !existing.passwordHash) fail(401, 'Không xác nhận được tài khoản iGenCut.')
      const hash = await derivePassword(input.localPassword, existing.passwordSalt)
      if (!safeEqual(hash.toString('hex'), existing.passwordHash)) fail(401, 'Mật khẩu iGenCut không đúng.')
      user = await users.findOneAndUpdate({ _id: existing._id, erpIdentity: { $exists: false } }, { $set: { erpIdentity } }, { returnDocument: 'after' })
    } else if (!existing) {
      try {
        user = await users.findOneAndUpdate({ erpIdentity }, { $setOnInsert: { email, credits: 0, createdAt: new Date() } }, { upsert: true, returnDocument: 'after' })
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error
      }
    }
    user ??= await users.findOne({ erpIdentity })
    if (!user) fail(409, 'Thông tin liên kết đã thay đổi. Vui lòng kiểm tra tài khoản và thử lại.')
  }
  await issueSession(response, user, erpIdentity)
}

async function workerTicket(request: IncomingMessage, response: ServerResponse) {
  const secret = process.env.IGENCUT_WORKER_SECRET
  const origin = erpOrigin(request)
  if (!secret || secret.length < 32 || !origin) fail(503, 'Chưa cấu hình kết nối máy dựng.')
  const token = request.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) fail(401, 'Vui lòng đăng nhập ERP.')
  const session = await collection('sessions').findOne({ tokenHash: sha256(token), expiresAt: { $gt: new Date() } })
  const identity = session?.erpIdentity
  if (typeof identity !== 'string' || !identity.startsWith(origin + '/')) fail(403, 'Cần đăng nhập lại bằng IGen ERP.')
  const userId = identity.slice(origin.length + 1)
  if (!/^[a-f0-9]{24}$/.test(userId)) fail(403, 'Tài khoản ERP không hợp lệ.')
  const account = await UserModel.findById(userId).select('role companyCode lockedAt disabledAt isActive').lean()
  if (!account) fail(403,'Tài khoản ERP không còn hoạt động.')
  try { await assertAccountUsable(account) } catch (error) {
    if (error instanceof AccountAccessError) fail(403,error.message)
    throw error
  }
  const payload = userId + '.' + Math.floor(Date.now() / 1000 + 90)
  const signature = createHmac('sha256', secret).update('igencut-render:' + payload).digest('hex')
  json(response, 200, { origin, ticket: payload + '.' + signature })
}

async function issueSession(response: ServerResponse, user: User, erpIdentity?: string) {
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + sessionLifetimeMs)
  await collection('sessions').insertOne({ tokenHash: sha256(token), userId: user._id, ...(erpIdentity ? { erpIdentity } : {}), createdAt: new Date(), expiresAt })
  json(response, 200, { token, user: publicUser(user) })
}

function publicUser(user: User) {
  const subscription = user.subscription && user.subscription.expiresAt > new Date() ? user.subscription : null
  return { id: user._id.toHexString(), email: user.email, credits: user.credits, subscription: subscription ? { planId: subscription.planId, planName: subscription.planName, expiresAt: subscription.expiresAt } : null, createdAt: user.createdAt }
}

function qrUrl(referenceCode: string, amount: number) {
  const bank = process.env.IGENCUT_SEPAY_BANK_CODE || ''
  const account = process.env.IGENCUT_SEPAY_ACCOUNT_NUMBER || ''
  if (!bank || !account) fail(503, 'Server chưa cấu hình tài khoản nhận tiền SePay.')
  const query = new URLSearchParams({ acc: account, bank, amount: String(amount), des: referenceCode, template: 'compact' })
  if (process.env.IGENCUT_SEPAY_ACCOUNT_NAME) query.set('name', process.env.IGENCUT_SEPAY_ACCOUNT_NAME)
  return `https://qr.sepay.vn/img?${query}`
}

async function createPayment(response: ServerResponse, user: User, input: Record<string, unknown>) {
  const planId = asText(input.planId)
  const plan = await collection<Plan>('plans').findOne({ _id: planId, active: true })
  if (!plan) fail(404, 'Không tìm thấy gói đang mở bán.')
  if (!process.env.IGENCUT_SEPAY_WEBHOOK_API_KEY) fail(503, 'Server chưa cấu hình webhook SePay.')
  const order: Order = {
    _id: new ObjectId().toHexString(), userId: user._id, planId: plan._id, planName: plan.name,
    amountVnd: plan.amountVnd, credits: plan.credits, durationDays: plan.durationDays,
    referenceCode: `IG${randomBytes(5).toString('hex').toUpperCase()}`,
    status: 'pending', createdAt: new Date(), expiresAt: new Date(Date.now() + orderLifetimeMs),
  }
  const paymentQr = qrUrl(order.referenceCode, order.amountVnd)
  await collection<Order>('orders').insertOne(order)
  json(response, 201, { id: order._id, planId, planName: order.planName, amountVnd: order.amountVnd, credits: order.credits, durationDays: order.durationDays, referenceCode: order.referenceCode, status: order.status, expiresAt: order.expiresAt, qrUrl: paymentQr })
}

async function processSePayWebhook(input: Record<string, unknown>) {
  const transactionId = String(input.id ?? '').trim()
  const transferType = asText(input.transferType).toLowerCase()
  const amount = Number(input.transferAmount)
  const code = asText(input.code).toUpperCase()
  const content = `${asText(input.content)} ${asText(input.description)}`.toUpperCase()
  if (!transactionId || transactionId.length > 128) fail(400, 'Thiếu mã giao dịch SePay.')
  if (transferType !== 'in') return
  if (!Number.isSafeInteger(amount) || amount <= 0) fail(400, 'Số tiền giao dịch không hợp lệ.')
  const session = mongoose.connection.getClient().startSession()
  try {
    await session.withTransaction(async () => {
      const events = collection('sepayEvents')
      if (await events.findOne({ transactionId }, { session })) return
      const matchingOrder = await collection<Order>('orders').findOne({ referenceCode: { $in: [code, ...[...content.matchAll(/IG[0-9A-F]{10}/g)].map(match => match[0])] } }, { session })
      if (!matchingOrder || matchingOrder.amountVnd !== amount || !['pending', 'expired'].includes(matchingOrder.status)) {
        await events.insertOne({ transactionId, transferType, amountVnd: amount, content: content.slice(0, 500), status: !matchingOrder ? 'unmatched' : matchingOrder.amountVnd !== amount ? 'amount-mismatch' : 'order-not-pending', receivedAt: new Date() }, { session })
        return
      }
      const now = new Date()
      const update = await collection<Order>('orders').updateOne({ _id: matchingOrder._id, status: { $in: ['pending', 'expired'] } }, { $set: { status: 'paid', paidAt: now, sepayTransactionId: transactionId } }, { session })
      if (!update.modifiedCount) return
      const users = collection<User>('users')
      const user = await users.findOne({ _id: matchingOrder.userId }, { session })
      if (!user) throw new Error('Không tìm thấy chủ đơn hàng.')
      const nextCredits = user.credits + matchingOrder.credits
      const subscription = matchingOrder.durationDays > 0
        ? { planId: matchingOrder.planId, planName: matchingOrder.planName, expiresAt: new Date(Math.max(now.getTime(), user.subscription?.expiresAt?.getTime() || 0) + matchingOrder.durationDays * 24 * 60 * 60 * 1000) }
        : user.subscription
      await users.updateOne({ _id: user._id }, { $set: { credits: nextCredits, ...(subscription ? { subscription } : {}) } }, { session })
      await collection('walletLedger').insertOne({ orderId: matchingOrder._id, userId: user._id, kind: 'purchase-credit', amount: matchingOrder.credits, balanceAfter: nextCredits, createdAt: now }, { session })
      await events.insertOne({ transactionId, transferType, amountVnd: amount, content: content.slice(0, 500), status: 'matched', orderId: matchingOrder._id, receivedAt: now }, { session })
    })
  } finally { await session.endSession() }
}

async function checkUpdatePolicy(url: URL, response: ServerResponse) {
  const platform = asText(url.searchParams.get('platform'))
  const arch = asText(url.searchParams.get('arch'))
  const version = asText(url.searchParams.get('version'))
  if (!['win32', 'darwin'].includes(platform) || !['x64', 'arm64'].includes(arch) || !isValidVersion(version)) fail(400, 'Thông tin phiên bản hoặc nền tảng không hợp lệ.')
  const policy = await collection<UpdatePolicy>('updatePolicies').findOne({ _id: `${platform}-${arch}`, enabled: true })
  if (!policy) { json(response, 200, { enabled: false, updateAvailable: false, required: false }); return }
  if (!isValidVersion(policy.latestVersion) || !isValidVersion(policy.minimumVersion) || !policy.feedUrl.startsWith('https://')) fail(503, 'Chính sách cập nhật trên server chưa hợp lệ.')
  const updateAvailable = compareVersion(policy.latestVersion, version) > 0
  const required = updateAvailable && policy.force && compareVersion(version, policy.minimumVersion) < 0
  json(response, 200, { enabled: true, updateAvailable, required, currentVersion: version, latestVersion: policy.latestVersion, minimumVersion: policy.minimumVersion, notes: policy.notes, feedUrl: policy.feedUrl })
}

export async function igenCutCloudApi(request: IncomingMessage, response: ServerResponse) {
  if (cors(request, response)) return
  const url = new URL(request.url || '/', 'http://localhost')
  const path = url.pathname.replace(/\/+$/, '') || '/'
  try {
    if (request.method === 'GET' && path === '/healthz') { json(response, 200, { ok: true, service: 'igen-editor-cloud-api' }); return }
    if (!initialized) initialized = initializeCloudAccountStore().catch(error => { initialized = undefined; throw error })
    await initialized
    if (request.method === 'GET' && path === '/api/plans') {
      const plans = await collection<Plan>('plans').find({ active: true }).sort({ sort: 1, amountVnd: 1 }).toArray()
      json(response, 200, plans.map(plan => ({ id: plan._id, name: plan.name, amountVnd: plan.amountVnd, credits: plan.credits, durationDays: plan.durationDays, description: plan.description })))
      return
    }
    if (request.method === 'GET' && path === '/api/updates/policy') { await checkUpdatePolicy(url, response); return }
    if (request.method === 'POST' && path === '/api/account/render-ticket') { await workerTicket(request, response); return }
    if (request.method === 'GET' && path === '/api/auth/providers') { json(response, 200, { erp: Boolean(erpOrigin(request) && (process.env.IGENCUT_WORKER_SECRET?.length || 0) >= 32), passwordLogin: true }); return }
    if (request.method === 'POST' && path === '/api/auth/erp/login') {
      enforceLoginLimit(request, response, 'erp-login')
      const parsed = (request as IncomingMessage & {body?:Record<string,unknown>}).body
      await loginErp(request, response, parsed ?? (await body(request)).value)
      return
    }
    if (request.method === 'POST' && path === '/api/auth/register') { enforceRateLimit(request, 'register', 8, 15 * 60 * 1000); const { value } = await body(request); await register(response, value); return }
    if (request.method === 'POST' && path === '/api/auth/login') {
      enforceLoginLimit(request, response, 'login')
      const { value } = await body(request)
      await login(response, value)
      return
    }
    if (request.method === 'POST' && path === '/api/auth/logout') {
      const token = request.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
      if (token) await collection('sessions').deleteOne({ tokenHash: sha256(token) })
      json(response, 200, { ok: true }); return
    }
    if (request.method === 'GET' && path === '/api/account/me') { const user = await findUser(request); json(response, 200, publicUser(user)); return }
    if (request.method === 'POST' && path === '/api/payments/sepay') { enforceRateLimit(request, 'payments', 12, 60 * 1000); const { value } = await body(request); await createPayment(response, await findUser(request), value); return }
    const paymentMatch = path.match(/^\/api\/payments\/([a-f0-9]{24})$/i)
    if (request.method === 'GET' && paymentMatch) {
      const user = await findUser(request)
      const order = await collection<Order>('orders').findOne({ _id: paymentMatch[1], userId: user._id })
      if (!order) fail(404, 'Không tìm thấy đơn thanh toán.')
      if (order.status === 'pending' && order.expiresAt <= new Date()) {
        await collection<Order>('orders').updateOne({ _id: order._id, status: 'pending' }, { $set: { status: 'expired' } })
        order.status = 'expired'
      }
      json(response, 200, { id: order._id, planName: order.planName, amountVnd: order.amountVnd, credits: order.credits, durationDays: order.durationDays, referenceCode: order.referenceCode, status: order.status, expiresAt: order.expiresAt, paidAt: order.paidAt })
      return
    }
    if (request.method === 'POST' && path === '/api/webhooks/sepay') {
      const expected = process.env.IGENCUT_SEPAY_WEBHOOK_API_KEY || ''
      const supplied = request.headers.authorization?.match(/^Apikey\s+(.+)$/i)?.[1] || ''
      if (!expected || !safeEqual(supplied, expected)) fail(401, 'Webhook SePay không được xác thực.')
      const { value } = await body(request)
      await processSePayWebhook(value)
      json(response, 200, { success: true })
      return
    }
    if (request.method === 'PUT' && path === '/api/admin/plans') {
      requireAdmin(request)
      const { value } = await body(request)
      if (!Array.isArray(value.plans)) fail(400, 'Trường plans phải là một mảng.')
      const plans: Plan[] = (value.plans as unknown[]).map((plan: unknown, index: number) => validatePlan(plan, index))
      if (new Set(plans.map(plan => plan._id)).size !== plans.length) fail(400, 'Mã gói không được trùng.')
      await collection<Plan>('plans').updateMany({}, { $set: { active: false, updatedAt: new Date() } })
      if (plans.length) await collection<Plan>('plans').bulkWrite(plans.map(plan => {
        const { _id, ...fields } = plan
        return { updateOne: { filter: { _id }, update: { $set: { ...fields, active: true, updatedAt: new Date() } }, upsert: true } }
      }))
      json(response, 200, { ok: true, activePlans: plans.length }); return
    }
    const updateAdminMatch = path.match(/^\/api\/admin\/update-policy\/(win32|darwin)-(x64|arm64)$/)
    if (request.method === 'PUT' && updateAdminMatch) {
      requireAdmin(request)
      const { value } = await body(request)
      const latestVersion = asText(value.latestVersion), minimumVersion = asText(value.minimumVersion)
      const feedUrl = asText(value.feedUrl)
      if (!isValidVersion(latestVersion) || !isValidVersion(minimumVersion) || compareVersion(minimumVersion, latestVersion) > 0 || !feedUrl.startsWith('https://')) fail(400, 'Phiên bản hoặc feed cập nhật không hợp lệ; feed cần dùng HTTPS.')
      const policy: UpdatePolicy = { _id: `${updateAdminMatch[1]}-${updateAdminMatch[2]}`, enabled: value.enabled !== false, latestVersion, minimumVersion, force: value.force === true, notes: asText(value.notes).slice(0, 2000), feedUrl, updatedAt: new Date() }
      await collection<UpdatePolicy>('updatePolicies').replaceOne({ _id: policy._id }, policy, { upsert: true })
      json(response, 200, { ok: true, policy }); return
    }
    fail(404, 'Không tìm thấy API.')
  } catch (error) {
    const status = (error as ApiError).status || 500
    if (status >= 500) console.error(`[${new Date().toISOString()}] ${request.method} ${path}`, error)
    json(response, status, { error: status >= 500 ? 'Dịch vụ đang gặp lỗi. Hãy thử lại sau.' : (error as Error).message })
  }
}

async function initializeCloudAccountStore() {
  const name = process.env.IGENCUT_ACCOUNT_DB || 'igen_editor'
  if (name === mongoose.connection.name) throw new Error('iGenCut cần cơ sở dữ liệu tài khoản riêng trên cụm MongoDB của ERP.')
  db = mongoose.connection.getClient().db(name)
  await createIndexes()
  await seedPlansFromEnvironment()
}

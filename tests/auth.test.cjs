const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { randomBytes, createCipheriv, createDecipheriv } = require('node:crypto')
const Module = require('node:module')
const initSqlJs = require('sql.js')
const { setImmediate: nextTurn } = require('node:timers/promises')
const { test } = require('node:test')

test('authentication, email recovery, trusted devices and account security', async t => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bishop-auth-test-'))
  const SQL = await initSqlJs()
  const database = path.join(dataDir, 'bishop-pos.sqlite')
  const deviceFile = path.join(dataDir, 'remembered-session.bin')
  const mail = []
  const handlers = new Map()
  const events = new Map()
  const notifications = []
  const encryptionKey = randomBytes(32)
  const minute = 60_000
  let timestamp = Date.now()
  t.mock.method(Date, 'now', () => timestamp)

  class BrowserWindow {
    webContents = { setWindowOpenHandler() {}, on() {}, send: (...args) => notifications.push(args) }
    loadFile() {}
  }
  const electron = {
    BrowserWindow,
    app: { whenReady: () => Promise.resolve(), getPath: () => dataDir, isPackaged: true,
      on: (event, handler) => events.set(event, handler), quit() {} },
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    dialog: { showErrorBox: (_title, message) => { throw new Error(message) } },
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString(value) {
        const iv = randomBytes(12)
        const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv)
        return Buffer.concat([iv, cipher.update(value), cipher.final(), cipher.getAuthTag()])
      },
      decryptString(bytes) {
        const cipher = createDecipheriv('aes-256-gcm', encryptionKey, bytes.subarray(0, 12))
        cipher.setAuthTag(bytes.subarray(-16))
        return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString()
      }
    }
  }
  t.mock.method(Module, '_load', (original => function (request, parent, isMain) {
    if (request === 'electron') return electron
    if (request === 'nodemailer') return { createTransport: options => {
      assert.equal(options.requireTLS, true)
      assert.equal(options.disableFileAccess, true)
      return { sendMail: async message => mail.push(message) }
    } }
    return original.call(this, request, parent, isMain)
  })(Module._load))
  const smtp = { BISHOP_SMTP_HOST: 'smtp.invalid', BISHOP_SMTP_FROM: 'pos@example.test', BISHOP_SMTP_PORT: '587',
    BISHOP_SMTP_USER: 'test-user', BISHOP_SMTP_PASSWORD: 'test-password' }
  const previous = Object.fromEntries(Object.keys(smtp).map(key => [key, process.env[key]]))
  Object.assign(process.env, smtp)

  const main = require.resolve('../electron/main.cjs')
  async function start() {
    events.get('before-quit')?.()
    events.clear()
    handlers.clear()
    delete require.cache[main]
    require(main)
    await nextTurn()
  }
  t.after(() => {
    events.get('before-quit')?.()
    delete require.cache[main]
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    fs.rmSync(dataDir, { recursive: true, force: true })
  })
  const invoke = async (channel, payload = {}) => handlers.get(channel)({}, payload)
  const status = () => invoke('auth:status')
  const settings = () => invoke('auth:settings')
  const lastCode = () => mail.at(-1).text.match(/code is (\d{10})/)[1]
  const ownerPassword = 'isolated-owner-password'
  const employeePassword = 'isolated-employee-password'
  const ownerEmail = 'owner@example.test'
  const pin = '0482'
  const login = (username, password, remember = false) => invoke('auth:login', { username, password, remember })

  await start()
  assert.equal((await status()).needsSetup, true)
  const owner = await invoke('auth:setup', { name: 'Shop Owner', username: 'owner', email: ownerEmail, password: ownerPassword })
  assert.equal((await settings()).pendingEmail, ownerEmail)
  await invoke('auth:resetSend', { email: ownerEmail })
  await nextTurn()
  assert.equal(mail.length, 0)
  await invoke('auth:emailSend', { email: 'OWNER@example.test', current: ownerPassword })
  assert.equal(mail.at(-1).to.address, ownerEmail)
  assert.match(mail.at(-1).subject, /Verify/)
  await assert.rejects(invoke('auth:emailVerify', { code: 'invalid' }), /invalid or expired/)
  await invoke('auth:emailVerify', { code: lastCode() })
  await assert.rejects(invoke('auth:emailVerify', { code: lastCode() }), /invalid or expired/)
  assert.equal((await settings()).email, ownerEmail)
  const employee = { name: 'Shop Cashier', username: 'cashier', password: employeePassword, role: 'cashier' }
  await invoke('users:create', employee)
  await assert.rejects(invoke('auth:pinSet', { pin, confirm: '9999' }), /must match/)
  await invoke('auth:pinSet', { pin, confirm: pin })
  await invoke('auth:deviceTrust', { current: ownerPassword })
  assert.equal((await settings()).devices[0].current, true)
  assert.ok(fs.statSync(deviceFile).size > 64)
  assert.ok(fs.statSync(path.join(dataDir, 'auth-key.bin')).size > 64)

  await start()
  assert.equal((await status()).user, null)
  assert.equal((await status()).challenge.pinLength, 4)
  await assert.rejects(invoke('dashboard:summary'), /sign in/)
  for (let attempts = 4; attempts > 0; attempts--) {
    assert.equal((await invoke('auth:pinUnlock', { pin: '7777' })).remaining, attempts)
  }
  const blocked = await invoke('auth:pinUnlock', { pin: '7777' })
  assert.equal(blocked.blockedUntil, timestamp + 5 * minute)
  await start()
  assert.equal((await status()).challenge.blockedUntil, blocked.blockedUntil)
  assert.deepEqual(await invoke('auth:pinUnlock', { pin }), { blockedUntil: blocked.blockedUntil })
  timestamp += 5 * minute + 1
  assert.equal((await invoke('auth:pinUnlock', { pin })).user.role, 'owner')
  await assert.rejects(invoke('users:list'), /Verify your account password/)
  assert.equal(notifications.at(-1)[0], 'auth:password-required')
  await assert.rejects(invoke('auth:reauthenticate', { password: employeePassword }), /Incorrect/)
  await invoke('auth:reauthenticate', { password: ownerPassword })
  assert.equal((await invoke('users:list')).length, 2)
  await invoke('auth:autoLock', { minutes: 1, current: ownerPassword })
  timestamp += minute + 1
  assert.equal((await status()).challenge.workspaceLocked, true)
  await assert.rejects(login('cashier', employeePassword), /Incorrect/)
  assert.equal((await login(ownerEmail, ownerPassword)).id, owner.id)
  assert.equal((await settings()).devices.length, 1)
  await invoke('auth:pinSet', { pin: '036285', confirm: '036285', current: ownerPassword })
  await invoke('auth:lock')
  assert.equal((await status()).challenge.pinLength, 6)
  assert.equal((await invoke('auth:pinUnlock', { pin: '036285' })).user.id, owner.id)
  const device = (await settings()).devices[0]
  await invoke('auth:deviceRemove', { id: device.id, current: ownerPassword })
  assert.equal(fs.existsSync(deviceFile), false)
  assert.deepEqual((await settings()).devices, [])
  await invoke('auth:deviceTrust', { current: ownerPassword })
  await invoke('auth:logoutAll', { current: ownerPassword })
  assert.equal((await status()).challenge, null)
  await login('owner', ownerPassword, true)
  await invoke('auth:pinRemove', { current: ownerPassword })
  assert.equal((await settings()).pinLength, null)
  assert.deepEqual((await settings()).devices, [])
  await invoke('auth:pinSet', { pin, confirm: pin, current: ownerPassword })
  await invoke('auth:deviceTrust', { current: ownerPassword })

  const sentBefore = mail.length
  assert.equal(await invoke('auth:resetSend', { email: 'unknown@example.test' }), true)
  await nextTurn()
  assert.equal(mail.length, sentBefore)
  await invoke('auth:resetSend', { email: ownerEmail })
  await nextTurn()
  assert.match(mail.at(-1).subject, /Reset/)
  const firstCode = lastCode()
  timestamp += 15 * minute + 1
  const newCredentials = { email: ownerEmail, password: 'new-isolated-owner-password', confirm: 'new-isolated-owner-password' }
  await assert.rejects(invoke('auth:resetPassword', { ...newCredentials, code: firstCode }), /invalid or expired/)
  await invoke('auth:resetSend', { email: ownerEmail })
  await nextTurn()
  const validCode = lastCode()
  await invoke('auth:resetPassword', { ...newCredentials, code: validCode })
  await assert.rejects(invoke('auth:resetPassword', { ...newCredentials, code: validCode }), /invalid or expired/)
  assert.equal((await status()).challenge.pinLength, null)
  assert.equal(fs.existsSync(deviceFile), false)
  await assert.rejects(invoke('auth:pinUnlock', { pin }), /account password/)
  await assert.rejects(login('owner', ownerPassword), /Incorrect/)
  await login(ownerEmail, newCredentials.password)
  await invoke('auth:deviceTrust', { current: newCredentials.password })
  const changedPassword = 'changed-isolated-owner-password'
  await invoke('auth:password', { current: newCredentials.password, password: changedPassword, confirm: changedPassword })
  assert.deepEqual((await settings()).devices, [])
  await invoke('auth:logout')

  const cashier = await login('cashier', employeePassword, true)
  await invoke('auth:pinSet', { pin, confirm: pin })
  await start()
  assert.equal((await invoke('auth:pinUnlock', { pin })).user.role, 'cashier')
  await assert.rejects(invoke('users:list'), /permission/)
  await invoke('auth:logout')

  // Simulate another trusted terminal in the same workspace before disabling its account.
  events.get('before-quit')()
  const raw = new SQL.Database(fs.readFileSync(database))
  raw.run('INSERT INTO remembered_sessions VALUES (?,?,?,?,?,?)',
    ['external-device-hash', cashier.id, '2099-01-01', 'Other terminal', '2026-01-01', '2026-01-01'])
  fs.writeFileSync(database, Buffer.from(raw.export()))
  raw.close()
  await start()
  await login('owner', changedPassword)
  await invoke('users:active', { id: cashier.id, active: false })
  const updated = new SQL.Database(fs.readFileSync(database))
  assert.equal(updated.exec('SELECT COUNT(*) FROM remembered_sessions')[0].values[0][0], 0)
  assert.equal(updated.exec('SELECT COUNT(*) FROM auth_codes')[0].values[0][0], 0)
  for (const [passwordHash, pinHash] of updated.exec('SELECT password_hash,pin_hash FROM users')[0].values) {
    assert.match(passwordHash, /^[0-9a-f]{32}:[0-9a-f]{128}$/)
    assert.match(pinHash, /^[0-9a-f]{32}:[0-9a-f]{128}$/)
  }
  updated.close()
  await invoke('auth:logout')
  await assert.rejects(login('cashier', employeePassword), /Incorrect/)
})

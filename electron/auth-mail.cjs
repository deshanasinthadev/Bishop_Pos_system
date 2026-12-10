const nodemailer = require('nodemailer')

function createAuthMailer(env = process.env) {
  const { BISHOP_SMTP_HOST: host, BISHOP_SMTP_FROM: from, BISHOP_SMTP_USER: user, BISHOP_SMTP_PASSWORD: pass } = env
  const port = Number(env.BISHOP_SMTP_PORT || 587)
  if (!host || !from || Boolean(user) !== Boolean(pass) || !Number.isInteger(port) || port < 1 || port > 65535) return null

  const transport = nodemailer.createTransport({
    host, port, secure: port === 465, requireTLS: port !== 465,
    auth: user ? { user, pass } : undefined,
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000,
    disableFileAccess: true, disableUrlAccess: true
  })
  return async (email, code, purpose) => {
    const subject = purpose === 'reset' ? 'Reset your BISHOP POS password' : 'Verify your BISHOP POS email'
    await transport.sendMail({
      from, to: { address: email, name: '' }, subject,
      text: `${subject}\n\nYour verification code is ${code}. It expires in 15 minutes and can only be used once.\n\nIf you did not request this code, you can ignore this email.\n\nBishop Technologies`
    })
  }
}

module.exports = { createAuthMailer }

import 'dotenv/config';

import cors from 'cors';
import express from 'express';
import nodemailer from 'nodemailer';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const app = express();
const port = Number(process.env.PORT) || 3000;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const databasePath = process.env.DATABASE_PATH || path.join(__dirname, '.data', 'contact-messages.db');
mkdirSync(path.dirname(databasePath), { recursive: true });

const db = new DatabaseSync(databasePath);
db.exec(`
  CREATE TABLE IF NOT EXISTS contact_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    ip_address TEXT,
    email_status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

const corsOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error('Origin not allowed'));
    },
  }),
);
app.use(express.json({ limit: '20kb' }));
app.disable('x-powered-by');

const rateLimitWindowMs = 15 * 60 * 1000;
const rateLimitMax = 5;
const submissionAttempts = new Map();

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') return forwarded.split(',')[0].trim();
  return req.ip;
}

function validateSubmission(body) {
  if (!body || typeof body !== 'object') return 'Invalid request.';

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';

  if (!name || !email || !subject || !message) return 'Please fill in all fields.';
  if (name.length < 2 || name.length > 100) return 'Please enter a valid name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return 'Please enter a valid email address.';
  }
  if (subject.length > 150) return 'Subject is too long.';
  if (message.length < 10 || message.length > 5000) {
    return 'Message must be between 10 and 5000 characters.';
  }
  if (typeof body.website === 'string' && body.website.trim()) {
    return 'Submission rejected.';
  }

  return null;
}

function createTransport() {
  const gmailUser = process.env.GMAIL_USER;
  const gmailAppPassword = process.env.GMAIL_APP_PASSWORD;

  if (!gmailUser || !gmailAppPassword) return null;

  return nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: {
      user: gmailUser,
      pass: gmailAppPassword,
    },
  });
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    emailConfigured: Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD),
  });
});

app.post('/api/contact', async (req, res) => {
  const validationError = validateSubmission(req.body);
  if (validationError) return res.status(400).json({ error: validationError });

  const ipAddress = getClientIp(req);
  const now = Date.now();
  let attempts = submissionAttempts.get(ipAddress) || [];
  attempts = attempts.filter((timestamp) => now - timestamp < rateLimitWindowMs);

  if (attempts.length >= rateLimitMax) {
    return res.status(429).json({
      error: 'Too many messages. Please wait 15 minutes before trying again.',
    });
  }

  attempts.push(now);
  submissionAttempts.set(ipAddress, attempts);

  const name = req.body.name.trim();
  const email = req.body.email.trim();
  const subject = req.body.subject.trim();
  const message = req.body.message.trim();
  const gmailUser = process.env.GMAIL_USER;
  const toEmail = process.env.CONTACT_TO_EMAIL || gmailUser;

  const insert = db.prepare(`
    INSERT INTO contact_messages
      (name, email, subject, message, ip_address, email_status)
    VALUES (?, ?, ?, ?, ?, 'pending')
  `);
  const result = insert.run(name, email, subject, message, ipAddress);
  const messageId = Number(result.lastInsertRowid);

  const transporter = createTransport();
  if (!transporter || !toEmail) {
    db.prepare(
      "UPDATE contact_messages SET email_status = 'configuration_error' WHERE id = ?",
    ).run(messageId);
    return res.status(503).json({
      error: 'Email delivery is not configured. The message was saved but could not be sent.',
    });
  }

  try {
    await transporter.sendMail({
      from: `"Portfolio Contact" <${gmailUser}>`,
      to: toEmail,
      replyTo: email,
      subject: `Portfolio inquiry: ${subject}`,
      text: `Name: ${name}\nEmail: ${email}\n\n${message}`,
      html: `
        <h2>New portfolio contact message</h2>
        <p><strong>Name:</strong> ${escapeHtml(name)}</p>
        <p><strong>Email:</strong> ${escapeHtml(email)}</p>
        <p><strong>Subject:</strong> ${escapeHtml(subject)}</p>
        <hr>
        <p>${escapeHtml(message).replace(/\n/g, '<br>')}</p>
      `,
    });

    db.prepare(
      "UPDATE contact_messages SET email_status = 'sent' WHERE id = ?",
    ).run(messageId);

    return res.status(201).json({
      success: true,
      message: 'Message sent! I’ll get back to you within 24 hours.',
    });
  } catch (error) {
    db.prepare(
      "UPDATE contact_messages SET email_status = 'email_failed' WHERE id = ?",
    ).run(messageId);
    console.error('Gmail delivery failed:', error.message);
    return res.status(502).json({
      error: 'The message was saved but email delivery failed. Please try again.',
    });
  }
});

function escapeHtml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

app.use(express.static(__dirname));

app.use((error, _req, res, _next) => {
  if (error.message === 'Origin not allowed') {
    return res.status(403).json({ error: 'Origin not allowed.' });
  }
  if (error instanceof SyntaxError) {
    return res.status(400).json({ error: 'Invalid JSON request.' });
  }
  console.error(error);
  return res.status(500).json({ error: 'Internal server error.' });
});

const server = app.listen(port, () => {
  console.log(`Portfolio contact server listening on http://localhost:${port}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

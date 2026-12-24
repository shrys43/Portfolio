'use strict';

const http = require('node:http');

const MAX_BODY_BYTES = 16 * 1024;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_ENDPOINT = 'https://api.resend.com/emails';

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let body = '';
    let bytes = 0;

    request.setEncoding('utf8');
    request.on('data', (chunk) => {
      bytes += Buffer.byteLength(chunk);
      if (bytes > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request body is too large.'), { statusCode: 413 }));
        return;
      }
      body += chunk;
    });
    request.on('end', () => {
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(Object.assign(new Error('Request body must be valid JSON.'), { statusCode: 400 }));
      }
    });
    request.on('error', reject);
  });
}

function createServer({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const allowedOrigins = new Set(
    (env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)
  );

  return http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');

    if (url.pathname === '/health' && request.method === 'GET') {
      return sendJson(response, 200, { ok: true });
    }

    if (url.pathname !== '/api/contact') {
      return sendJson(response, 404, { success: false, error: 'Not found.' });
    }

    const origin = request.headers.origin;
    if (origin && !allowedOrigins.has(origin)) {
      return sendJson(response, 403, { success: false, error: 'Origin is not allowed.' });
    }
    if (origin) {
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Vary', 'Origin');
      response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }

    if (request.method === 'OPTIONS') {
      response.writeHead(204);
      return response.end();
    }
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST, OPTIONS');
      return sendJson(response, 405, { success: false, error: 'Method not allowed.' });
    }
    if (!String(request.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
      return sendJson(response, 415, { success: false, error: 'Content-Type must be application/json.' });
    }

    let data;
    try {
      data = await readJsonBody(request);
    } catch (error) {
      if (!response.destroyed) {
        sendJson(response, error.statusCode || 400, { success: false, error: error.message });
      }
      return;
    }

    const name = typeof data.name === 'string' ? data.name.trim() : '';
    const email = typeof data.email === 'string' ? data.email.trim() : '';
    const subject = typeof data.subject === 'string' ? data.subject.trim() : '';
    const message = typeof data.message === 'string' ? data.message.trim() : '';
    const website = typeof data.website === 'string' ? data.website.trim() : '';

    if (!name || !email || !subject || !message) {
      return sendJson(response, 400, { success: false, error: 'Please fill in all fields.' });
    }
    if (name.length < 2 || name.length > 120) {
      return sendJson(response, 400, { success: false, error: 'Please enter a name between 2 and 120 characters.' });
    }
    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      return sendJson(response, 400, { success: false, error: 'Please enter a valid email address.' });
    }
    if (subject.length > 160 || /[\r\n]/.test(subject) || message.length < 10 || message.length > 5000) {
      return sendJson(response, 400, { success: false, error: 'Please check the subject and message length.' });
    }

    if (website) {
      return sendJson(response, 200, { success: true, message: 'Message sent!' });
    }

    const apiKey = env.RESEND_API_KEY;
    const from = env.CONTACT_FROM_EMAIL;
    const to = env.CONTACT_TO_EMAIL || 'shraysh870@gmail.com';
    if (!apiKey || !from) {
      return sendJson(response, 503, { success: false, error: 'Contact email delivery is not configured.' });
    }

    try {
      const resendResponse = await fetchImpl(RESEND_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from,
          to: [to],
          reply_to: email,
          subject: `Portfolio contact: ${subject}`,
          text: `Name: ${name}\nEmail: ${email}\n\n${message}`
        })
      });

      if (!resendResponse.ok) {
        console.error(`Resend request failed with status ${resendResponse.status}.`);
        return sendJson(response, 502, {
          success: false,
          error: 'Unable to send your message right now. Please try again later.'
        });
      }
      return sendJson(response, 200, { success: true, message: 'Message sent! I will get back to you soon.' });
    } catch (error) {
      console.error('Resend request could not be completed:', error.message);
      return sendJson(response, 502, {
        success: false,
        error: 'Unable to send your message right now. Please try again later.'
      });
    }
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const server = createServer();
  server.listen(port, '0.0.0.0', () => {
    console.log(`Contact backend listening on port ${port}.`);
  });
}

module.exports = { createServer };

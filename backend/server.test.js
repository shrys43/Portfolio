'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createServer } = require('./server');

const env = {
  ALLOWED_ORIGINS: 'https://portfolio.example',
  CONTACT_FROM_EMAIL: 'Portfolio <contact@example.com>',
  CONTACT_TO_EMAIL: 'shraysh870@gmail.com',
  RESEND_API_KEY: 'test-api-key'
};

async function withServer(t, options) {
  const server = createServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

function validMessage(overrides = {}) {
  return {
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    subject: 'Project inquiry',
    message: 'I would like to discuss a project.',
    website: '',
    ...overrides
  };
}

test('rejects malformed email before calling the email provider', async (t) => {
  let providerCalls = 0;
  const baseUrl = await withServer(t, {
    env,
    fetchImpl: async () => {
      providerCalls++;
      return { ok: true, status: 200 };
    }
  });

  const response = await fetch(`${baseUrl}/api/contact`, {
    method: 'POST',
    headers: {
      Origin: 'https://portfolio.example',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(validMessage({ email: 'ada@invalid' }))
  });

  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'Please enter a valid email address.');
  assert.equal(providerCalls, 0);
});

test('sends valid messages to the configured recipient with reply-to set to the visitor', async (t) => {
  let providerRequest;
  const baseUrl = await withServer(t, {
    env,
    fetchImpl: async (url, options) => {
      providerRequest = { url, options };
      return { ok: true, status: 200 };
    }
  });

  const response = await fetch(`${baseUrl}/api/contact`, {
    method: 'POST',
    headers: {
      Origin: 'https://portfolio.example',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(validMessage())
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(providerRequest.url, 'https://api.resend.com/emails');
  assert.equal(providerRequest.options.headers.Authorization, 'Bearer test-api-key');
  assert.deepEqual(JSON.parse(providerRequest.options.body), {
    from: 'Portfolio <contact@example.com>',
    to: ['shraysh870@gmail.com'],
    reply_to: 'ada@example.com',
    subject: 'Portfolio contact: Project inquiry',
    text: 'Name: Ada Lovelace\nEmail: ada@example.com\n\nI would like to discuss a project.'
  });
});

test('silently accepts the honeypot without sending email', async (t) => {
  let providerCalls = 0;
  const baseUrl = await withServer(t, {
    env,
    fetchImpl: async () => {
      providerCalls++;
      return { ok: true, status: 200 };
    }
  });

  const response = await fetch(`${baseUrl}/api/contact`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(validMessage({ website: 'https://bot.example' }))
  });

  assert.equal(response.status, 200);
  assert.equal((await response.json()).success, true);
  assert.equal(providerCalls, 0);
});

test('rejects requests from origins that are not allowlisted', async (t) => {
  let providerCalls = 0;
  const baseUrl = await withServer(t, {
    env,
    fetchImpl: async () => {
      providerCalls++;
      return { ok: true, status: 200 };
    }
  });

  const response = await fetch(`${baseUrl}/api/contact`, {
    method: 'POST',
    headers: {
      Origin: 'https://untrusted.example',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(validMessage())
  });

  assert.equal(response.status, 403);
  assert.equal(providerCalls, 0);
});

test('rejects oversized request bodies', async (t) => {
  const baseUrl = await withServer(t, { env });
  const response = await fetch(`${baseUrl}/api/contact`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'x'.repeat(17 * 1024) })
  });

  assert.equal(response.status, 413);
  assert.equal((await response.json()).error, 'Request body is too large.');
});

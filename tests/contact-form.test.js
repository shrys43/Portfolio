const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const contactSectionStart = html.indexOf('var API_URL =');
const contactSectionEnd = html.indexOf("var navbar = document.querySelector('nav');", contactSectionStart);
assert.notEqual(contactSectionStart, -1, 'contact form handler exists');
assert.notEqual(contactSectionEnd, -1, 'contact form handler has an end marker');
const contactSection = html.slice(contactSectionStart, contactSectionEnd);

test('rejects malformed email addresses without submitting', async () => {
  const classes = new Set();
  const feedback = {
    classList: {
      add: (value) => classes.add(value),
      remove: (...values) => values.forEach((value) => classes.delete(value))
    },
    style: {},
    textContent: ''
  };
  let submitHandler;
  let fetchCalls = 0;
  const form = {
    name: { value: 'Ada Lovelace' },
    email: { value: 'ada@invalid' },
    subject: { value: 'Project inquiry' },
    message: { value: 'I would like to discuss a project.' },
    website: { value: '' },
    addEventListener: (event, handler) => {
      if (event === 'submit') submitHandler = handler;
    },
    querySelector: () => {
      throw new Error('Invalid input must not reach submission setup');
    }
  };
  const context = {
    document: {
      getElementById: (id) => ({ 'contact-form': form, 'form-feedback': feedback })[id] || null
    },
    fetch: () => {
      fetchCalls++;
      throw new Error('Invalid input must not trigger a network request');
    }
  };

  vm.runInNewContext(contactSection, context);
  assert.equal(typeof submitHandler, 'function');

  await submitHandler({ preventDefault() {} });

  assert.equal(fetchCalls, 0);
  assert.equal(feedback.textContent, 'Please enter a valid email address.');
  assert.ok(classes.has('text-red-400'));
});

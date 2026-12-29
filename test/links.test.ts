import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linkHrefAt, openableExternalUrl } from '../src/util/links';

test('only http, https, and mailto links can be opened', () => {
  assert.equal(openableExternalUrl('https://example.com/login'), 'https://example.com/login');
  assert.equal(openableExternalUrl('http://example.com'), 'http://example.com/');
  assert.equal(openableExternalUrl('mailto:notes@example.com'), 'mailto:notes@example.com');
  assert.equal(openableExternalUrl('www.example.com/docs'), 'https://www.example.com/docs');
  assert.equal(openableExternalUrl('javascript:alert(1)'), undefined);
  assert.equal(openableExternalUrl('file:///tmp/notes.json'), undefined);
  assert.equal(openableExternalUrl('vscode://file/tmp/notes.json'), undefined);
});

test('link lookup finds markdown links and bare URLs', () => {
  const text = 'See [docs](https://example.com/docs) and https://example.com/login.';
  assert.equal(linkHrefAt(text, text.indexOf('docs')), 'https://example.com/docs');
  assert.equal(linkHrefAt(text, text.indexOf('https://example.com/login')), 'https://example.com/login');
  assert.equal(linkHrefAt(text, 0), undefined);
});

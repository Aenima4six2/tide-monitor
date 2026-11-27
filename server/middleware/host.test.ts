import assert from 'node:assert/strict';
import test from 'node:test';
import { allowedHostnames } from './host.ts';

test('recognizes loopback, explicit bindings, and the configured public name', () => {
  const allows = allowedHostnames(['192.168.0.20', 'fd00::20'], 'https://tide.example.test');
  for (const host of [
    'localhost:8787',
    '127.0.0.1',
    '[::1]:8787',
    '192.168.0.20:8787',
    '[fd00::20]:8787',
    'TIDE.example.test',
  ]) {
    assert.equal(allows(host), true, host);
  }
});

test('rejects unknown or malformed authorities in password-free access', () => {
  const allows = allowedHostnames(['0.0.0.0', '::'], 'https://tide.example.test');
  for (const host of [
    undefined,
    'unconfigured.example.test',
    'other.tide.example.test',
    '0.0.0.0:8787',
    '[::]',
    'localhost/path',
    'localhost:65536',
    'localhost,tide.example.test',
  ]) {
    assert.equal(allows(host), false, host);
  }
});

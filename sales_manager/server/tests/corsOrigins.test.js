// utils/corsOrigins.js: CORS_ORIGINS parsing and the `cors` origin callback.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { buildCorsOptions, parseCorsOrigins } from '../utils/corsOrigins.js';

const silent = () => {
  const lines = [];
  return { lines, log: (m) => lines.push(['log', m]), warn: (m) => lines.push(['warn', m]) };
};
const ask = (options, origin) =>
  new Promise((resolve, reject) => {
    options.origin(origin, (error, allowed) => (error ? reject(error) : resolve(allowed)));
  });

describe('parseCorsOrigins', () => {
  test('unset, empty or "*" = every origin', () => {
    for (const raw of [undefined, null, '', '   ', '*']) {
      assert.deepEqual(parseCorsOrigins(raw), { any: true, origins: [], invalid: [] });
    }
  });

  test('list: trimmed, normalised to origins, duplicates dropped', () => {
    const out = parseCorsOrigins(' http://localhost:5174/ , http://192.168.1.20:5174,http://localhost:5174 ');
    assert.equal(out.any, false);
    assert.deepEqual(out.origins, ['http://localhost:5174', 'http://192.168.1.20:5174']);
    assert.deepEqual(out.invalid, []);
  });

  test('a "*" anywhere in the list = every origin', () => {
    assert.equal(parseCorsOrigins('http://localhost:5174,*').any, true);
  });

  test('invalid entries are reported, valid ones kept', () => {
    const out = parseCorsOrigins('localhost:5174,ftp://x.y,http://localhost:5173');
    assert.deepEqual(out.origins, ['http://localhost:5173']);
    assert.deepEqual(out.invalid, ['localhost:5174', 'ftp://x.y']);
    assert.equal(out.any, false);
  });

  test('only invalid entries = behaves as unset (no lock-out)', () => {
    const out = parseCorsOrigins('localhost:5174');
    assert.equal(out.any, true);
    assert.deepEqual(out.invalid, ['localhost:5174']);
  });
});

describe('buildCorsOptions', () => {
  test('unset -> origin "*" and extra options kept', () => {
    const logger = silent();
    const options = buildCorsOptions(undefined, { logger, methods: ['GET', 'PATCH'] });
    assert.equal(options.origin, '*');
    assert.deepEqual(options.methods, ['GET', 'PATCH']);
    assert.equal(logger.lines.filter(([kind]) => kind === 'warn').length, 0);
  });

  test('list -> listed origins and no-Origin requests allowed, others refused', async () => {
    const logger = silent();
    const options = buildCorsOptions('http://localhost:5174', { logger, label: 'sales API' });
    assert.equal(await ask(options, 'http://localhost:5174'), true);
    assert.equal(await ask(options, undefined), true);
    assert.equal(await ask(options, 'http://evil.example'), false);
  });

  test('a refused origin is logged once', async () => {
    const logger = silent();
    const options = buildCorsOptions('http://localhost:5174', { logger });
    await ask(options, 'http://evil.example');
    await ask(options, 'http://evil.example');
    const warnings = logger.lines.filter(([kind, m]) => kind === 'warn' && m.includes('evil.example'));
    assert.equal(warnings.length, 1);
  });

  test('invalid entries are logged as warnings', () => {
    const logger = silent();
    buildCorsOptions('localhost:5174,http://localhost:5173', { logger });
    assert.ok(logger.lines.some(([kind, m]) => kind === 'warn' && m.includes('"localhost:5174" ignored')));
  });
});

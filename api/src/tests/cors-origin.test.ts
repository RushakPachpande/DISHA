import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  collectAllowedOrigins,
  expandOriginVariants,
  isAllowedOrigin,
  isGlobalCorsEffective,
  toOrigin,
} from '../lib/cors-origin.js';

test('toOrigin strips path and default ports', () => {
  assert.equal(toOrigin('https://admin.example.com/path'), 'https://admin.example.com');
  assert.equal(toOrigin('http://localhost:5174/'), 'http://localhost:5174');
});

test('student and admin env URLs are allowed even when omitted from CORS_ORIGIN', () => {
  const allowed = collectAllowedOrigins({
    corsOrigin: 'https://student.example.com',
    studentAppUrl: 'https://pgdm.example.com',
    adminAppUrl: 'https://admin.pgdm.example.com',
    lanIps: [],
  });
  assert.ok(allowed.includes('https://student.example.com'));
  assert.ok(allowed.includes('https://pgdm.example.com'));
  assert.ok(allowed.includes('https://admin.pgdm.example.com'));
});

test('localhost env origins expand to loopback and every LAN IP', () => {
  const allowed = collectAllowedOrigins({
    corsOrigin: 'http://localhost:5173,http://localhost:5174',
    studentAppUrl: 'http://localhost:5173',
    adminAppUrl: 'http://localhost:5174',
    lanIps: ['192.168.1.42', '172.16.0.14'],
  });
  assert.ok(allowed.includes('http://127.0.0.1:5174'));
  assert.ok(allowed.includes('https://localhost:5173'));
  assert.ok(allowed.includes('https://192.168.1.42:5173'));
  assert.ok(allowed.includes('http://172.16.0.14:5174'));
});

test('production domains do not grow LAN or protocol variants', () => {
  const variants = expandOriginVariants('https://admin.pgdm.example.com', ['192.168.1.42']);
  assert.deepEqual(variants, ['https://admin.pgdm.example.com']);
});

test('ALLOW_GLOBAL_CORS is effective only outside production', () => {
  assert.equal(isGlobalCorsEffective(true, 'development'), true);
  assert.equal(isGlobalCorsEffective(true, undefined), true);
  assert.equal(isGlobalCorsEffective(true, 'production'), false);
  assert.equal(isGlobalCorsEffective(false, 'development'), false);
});

test('ALLOW_GLOBAL_CORS allows any Origin when effective', () => {
  const tunnel = 'https://random-name.trycloudflare.com';
  assert.equal(
    isAllowedOrigin(tunnel, { allowGlobalCors: true, nodeEnv: 'development' }),
    true,
  );
  assert.equal(
    isAllowedOrigin(tunnel, { allowGlobalCors: true, nodeEnv: 'production' }),
    false,
  );
  assert.equal(
    isAllowedOrigin(tunnel, { allowGlobalCors: false, nodeEnv: 'development' }),
    false,
  );
});

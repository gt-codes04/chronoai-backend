import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { auth, buildTestApp, TOKEN_B, USER_A, USER_B } from './helpers/fakes';

describe('GET /api/v1/health', () => {
  it('is public and reports ok', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('ok');
  });

  it('sets security headers', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/v1/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('authentication middleware', () => {
  it('rejects requests without a token', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/v1/events');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects a malformed Authorization header', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/v1/events').set('Authorization', 'Token abc');
    expect(res.status).toBe(401);
  });

  it('rejects an invalid token', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/v1/events').set('Authorization', 'Bearer not-a-real-token');
    expect(res.status).toBe(401);
    expect(res.body.error.message).toMatch(/invalid or expired/i);
  });

  it('GET /me returns the signed-in user', async () => {
    const { app } = buildTestApp();
    const a = await request(app).get('/api/v1/me').set(auth());
    const b = await request(app).get('/api/v1/me').set(auth(TOKEN_B));
    expect(a.body.data).toEqual(USER_A);
    expect(b.body.data).toEqual(USER_B);
  });

  it('protects the AI endpoint too', async () => {
    const { app } = buildTestApp();
    const res = await request(app).post('/api/v1/ai/parse-event').send({ text: 'Lunch tomorrow at 1 PM' });
    expect(res.status).toBe(401);
  });
});

describe('unknown routes', () => {
  it('return a JSON 404', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/v1/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { auth, buildTestApp } from './helpers/fakes';

const BODY = {
  date: '2026-12-03',
  timezone: 'Asia/Kolkata',
  events: [{ title: 'Team sync', start: '15:00', end: '15:30', allDay: false, category: 'work' }],
};

describe('POST /api/v1/ai/daily-summary', () => {
  it('returns a short plan and drops priorities that are not real events', async () => {
    const { app, summarizer } = buildTestApp();
    const res = await request(app).post('/api/v1/ai/daily-summary').set(auth()).send(BODY);
    expect(res.status).toBe(200);
    expect(res.body.data.headline).toMatch(/meeting/);
    expect(res.body.data.priorities).toEqual([{ title: 'Team sync', why: 'starts at 3 PM' }]);
    expect(summarizer.calls[0]).toEqual({ events: 1, nowLocal: '2026-12-03 00:34' });
  });

  it('needs a login', async () => {
    const { app } = buildTestApp();
    const res = await request(app).post('/api/v1/ai/daily-summary').send(BODY);
    expect(res.status).toBe(401);
  });

  it('rejects bad input', async () => {
    const { app } = buildTestApp();
    const res = await request(app)
      .post('/api/v1/ai/daily-summary')
      .set(auth())
      .send({ ...BODY, events: [{ title: 'x', start: '25:00', end: null, allDay: false, category: 'work' }] });
    expect(res.status).toBe(400);
  });

  it('returns 502 when the AI answer has the wrong shape', async () => {
    const { app, summarizer } = buildTestApp();
    summarizer.next = { headline: 42 };
    const res = await request(app).post('/api/v1/ai/daily-summary').set(auth()).send(BODY);
    expect(res.status).toBe(502);
  });
});

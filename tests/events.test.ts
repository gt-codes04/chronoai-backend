import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { auth, buildTestApp, TOKEN_B } from './helpers/fakes';

const validEvent = {
  title: 'Project meeting',
  startsAt: '2026-12-04T15:00:00+05:30',
  endsAt: '2026-12-04T16:00:00+05:30',
  category: 'work',
  attendees: ['Rahul'],
};

describe('POST /api/v1/events', () => {
  it('creates an event, stores times in UTC and fills defaults', async () => {
    const { app } = buildTestApp();
    const res = await request(app).post('/api/v1/events').set(auth()).send(validEvent);
    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`/api/v1/events/${res.body.data.id}`);
    expect(res.body.data).toMatchObject({
      title: 'Project meeting',
      startsAt: '2026-12-04T09:30:00.000Z',
      endsAt: '2026-12-04T10:30:00.000Z',
      timezone: 'Asia/Kolkata', // server default
      description: '',
      allDay: false,
      recurrenceRule: null,
    });
  });

  it('rejects a missing title with field details', async () => {
    const { app } = buildTestApp();
    const res = await request(app).post('/api/v1/events').set(auth()).send({ ...validEvent, title: '  ' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].path).toBe('title');
  });

  it('rejects an end time before the start time', async () => {
    const { app } = buildTestApp();
    const res = await request(app)
      .post('/api/v1/events')
      .set(auth())
      .send({ ...validEvent, endsAt: '2026-12-04T14:00:00+05:30' });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toContainEqual({ path: 'endsAt', message: 'endsAt must be after startsAt' });
  });

  it.each([
    ['a date without an offset', { startsAt: '2026-12-04 15:00' }],
    ['an unknown time zone', { timezone: 'Mars/Olympus' }],
    ['a bad colour', { color: 'blue' }],
    ['a bad repeat rule', { recurrenceRule: 'every monday' }],
    ['an unknown field', { startAt: '2026-12-04T15:00:00Z' }],
    ['a bad category', { category: 'party' }],
  ])('rejects %s', async (_name, change) => {
    const { app } = buildTestApp();
    const res = await request(app).post('/api/v1/events').set(auth()).send({ ...validEvent, ...change });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('accepts a weekly recurring event', async () => {
    const { app } = buildTestApp();
    const res = await request(app)
      .post('/api/v1/events')
      .set(auth())
      .send({ ...validEvent, recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO,WE' });
    expect(res.status).toBe(201);
    expect(res.body.data.recurrenceRule).toBe('FREQ=WEEKLY;BYDAY=MO,WE');
  });

  it('returns 400 for invalid JSON', async () => {
    const { app } = buildTestApp();
    const res = await request(app)
      .post('/api/v1/events')
      .set(auth())
      .set('Content-Type', 'application/json')
      .send('{"title": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });
});

describe('GET /api/v1/events', () => {
  async function seed() {
    const ctx = buildTestApp();
    const make = (title: string, startsAt: string, endsAt: string, extra = {}) =>
      request(ctx.app).post('/api/v1/events').set(auth()).send({ title, startsAt, endsAt, ...extra });
    await make('December 1', '2026-12-01T10:00:00Z', '2026-12-01T11:00:00Z');
    await make('December 10', '2026-12-10T10:00:00Z', '2026-12-10T11:00:00Z', { category: 'work' });
    await make('January 5', '2027-01-05T10:00:00Z', '2027-01-05T11:00:00Z');
    await make('Weekly standup', '2026-11-02T04:00:00Z', '2026-11-02T04:15:00Z', { recurrenceRule: 'FREQ=WEEKLY' });
    return ctx;
  }

  it('lists only events in the requested range (plus repeating ones), sorted', async () => {
    const { app } = await seed();
    const res = await request(app)
      .get('/api/v1/events')
      .query({ from: '2026-12-01T00:00:00Z', to: '2026-12-31T23:59:59Z' })
      .set(auth());
    expect(res.status).toBe(200);
    expect(res.body.data.map((e: { title: string }) => e.title)).toEqual(['Weekly standup', 'December 1', 'December 10']);
    expect(res.body.meta).toEqual({ total: 3, limit: 50, offset: 0 });
  });

  it('filters by category and paginates', async () => {
    const { app } = await seed();
    const work = await request(app).get('/api/v1/events').query({ category: 'work' }).set(auth());
    expect(work.body.data).toHaveLength(1);
    const page = await request(app).get('/api/v1/events').query({ limit: 2, offset: 1 }).set(auth());
    expect(page.body.data).toHaveLength(2);
    expect(page.body.meta.total).toBe(4);
  });

  it('rejects "from" after "to" and out-of-range limits', async () => {
    const { app } = buildTestApp();
    const a = await request(app)
      .get('/api/v1/events')
      .query({ from: '2026-12-31T00:00:00Z', to: '2026-12-01T00:00:00Z' })
      .set(auth());
    const b = await request(app).get('/api/v1/events').query({ limit: 1000 }).set(auth());
    expect(a.status).toBe(400);
    expect(b.status).toBe(400);
  });

  it('never shows one user another user\'s events', async () => {
    const { app } = await seed();
    const res = await request(app).get('/api/v1/events').set(auth(TOKEN_B));
    expect(res.body.data).toEqual([]);
  });
});

describe('GET / PATCH / DELETE /api/v1/events/:id', () => {
  async function created() {
    const ctx = buildTestApp();
    const res = await request(ctx.app).post('/api/v1/events').set(auth()).send(validEvent);
    return { ...ctx, id: res.body.data.id as string };
  }

  it('gets an event by id', async () => {
    const { app, id } = await created();
    const res = await request(app).get(`/api/v1/events/${id}`).set(auth());
    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(id);
  });

  it('returns 400 for an id that is not a UUID', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/api/v1/events/123').set(auth());
    expect(res.status).toBe(400);
  });

  it('returns 404 for another user\'s event (no leaking that it exists)', async () => {
    const { app, id } = await created();
    const get = await request(app).get(`/api/v1/events/${id}`).set(auth(TOKEN_B));
    const patch = await request(app).patch(`/api/v1/events/${id}`).set(auth(TOKEN_B)).send({ title: 'Hacked' });
    const del = await request(app).delete(`/api/v1/events/${id}`).set(auth(TOKEN_B));
    expect([get.status, patch.status, del.status]).toEqual([404, 404, 404]);
  });

  it('updates only the fields sent', async () => {
    const { app, id } = await created();
    const res = await request(app).patch(`/api/v1/events/${id}`).set(auth()).send({ title: 'Renamed', location: 'Room 4' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ title: 'Renamed', location: 'Room 4', startsAt: '2026-12-04T09:30:00.000Z' });
  });

  it('rejects a patch that would put the end before the start', async () => {
    const { app, id } = await created();
    const res = await request(app)
      .patch(`/api/v1/events/${id}`)
      .set(auth())
      .send({ startsAt: '2026-12-04T17:00:00+05:30' }); // stored end is 16:00
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('endsAt');
  });

  it('rejects an empty patch', async () => {
    const { app, id } = await created();
    const res = await request(app).patch(`/api/v1/events/${id}`).set(auth()).send({});
    expect(res.status).toBe(400);
  });

  it('deletes an event, then it is gone', async () => {
    const { app, id } = await created();
    const del = await request(app).delete(`/api/v1/events/${id}`).set(auth());
    const again = await request(app).get(`/api/v1/events/${id}`).set(auth());
    expect(del.status).toBe(204);
    expect(again.status).toBe(404);
  });
});

import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { auth, buildTestApp, rahulMeetingDraft } from './helpers/fakes';

const TEXT = 'Schedule a meeting with Rahul tomorrow at 3 PM for one hour';

describe('POST /api/v1/ai/parse-event', () => {
  it('turns a complete request into a draft that needs confirmation', async () => {
    const { app, extractor } = buildTestApp();
    extractor.next = rahulMeetingDraft();

    const res = await request(app).post('/api/v1/ai/parse-event').set(auth()).send({ text: TEXT });

    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.status).toBe('needs_confirmation');
    expect(data.draft).toMatchObject({
      title: 'Meeting with Rahul',
      date: '2026-12-04',
      startTime: '15:00',
      endTime: '16:00',
      startsAt: '2026-12-04T09:30:00.000Z', // 3 PM in India
      endsAt: '2026-12-04T10:30:00.000Z',
      attendees: ['Rahul'],
      timezone: 'Asia/Kolkata',
    });
    expect(data.eventPayload).toMatchObject({ title: 'Meeting with Rahul', startsAt: '2026-12-04T09:30:00.000Z' });
    expect(data.confirm).toEqual({ method: 'POST', path: '/api/v1/events' });
  });

  it('gives Claude the user\'s current local time and time zone', async () => {
    const { app, extractor } = buildTestApp();
    extractor.next = rahulMeetingDraft();
    await request(app).post('/api/v1/ai/parse-event').set(auth()).send({ text: TEXT, timezone: 'Asia/Kolkata' });
    expect(extractor.calls[0]).toEqual({ text: TEXT, nowLocal: '2026-12-03 00:34', timezone: 'Asia/Kolkata' });
  });

  it('never saves anything by itself; saving happens only after confirmation', async () => {
    const { app, extractor, repo } = buildTestApp();
    extractor.next = rahulMeetingDraft();

    const parsed = await request(app).post('/api/v1/ai/parse-event').set(auth()).send({ text: TEXT });
    expect(repo.events).toHaveLength(0);

    // The user taps "Confirm": the app sends the payload to the normal create endpoint.
    const saved = await request(app).post('/api/v1/events').set(auth()).send(parsed.body.data.eventPayload);
    expect(saved.status).toBe(201);
    expect(repo.events).toHaveLength(1);
    expect(repo.events[0].title).toBe('Meeting with Rahul');
  });

  it('asks for missing information instead of guessing', async () => {
    const { app, extractor } = buildTestApp();
    extractor.next = rahulMeetingDraft({ start_time: null, duration_minutes: null });

    const res = await request(app).post('/api/v1/ai/parse-event').set(auth()).send({ text: 'Meeting with Rahul tomorrow' });

    expect(res.body.data.status).toBe('needs_more_info');
    expect(res.body.data.missingFields).toEqual(['startTime']);
    expect(res.body.data.questions).toContain('What time does it start?');
    expect(res.body.data.eventPayload).toBeNull();
  });

  it('assumes one hour when no end or duration is given, and says so', async () => {
    const { app, extractor } = buildTestApp();
    extractor.next = rahulMeetingDraft({ duration_minutes: null });
    const res = await request(app).post('/api/v1/ai/parse-event').set(auth()).send({ text: 'Meeting with Rahul tomorrow 3pm' });
    expect(res.body.data.draft.endTime).toBe('16:00');
    expect(res.body.data.assumptions).toContain('No end time or duration was given, so it is set to 1 hour.');
  });

  it('flags impossible values from the AI instead of saving them', async () => {
    const { app, extractor } = buildTestApp();
    extractor.next = rahulMeetingDraft({ date: '2026-02-30', start_time: '25:00' });
    const res = await request(app).post('/api/v1/ai/parse-event').set(auth()).send({ text: TEXT });
    expect(res.body.data.status).toBe('needs_more_info');
    expect(res.body.data.missingFields).toEqual(['date', 'startTime']);
    expect(res.body.data.warnings.join(' ')).toMatch(/not a valid date/);
  });

  it('warns about times in the past', async () => {
    const { app, extractor } = buildTestApp();
    extractor.next = rahulMeetingDraft({ date: '2026-11-01' });
    const res = await request(app).post('/api/v1/ai/parse-event').set(auth()).send({ text: TEXT });
    expect(res.body.data.warnings).toContain('This time is in the past.');
  });

  it('returns 422 when the text is not a scheduling request', async () => {
    const { app, extractor } = buildTestApp();
    extractor.next = null; // Claude answered in text and did not call the tool
    const res = await request(app).post('/api/v1/ai/parse-event').set(auth()).send({ text: 'What is the capital of France?' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('NOT_A_SCHEDULING_REQUEST');
  });

  it('returns 502 when the AI answer has the wrong shape', async () => {
    const { app, extractor } = buildTestApp();
    extractor.next = { title: 'Oops' };
    const res = await request(app).post('/api/v1/ai/parse-event').set(auth()).send({ text: TEXT });
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('AI_INVALID_RESPONSE');
  });

  it.each([
    ['empty text', { text: '' }],
    ['text over 500 characters', { text: 'a'.repeat(501) }],
    ['an unknown field', { text: TEXT, model: 'something' }],
  ])('rejects %s', async (_name, body) => {
    const { app } = buildTestApp();
    const res = await request(app).post('/api/v1/ai/parse-event').set(auth()).send(body);
    expect(res.status).toBe(400);
  });

  it('rejects an invalid time zone', async () => {
    const { app, extractor } = buildTestApp();
    extractor.next = rahulMeetingDraft();
    const res = await request(app).post('/api/v1/ai/parse-event').set(auth()).send({ text: TEXT, timezone: 'Nowhere/City' });
    expect(res.status).toBe(400);
    expect(extractor.calls).toHaveLength(0); // no AI call wasted
  });
});

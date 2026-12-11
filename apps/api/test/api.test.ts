import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers.js';

let t: Awaited<ReturnType<typeof createTestApp>>;

beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

const newTour = (startDate: string, endDate: string, extra: object = {}) => ({
  clientName: 'Smith family',
  pax: 4,
  startDate,
  endDate,
  ...extra,
});

describe('auth', () => {
  it('rejects requests without a session', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/v1/tours' });
    expect(res.statusCode).toBe(401);
  });

  it('rejects a wrong password', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'admin@test.local', password: 'nope' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('returns the signed-in user', async () => {
    const res = await t.call('GET', '/auth/me');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ email: 'admin@test.local', role: 'admin' });
  });
});

describe('tour lifecycle with overlap alerts', () => {
  let firstId: string;

  it('creates a minimal tour with a reference', async () => {
    const res = await t.call('POST', '/tours', newTour('2027-01-10', '2027-01-15'));
    expect(res.statusCode).toBe(201);
    const tour = res.json();
    expect(tour.reference).toMatch(/^BLT-2027-\d{4}$/);
    expect(tour.status).toBe('draft');
    firstId = tour.id;
  });

  it('validates dates', async () => {
    const res = await t.call('POST', '/tours', newTour('2027-01-10', '2027-01-05'));
    expect(res.statusCode).toBe(400);
    const bad = await t.call('POST', '/tours', newTour('2027-02-30', '2027-03-01'));
    expect(bad.statusCode).toBe(400);
  });

  it('warns on an overlapping tour and saves it with an override', async () => {
    const clash = await t.call('POST', '/tours', newTour('2027-01-14', '2027-01-20'));
    expect(clash.statusCode).toBe(409);
    expect(clash.json()).toMatchObject({
      error: 'SCHEDULE_CONFLICT',
      conflicts: [{ code: 'TOUR_OVERLAP', relatedTourId: firstId }],
    });

    const forced = await t.call('POST', '/tours', newTour('2027-01-14', '2027-01-20', { override: { reason: 'Second guide hired' } }));
    expect(forced.statusCode).toBe(201);

    const detail = (await t.call('GET', `/tours/${forced.json().id}`)).json();
    expect(detail.overrides).toHaveLength(1);
    expect(detail.overrides[0]).toMatchObject({ reason: 'Second guide hired', userName: 'Administrator' });
    expect(detail.conflicts[0].code).toBe('TOUR_OVERLAP');
  });

  it('does not ask again for an already overridden conflict', async () => {
    const list = (await t.call('GET', '/tours?from=2027-01-14&to=2027-01-20')).json();
    const second = list.data.find((x: { id: string }) => x.id !== firstId);
    const res = await t.call('PATCH', `/tours/${second.id}`, { notes: 'Vegetarian meals' });
    expect(res.statusCode).toBe(200);
  });

  it('builds a plan and catches overlapping stays', async () => {
    const stay = await t.call('POST', `/tours/${firstId}/items`, {
      kind: 'stay',
      title: 'Jetwing Lighthouse',
      location: 'Galle',
      startsAt: '2027-01-10T14:00',
      endsAt: '2027-01-12T11:00',
    });
    expect(stay.statusCode).toBe(201);
    expect(stay.json().startsAt).toBe('2027-01-10T14:00');

    const safari = await t.call('POST', `/tours/${firstId}/items`, {
      kind: 'activity',
      title: 'Yala safari',
      startsAt: '2027-01-11T05:30',
      endsAt: '2027-01-11T10:00',
    });
    expect(safari.statusCode).toBe(201);

    const second = await t.call('POST', `/tours/${firstId}/items`, {
      kind: 'stay',
      title: 'Another hotel',
      startsAt: '2027-01-11T14:00',
      endsAt: '2027-01-13T11:00',
    });
    expect(second.statusCode).toBe(409);
    expect(second.json().conflicts[0]).toMatchObject({ code: 'STAY_OVERLAP', relatedItemId: stay.json().id });
  });

  it('counts plan entries in the tour list', async () => {
    const list = (await t.call('GET', '/tours?from=2027-01-10&to=2027-01-10')).json();
    expect(list.data.find((x: { id: string }) => x.id === firstId).itemCount).toBe(2);
  });

  it('warns when shortening the tour leaves plan entries outside it', async () => {
    const res = await t.call('PATCH', `/tours/${firstId}`, { endDate: '2027-01-10' });
    expect(res.statusCode).toBe(409);
    const codes = res.json().conflicts.map((c: { code: string }) => c.code);
    expect(codes).toContain('OUTSIDE_TOUR_DATES');
  });

  it('cancelling a tour clears its overlaps', async () => {
    const res = await t.call('PATCH', `/tours/${firstId}`, { status: 'cancelled' });
    expect(res.statusCode).toBe(200);
    const all = (await t.call('GET', '/conflicts?from=2027-01-01&to=2027-01-31')).json();
    expect(all.conflicts).toEqual([]);
  });
});

describe('resources and double booking', () => {
  it('warns when a driver is booked on two tours at once', async () => {
    const driver = (await t.call('POST', '/resources', { name: 'Sunil', type: 'driver', phone: '+94 77 123 4567' })).json();
    const a = (await t.call('POST', '/tours', newTour('2027-03-01', '2027-03-05'))).json();
    const b = (await t.call('POST', '/tours', newTour('2027-03-04', '2027-03-08', { override: { reason: 'Different groups' } }))).json();

    expect((await t.call('POST', `/tours/${a.id}/assignments`, { resourceId: driver.id })).statusCode).toBe(201);
    const clash = await t.call('POST', `/tours/${b.id}/assignments`, { resourceId: driver.id });
    expect(clash.statusCode).toBe(409);
    expect(clash.json().conflicts[0]).toMatchObject({ code: 'RESOURCE_DOUBLE_BOOKED', relatedTourId: a.id });

    const partial = await t.call('POST', `/tours/${b.id}/assignments`, {
      resourceId: driver.id,
      startDate: '2027-03-06',
      endDate: '2027-03-08',
    });
    expect(partial.statusCode).toBe(201);
    expect(partial.json()).toMatchObject({ resourceName: 'Sunil', startDate: '2027-03-06' });
  });
});

describe('schedule feed and API keys', () => {
  it('serves the schedule to another app with a read-only key', async () => {
    const created = await t.call('POST', '/api-keys', { name: 'Website', scopes: ['read'] });
    expect(created.statusCode).toBe(201);
    const key = created.json().key as string;
    expect(key.startsWith('blt_')).toBe(true);

    const auth = { authorization: `Bearer ${key}` };
    const feed = await t.app.inject({ method: 'GET', url: '/api/v1/schedule?from=2027-03-01&to=2027-03-31', headers: auth });
    expect(feed.statusCode).toBe(200);
    expect(feed.json().tours.length).toBeGreaterThanOrEqual(2);
    expect(feed.json().tours[0].assignments.length).toBeGreaterThanOrEqual(1);

    const write = await t.app.inject({ method: 'POST', url: '/api/v1/tours', headers: auth, payload: newTour('2027-05-01', '2027-05-02') });
    expect(write.statusCode).toBe(403);

    const admin = await t.app.inject({ method: 'GET', url: '/api/v1/users', headers: auth });
    expect(admin.statusCode).toBe(403);

    await t.call('DELETE', `/api-keys/${created.json().id}`);
    const revoked = await t.app.inject({ method: 'GET', url: '/api/v1/tours', headers: auth });
    expect(revoked.statusCode).toBe(401);
  });

  it('publishes OpenAPI docs', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/docs/json' });
    expect(res.statusCode).toBe(200);
    expect(Object.keys(res.json().paths)).toContain('/api/v1/tours/{id}/items');
  });
});

describe('users', () => {
  it('lets an admin add staff, and staff cannot manage users', async () => {
    const res = await t.call('POST', '/users', { email: 'Staff@Test.local', name: 'Nimal', password: 'Password1!' });
    expect(res.statusCode).toBe(201);
    expect(res.json().email).toBe('staff@test.local');

    const dup = await t.call('POST', '/users', { email: 'staff@test.local', name: 'Again', password: 'Password1!' });
    expect(dup.statusCode).toBe(409);

    const login = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'STAFF@test.local', password: 'Password1!' },
    });
    expect(login.statusCode).toBe(200);
    const cookie = (login.headers['set-cookie'] as string).split(';')[0]!;
    const denied = await t.app.inject({ method: 'GET', url: '/api/v1/users', headers: { cookie } });
    expect(denied.statusCode).toBe(403);
    const allowed = await t.app.inject({ method: 'GET', url: '/api/v1/tours', headers: { cookie } });
    expect(allowed.statusCode).toBe(200);
  });
});

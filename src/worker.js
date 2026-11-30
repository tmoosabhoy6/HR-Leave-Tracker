import ASSETS from './assets.gen.js';
import { mergePolicy, validateSubmission, validateDesk, validateClose, isISODate, LEAVE_TYPES, countDays, spanDays, todayIraq } from '../public/js/logic.js';

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const bad = (msg, status = 400) => json({ error: msg }, status);

async function getSetting(env, key) {
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first();
  return row ? JSON.parse(row.value) : null;
}
async function putSetting(env, key, value) {
  await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .bind(key, JSON.stringify(value))
    .run();
}
const getPolicy = async (env) => mergePolicy(await getSetting(env, 'policy'));

// ---------- helpers ----------
function newRef() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
}
async function body(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}
const clean = (s, max = 500) => (s == null ? null : String(s).trim().slice(0, max) || null);

const DESK_FIELDS = ['department', 'position', 'replacement_name', 'replacement_position', 'replacement_start', 'replacement_end'];
const deskValues = (b) => ({
  department: clean(b.department, 80),
  position: clean(b.position, 80),
  replacement_name: clean(b.replacement_name, 120),
  replacement_position: clean(b.replacement_position, 80),
  replacement_start: isISODate(b.replacement_start) ? b.replacement_start : null,
  replacement_end: isISODate(b.replacement_end) ? b.replacement_end : null,
});

async function insertRequest(env, { employeeId, type, start, end, reason, contact, status, source, desk = {} }) {
  for (let i = 0; i < 5; i++) {
    const ref = newRef();
    try {
      const decided = ['pending', 'signing'].includes(status) ? null : new Date().toISOString();
      const row = await env.DB.prepare(
        `INSERT INTO requests (ref, employee_id, type, start_date, end_date, reason, contact, status, source, decided_at, ${DESK_FIELDS.join(', ')})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${DESK_FIELDS.map(() => '?').join(', ')}) RETURNING *`
      )
        .bind(ref, employeeId, type, start, end, clean(reason, 1000), clean(contact, 60), status, source, decided, ...DESK_FIELDS.map((k) => desk[k] ?? null))
        .first();
      return row;
    } catch (e) {
      if (!String(e).includes('UNIQUE')) throw e;
    }
  }
  throw new Error('Could not create a reference');
}

// ---------- routes ----------
async function publicApi(request, env, path) {
  if (path === '/api/public/staff' && request.method === 'GET') {
    const { results } = await env.DB.prepare('SELECT id, name, department FROM employees WHERE active = 1 ORDER BY name COLLATE NOCASE').all();
    const policy = await getPolicy(env);
    return json({ staff: results.map((r) => ({ ...r, name: r.name.trim() })), countFridays: policy.countFridays });
  }
  if (path === '/api/public/requests' && request.method === 'POST') {
    const b = await body(request);
    if (b.website) return json({ ref: 'THANKS' }); // honeypot
    const policy = await getPolicy(env);
    const data = { employeeId: Number(b.employeeId), type: b.type, start: b.start, end: b.end, reason: b.reason, contact: b.contact };
    const errors = validateSubmission(data, policy);
    if (errors.length) return json({ error: errors[0], errors }, 400);
    const emp = await env.DB.prepare('SELECT id FROM employees WHERE id = ? AND active = 1').bind(data.employeeId).first();
    if (!emp) return bad('We could not find that name. Please choose it from the list.');
    const row = await insertRequest(env, { ...data, status: 'pending', source: 'form' });
    return json({ ref: row.ref, days: countDays(row.start_date, row.end_date, policy) }, 201);
  }
  const m = path.match(/^\/api\/public\/requests\/([A-Z0-9]{6})$/);
  if (m && request.method === 'GET') {
    const r = await env.DB.prepare(
      `SELECT r.ref, r.type, r.start_date, r.end_date, r.status, r.decision_note, r.submitted_at, e.name
       FROM requests r JOIN employees e ON e.id = r.employee_id WHERE r.ref = ?`
    )
      .bind(m[1])
      .first();
    if (!r) return bad('No request has that reference. Check the code and try again.', 404);
    return json({ request: { ...r, name: r.name.trim().split(/\s+/)[0] } });
  }
  return bad('Not found', 404);
}

// The desk (Musaid): enters requests brought in person, prints the slip, confirms signatures, closes out leave.
const SLIP_SELECT = `SELECT r.*, e.name, e.its_id FROM requests r JOIN employees e ON e.id = r.employee_id`;
async function deskApi(request, env, path) {
  const method = request.method;
  if (path === '/api/desk/data' && method === 'GET') {
    const [emps, reqs, policy] = await Promise.all([
      env.DB.prepare('SELECT id, name, its_id, department, active FROM employees ORDER BY name COLLATE NOCASE').all(),
      env.DB.prepare("SELECT * FROM requests WHERE source = 'desk' ORDER BY submitted_at DESC, id DESC").all(),
      getPolicy(env),
    ]);
    return json({ employees: emps.results, requests: reqs.results, policy, today: todayIraq() });
  }

  if (path === '/api/desk/requests' && method === 'POST') {
    const b = await body(request);
    const policy = await getPolicy(env);
    const data = { employeeId: Number(b.employeeId), type: b.type, start: b.start, end: b.end, reason: b.reason, contact: b.contact };
    const errors = [...validateSubmission(data, policy), ...validateDesk(b)];
    if (errors.length) return json({ error: errors[0], errors }, 400);
    const emp = await env.DB.prepare('SELECT id FROM employees WHERE id = ? AND active = 1').bind(data.employeeId).first();
    if (!emp) return bad('Choose the person from the list.');
    const row = await insertRequest(env, { ...data, status: 'signing', source: 'desk', desk: deskValues(b) });
    return json({ request: row }, 201);
  }

  const m = path.match(/^\/api\/desk\/requests\/(\d+)$/);
  if (m) {
    const id = Number(m[1]);
    const cur = await env.DB.prepare("SELECT * FROM requests WHERE id = ? AND source = 'desk'").bind(id).first();
    if (!cur) return bad('That request no longer exists.', 404);

    if (method === 'DELETE') {
      if (cur.status !== 'signing') return bad('Only slips that haven’t gone to HR can be deleted.');
      await env.DB.prepare('DELETE FROM requests WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
    if (method !== 'PATCH') return bad('Not found', 404);
    const b = await body(request);
    let row;
    if (b.action === 'edit') {
      if (cur.status !== 'signing') return bad('This request has already gone to HR, so it can’t be changed here.');
      const policy = await getPolicy(env);
      const data = { employeeId: Number(b.employeeId), type: b.type, start: b.start, end: b.end, reason: b.reason, contact: b.contact };
      const errors = [...validateSubmission(data, policy), ...validateDesk(b)];
      if (errors.length) return json({ error: errors[0], errors }, 400);
      const d = deskValues(b);
      row = await env.DB.prepare(
        `UPDATE requests SET employee_id = ?, type = ?, start_date = ?, end_date = ?, reason = ?, contact = ?, ${DESK_FIELDS.map((k) => `${k} = ?`).join(', ')} WHERE id = ? RETURNING *`
      )
        .bind(data.employeeId, data.type, data.start, data.end, clean(data.reason, 1000), clean(data.contact, 60), ...DESK_FIELDS.map((k) => d[k]), id)
        .first();
    } else if (b.action === 'confirm') {
      if (cur.status !== 'signing') return bad('This request has already gone to HR.');
      row = await env.DB.prepare("UPDATE requests SET status = 'pending', desk_confirmed_at = ? WHERE id = ? RETURNING *").bind(new Date().toISOString(), id).first();
    } else if (b.action === 'recall') {
      if (cur.status !== 'pending') return bad('HR has already decided on this request.');
      row = await env.DB.prepare("UPDATE requests SET status = 'signing', desk_confirmed_at = NULL WHERE id = ? RETURNING *").bind(id).first();
    } else if (b.action === 'close') {
      if (cur.status !== 'approved') return bad('Only approved leave can be closed out.');
      const errors = validateClose(b, todayIraq());
      if (errors.length) return bad(errors[0]);
      row = await env.DB.prepare("UPDATE requests SET status = 'closed', actual_start = ?, actual_return = ?, closing_note = ?, closed_at = ? WHERE id = ? RETURNING *")
        .bind(b.actual_start, b.actual_return, clean(b.closing_note, 500), new Date().toISOString(), id)
        .first();
    } else return bad('Unknown action.');
    return json({ request: row });
  }
  return bad('Not found', 404);
}

async function adminApi(request, env, path) {
  const method = request.method;

  if (path === '/api/data' && method === 'GET') {
    const [emps, reqs, policy] = await Promise.all([
      env.DB.prepare('SELECT * FROM employees ORDER BY name COLLATE NOCASE').all(),
      env.DB.prepare("SELECT * FROM requests WHERE status != 'signing' ORDER BY submitted_at DESC, id DESC").all(),
      getPolicy(env),
    ]);
    return json({ employees: emps.results, requests: reqs.results, policy, today: todayIraq() });
  }

  if (path === '/api/settings' && method === 'PUT') {
    const b = await body(request);
    const p = mergePolicy(b.policy);
    for (const g of ['iraqi', 'foreign']) {
      for (const k of ['monthly', 'annual']) {
        const n = Number(p[g][k]);
        if (!Number.isFinite(n) || n < 0 || n > 366) return bad('Allowances must be between 0 and 366 days.');
        p[g][k] = n;
      }
      p[g].sick = p[g].sick === null || p[g].sick === '' ? null : Math.max(0, Math.min(366, Number(p[g].sick) || 0));
    }
    p.annualMode = p.annualMode === 'accrual' ? 'accrual' : 'upfront';
    p.countFridays = !!p.countFridays;
    p.confirmed = true;
    await putSetting(env, 'policy', p);
    return json({ policy: p });
  }

  if (path === '/api/requests' && method === 'POST') {
    const b = await body(request);
    const policy = await getPolicy(env);
    const data = { employeeId: Number(b.employeeId), type: b.type, start: b.start, end: b.end, reason: b.reason };
    const errors = validateSubmission(data, policy);
    if (errors.length) return bad(errors[0]);
    const status = ['approved', 'pending'].includes(b.status) ? b.status : 'approved';
    const row = await insertRequest(env, { ...data, contact: null, status, source: 'admin' });
    return json({ request: row }, 201);
  }

  let m = path.match(/^\/api\/requests\/(\d+)$/);
  if (m && method === 'PATCH') {
    const b = await body(request);
    const id = Number(m[1]);
    const cur = await env.DB.prepare('SELECT * FROM requests WHERE id = ?').bind(id).first();
    if (!cur) return bad('That request no longer exists.', 404);
    const next = { ...cur };
    if (b.decision_note !== undefined) next.decision_note = clean(b.decision_note, 500);
    if (b.status !== undefined && b.status !== cur.status) {
      if (!['pending', 'approved', 'declined', 'cancelled', 'closed'].includes(b.status)) return bad('Unknown status.');
      if (b.status === 'declined' && !next.decision_note) return bad('Write the reason it isn’t approved. The desk and the staff member will see it.');
      if (b.status === 'closed') {
        if (cur.status !== 'approved') return bad('Only approved leave can be closed out.');
        const errors = validateClose(b, todayIraq());
        if (errors.length) return bad(errors[0]);
        next.actual_start = b.actual_start;
        next.actual_return = b.actual_return;
        next.closing_note = clean(b.closing_note, 500);
        next.closed_at = new Date().toISOString();
      } else {
        // Reopening or re-deciding clears any close-out.
        next.actual_start = next.actual_return = next.closing_note = next.closed_at = null;
        if (b.status !== 'approved' || cur.status !== 'closed') next.decided_at = b.status === 'pending' ? null : new Date().toISOString();
      }
      next.status = b.status;
    }
    if (b.start_date !== undefined || b.end_date !== undefined || b.type !== undefined) {
      next.start_date = b.start_date ?? cur.start_date;
      next.end_date = b.end_date ?? cur.end_date;
      next.type = b.type ?? cur.type;
      if (!isISODate(next.start_date) || !isISODate(next.end_date) || next.end_date < next.start_date) return bad('Check the dates.');
      if (!LEAVE_TYPES[next.type]) return bad('Unknown leave type.');
    }
    const row = await env.DB.prepare(
      `UPDATE requests SET status = ?, decided_at = ?, decision_note = ?, start_date = ?, end_date = ?, type = ?,
         actual_start = ?, actual_return = ?, closing_note = ?, closed_at = ? WHERE id = ? RETURNING *`
    )
      .bind(next.status, next.decided_at, next.decision_note, next.start_date, next.end_date, next.type, next.actual_start, next.actual_return, next.closing_note, next.closed_at, id)
      .first();
    return json({ request: row });
  }
  if (m && method === 'DELETE') {
    await env.DB.prepare('DELETE FROM requests WHERE id = ?').bind(Number(m[1])).run();
    return json({ ok: true });
  }

  if (path === '/api/employees' && method === 'POST') {
    const b = await body(request);
    const name = clean(b.name, 120);
    if (!name) return bad('Enter a name.');
    const row = await env.DB.prepare('INSERT INTO employees (name, its_id, department, currency, group_override) VALUES (?, ?, ?, ?, ?) RETURNING *')
      .bind(name, clean(b.its_id, 40), clean(b.department, 80), clean(b.currency, 10)?.toUpperCase() ?? null, ['iraqi', 'foreign'].includes(b.group_override) ? b.group_override : null)
      .first();
    return json({ employee: row }, 201);
  }
  m = path.match(/^\/api\/employees\/(\d+)$/);
  if (m && method === 'PATCH') {
    const b = await body(request);
    const id = Number(m[1]);
    const cur = await env.DB.prepare('SELECT * FROM employees WHERE id = ?').bind(id).first();
    if (!cur) return bad('That person no longer exists.', 404);
    const next = { ...cur };
    if ('name' in b) next.name = clean(b.name, 120) || cur.name;
    if ('its_id' in b) next.its_id = clean(b.its_id, 40);
    if ('department' in b) next.department = clean(b.department, 80);
    if ('currency' in b) next.currency = clean(b.currency, 10)?.toUpperCase() ?? null;
    if ('group_override' in b) next.group_override = ['iraqi', 'foreign'].includes(b.group_override) ? b.group_override : null;
    if ('active' in b) next.active = b.active ? 1 : 0;
    const row = await env.DB.prepare('UPDATE employees SET name = ?, its_id = ?, department = ?, currency = ?, group_override = ?, active = ? WHERE id = ? RETURNING *')
      .bind(next.name, next.its_id, next.department, next.currency, next.group_override, next.active, id)
      .first();
    return json({ employee: row });
  }

  if (path === '/api/export.csv' && method === 'GET') {
    const policy = await getPolicy(env);
    const { results } = await env.DB.prepare(
      `SELECT r.*, e.name, e.its_id, e.department AS emp_department, e.currency, e.group_override
       FROM requests r JOIN employees e ON e.id = r.employee_id WHERE r.status != 'signing' ORDER BY r.start_date`
    ).all();
    const esc = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const head = ['Reference', 'Name', 'ITS ID', 'Department', 'Position', 'Group', 'Leave type', 'From', 'To', 'Days', 'Status', 'Entered by', 'Submitted', 'Decided', 'Reason', 'Note', 'Replacement', 'Replacement position', 'Replacement from', 'Replacement to', 'Signatures confirmed', 'Actually left', 'Back at work', 'Actual days', 'Closed'];
    const SOURCE = { admin: 'Admin', form: 'Form', desk: 'Desk' };
    const lines = results.map((r) =>
      [r.ref, r.name.trim(), r.its_id, r.department || r.emp_department, r.position, r.group_override || (String(r.currency).toUpperCase() === 'IQD' ? 'iraqi' : 'foreign'), LEAVE_TYPES[r.type].label, r.start_date, r.end_date, countDays(r.start_date, r.end_date, policy), r.status, SOURCE[r.source], r.submitted_at, r.decided_at, r.reason, r.decision_note,
        r.replacement_name, r.replacement_position, r.replacement_start, r.replacement_end, r.desk_confirmed_at, r.actual_start, r.actual_return, r.status === 'closed' ? spanDays(r, policy) : '', r.closed_at]
        .map(esc)
        .join(',')
    );
    return new Response('﻿' + [head.join(','), ...lines].join('\n'), {
      headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="leave-records-${todayIraq()}.csv"` },
    });
  }

  return bad('Not found', 404);
}

const PAGE_ALIASES = { '/': '/index.html', '/apply': '/apply.html', '/apply/': '/apply.html', '/desk': '/desk.html', '/desk/': '/desk.html' };
function serveAsset(path) {
  const file = ASSETS[PAGE_ALIASES[path] || path];
  if (!file) {
    const nf = ASSETS['/404.html'];
    return new Response(nf.body, { status: 404, headers: { 'content-type': nf.type } });
  }
  const isHtml = file.type.startsWith('text/html');
  return new Response(file.body, {
    headers: {
      'content-type': file.type,
      'cache-control': isHtml ? 'no-cache' : 'public, max-age=300',
      'x-content-type-options': 'nosniff',
      ...(isHtml ? { 'referrer-policy': 'same-origin', 'x-frame-options': 'DENY' } : {}),
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    try {
      if (path.startsWith('/api/public/')) return await publicApi(request, env, path);
      if (path.startsWith('/api/desk/')) return await deskApi(request, env, path);
      const sm = path.match(/^\/api\/slip\/(\d+)$/);
      if (sm && request.method === 'GET') {
        const row = await env.DB.prepare(`${SLIP_SELECT} WHERE r.id = ?`).bind(Number(sm[1])).first();
        return row ? json({ request: row }) : bad('That request no longer exists.', 404);
      }
      if (path.startsWith('/api/')) return await adminApi(request, env, path);
    } catch (e) {
      console.error(e);
      return bad('Something went wrong on the server. Try again in a moment.', 500);
    }
    return serveAsset(path);
  },
};

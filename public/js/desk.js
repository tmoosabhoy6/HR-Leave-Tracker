// The request desk (Musaid). Staff come in person; the desk fills in the request, prints the slip for the
// three signatures, then sends it to HR once it's signed. After HR approves, the desk closes the leave out
// with the actual dates when the person is back.
import { html, render, useState, useEffect, useMemo } from '/vendor/preact-htm.js';
import { LEAVE_TYPES, MONTHS, countDays, prettyDate, prettyRange, plural, iraqDateOf, span, spanDays, addDays } from '/js/logic.js';
import { api, Icon, TypeLabel, StatusChip, firstLast, useToast, CloseDialog, ClosedBlock } from '/js/ui.js';

// ---------------------------------------------------------------- routing
function useRoute() {
  const get = () => (location.hash.replace(/^#\/?/, '') || '').split('/');
  const [route, setRoute] = useState(get);
  useEffect(() => {
    const on = () => {
      setRoute(get());
      scrollTo(0, 0);
    };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}
const go = (path) => (location.hash = '#/' + path);

const STAGES = [
  ['signing', 'To sign', 'Slips printed and out for signatures. Send each one to HR once all three have signed.'],
  ['pending', 'With HR', 'Signed and sent. Waiting for HR to approve.'],
  ['approved', 'Approved', 'Approved by HR. The leave stays open until you close it out with the actual dates.'],
  ['declined', 'Not approved', 'HR didn’t approve these. Their reason is on each request.'],
  ['closed', 'Closed', 'Back at work, with the actual dates recorded.'],
];
const stageOf = (r) => (r.status === 'cancelled' ? 'declined' : r.status);

// ---------------------------------------------------------------- app
function App() {
  const [data, setData] = useState(null);
  const [toast, showToast] = useToast();
  const [closing, setClosing] = useState(null);
  const route = useRoute();

  const load = async () => {
    try {
      setData(await api('/api/desk/data'));
    } catch (e) {
      showToast(e.message);
    }
  };
  useEffect(() => {
    load();
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 60000);
    addEventListener('focus', load);
    return () => {
      clearInterval(t);
      removeEventListener('focus', load);
    };
  }, []);

  // The slip page works on its own (HR can open it too), so it doesn't wait for the desk data.
  if (route[0] === 'slip') return html`<${SlipPage} id=${Number(route[1])} autoPrint=${route[2] === 'print'} />`;
  if (!data) return html`<p class="boot">Loading…</p>`;

  const byId = Object.fromEntries(data.employees.map((e) => [e.id, e]));
  const ctx = {
    ...data,
    byId,
    toast: showToast,
    reload: load,
    close: setClosing,
    update: (row) => setData((d) => ({ ...d, requests: d.requests.some((r) => r.id === row.id) ? d.requests.map((r) => (r.id === row.id ? row : r)) : [row, ...d.requests] })),
    remove: (id) => setData((d) => ({ ...d, requests: d.requests.filter((r) => r.id !== id) })),
  };
  const editing = route[0] === 'edit' ? data.requests.find((r) => r.id === Number(route[1])) : null;

  return html`<div class="shell desk">
    <header class="topbar">
      <a class="brand" href="#/"><img src="/icon.svg" alt="" width="26" height="26" /><span class="serif">Request desk</span></a>
      <span class="topbar-gap"></span>
      ${route[0] !== 'new' && html`<a class="btn small primary" href="#/new"><${Icon} name="plus" /><span>New request</span></a>`}
    </header>
    <main class="main">
      ${route[0] === 'new' && html`<${DeskForm} ctx=${ctx} key="new" />`}
      ${route[0] === 'edit' && (editing ? html`<${DeskForm} ctx=${ctx} request=${editing} key=${editing.id} />` : html`<div class="page"><p>That request isn’t here any more. <a href="#/">Back to the desk</a></p></div>`)}
      ${!['new', 'edit'].includes(route[0]) && html`<${DeskList} ctx=${ctx} stage=${STAGES.some(([k]) => k === route[0]) ? route[0] : null} />`}
    </main>
    ${closing && html`<${CloseDialog} request=${closing} name=${byId[closing.employee_id]?.name || ''} today=${data.today} policy=${data.policy} onClose=${() => setClosing(null)}
      onSave=${async (f) => {
        const { request } = await api(`/api/desk/requests/${closing.id}`, { method: 'PATCH', body: { action: 'close', ...f } });
        ctx.update(request);
        showToast('Leave closed out');
      }} />`}
    ${toast && html`<div class="toast" role="status">${toast}</div>`}
  </div>`;
}

// ---------------------------------------------------------------- list
function DeskList({ ctx, stage }) {
  const { requests, byId } = ctx;
  const [q, setQ] = useState('');
  const counts = useMemo(() => {
    const c = {};
    for (const r of requests) c[stageOf(r)] = (c[stageOf(r)] || 0) + 1;
    return c;
  }, [requests]);
  // Open on the first stage that needs something from the desk.
  const active = stage || (counts.signing ? 'signing' : counts.approved ? 'approved' : counts.pending ? 'pending' : 'signing');
  const list = useMemo(() => {
    let l = requests.filter((r) => stageOf(r) === active);
    if (q.trim()) {
      const s = q.trim().toLowerCase();
      l = l.filter((r) => (byId[r.employee_id]?.name || '').toLowerCase().includes(s) || (r.replacement_name || '').toLowerCase().includes(s) || r.ref.toLowerCase() === s);
    }
    if (active === 'approved') l = [...l].sort((a, b) => (a.end_date < b.end_date ? -1 : 1));
    return l;
  }, [requests, active, q, byId]);
  const [, , blurb] = STAGES.find(([k]) => k === active);

  return html`<div class="page desk-page">
    <div class="page-head">
      <div>
        <h1 class="serif page-title">Leave requests</h1>
        <p class="muted">Requests taken in person. Fill one in, print the slip, collect the three signatures, then send it to HR.</p>
      </div>
    </div>
    <nav class="stage-tabs" aria-label="Stages">
      ${STAGES.map(([k, label]) => html`<a href="#/${k}" class="stage-tab ${k}" aria-current=${active === k ? 'page' : undefined}>${label}${counts[k] ? html`<b class="num">${counts[k]}</b>` : ''}</a>`)}
    </nav>
    <div class="filters">
      <p class="muted stage-blurb">${blurb}</p>
      <label class="search"><${Icon} name="search" /><span class="visually-hidden">Search</span><input class="input" type="search" placeholder="Search by name or reference" value=${q} onInput=${(e) => setQ(e.target.value)} /></label>
    </div>
    ${list.length === 0
      ? html`<div class="empty panel">
          ${active === 'signing'
            ? html`<p class="serif">No slips out for signatures.</p><p class="muted">When someone comes in for leave, start a new request.</p><p><a class="btn primary" href="#/new"><${Icon} name="plus" />New request</a></p>`
            : html`<p class="muted">${q ? 'Nothing matches.' : 'Nothing here right now.'}</p>`}
        </div>`
      : html`<ul class="desk-cards" role="list">${list.map((r) => html`<li key=${r.id}><${DeskCard} ctx=${ctx} r=${r} /></li>`)}</ul>`}
  </div>`;
}

// What to tell the person about HR's decision.
function messageFor(r, name) {
  const first = name.trim().split(/\s+/)[0];
  const dates = prettyRange(r.start_date, r.end_date);
  const check = `${location.origin}/apply?ref=${r.ref}`;
  if (r.status === 'approved') return `Salaam ${first}, your leave for ${dates} is approved by HR.${r.decision_note ? ` Note: ${r.decision_note}` : ''} Please come to the desk when you're back so we can close it. Ref ${r.ref}.`;
  if (r.status === 'declined') return `Salaam ${first}, your leave request for ${dates} was not approved by HR. Reason: ${r.decision_note || 'please ask at the desk'}. Ref ${r.ref}.`;
  if (r.status === 'cancelled') return `Salaam ${first}, your leave for ${dates} was cancelled by HR.${r.decision_note ? ` Reason: ${r.decision_note}` : ''} Ref ${r.ref}.`;
  return `Salaam ${first}, your leave request for ${dates} is with HR. You can check it here: ${check}`;
}
// wa.me needs the number in international form. Iraqi numbers are often written 07xx…
function waLink(phone, text) {
  let d = String(phone || '').replace(/[^\d+]/g, '');
  if (!d) return null;
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = '964' + d.slice(1);
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}

function DeskCard({ ctx, r }) {
  const { byId, policy, today } = ctx;
  const emp = byId[r.employee_id];
  const name = emp?.name || 'Unknown';
  const [busy, setBusy] = useState(false);
  const days = countDays(r.start_date, r.end_date, policy);

  const act = async (action, msg) => {
    setBusy(true);
    try {
      const { request } = await api(`/api/desk/requests/${r.id}`, { method: 'PATCH', body: { action } });
      ctx.update(request);
      ctx.toast(msg);
    } catch (e) {
      ctx.toast(e.message);
    }
    setBusy(false);
  };
  const del = async () => {
    if (!confirm(`Delete ${firstLast(name)}’s slip? Do this only if the request was dropped.`)) return;
    try {
      await api(`/api/desk/requests/${r.id}`, { method: 'DELETE' });
      ctx.remove(r.id);
      ctx.toast('Slip deleted');
    } catch (e) {
      ctx.toast(e.message);
    }
  };
  const tell = async () => {
    const text = messageFor(r, name);
    try {
      await navigator.clipboard.writeText(text);
      ctx.toast('Message copied');
    } catch {
      prompt('Copy this message', text);
    }
  };

  let timing = null;
  if (r.status === 'approved') {
    if (today < r.start_date) timing = html`<span class="timing">Leaves ${prettyDate(r.start_date)}</span>`;
    else if (today <= r.end_date) timing = html`<span class="timing on">On leave, due back ${prettyDate(addDays(r.end_date, 1))}</span>`;
    else timing = html`<span class="timing late">Was due back ${prettyDate(addDays(r.end_date, 1))}. Close it out when they’re back.</span>`;
  }
  const wa = ['approved', 'declined', 'cancelled'].includes(r.status) ? waLink(r.contact, messageFor(r, name)) : null;
  const sp = span(r);

  return html`<article class="desk-card panel ${r.status}">
    <header class="dc-head">
      <div>
        <h2 class="dc-name">${name}</h2>
        <p class="dc-sub">${[r.department, r.position].filter(Boolean).join(' · ')}</p>
      </div>
      <${StatusChip} status=${r.status} label=${r.status === 'pending' ? 'With HR' : r.status === 'signing' ? 'To sign' : undefined} />
    </header>
    <div class="dc-body">
      <p class="dc-dates"><${TypeLabel} type=${r.type} short /> <b class="num">${prettyRange(sp.start, sp.end)}</b> <span class="muted num">${plural(r.status === 'closed' ? spanDays(r, policy) : days, 'day')}</span></p>
      ${r.replacement_name && html`<p class="dc-rep"><span class="muted">Replacement</span> <b>${r.replacement_name}</b>${r.replacement_position ? `, ${r.replacement_position}` : ''}${r.replacement_start && !(r.replacement_start === r.start_date && r.replacement_end === r.end_date) ? html` <span class="muted num">(${prettyRange(r.replacement_start, r.replacement_end)})</span>` : ''}</p>`}
      ${timing}
      ${r.status === 'pending' && html`<p class="hint">Sent to HR on ${prettyDate(iraqDateOf(r.desk_confirmed_at))}.</p>`}
      ${(r.status === 'declined' || r.status === 'cancelled') && html`<div class="hr-reason"><span>${r.status === 'cancelled' ? 'Cancelled by HR' : 'HR’s reason'}</span><p>${r.decision_note || 'No reason given.'}</p></div>`}
      ${r.status === 'approved' && r.decision_note && html`<p class="hint">Note from HR: “${r.decision_note}”</p>`}
      <${ClosedBlock} r=${r} policy=${policy} />
    </div>
    <footer class="dc-actions">
      <span class="muted num dc-ref">Ref ${r.ref}</span>
      <span class="dc-gap"></span>
      ${r.status === 'signing' && html`
        <button class="btn ghost small" onClick=${del}>Delete</button>
        <a class="btn small" href="#/edit/${r.id}"><${Icon} name="edit" />Edit</a>
        <a class="btn small" href="#/slip/${r.id}"><${Icon} name="print" />Print slip</a>
        <button class="btn small approve" disabled=${busy} onClick=${() => confirm('Have all three signed the slip (the employee, the replacement and the supervisor)? It goes to HR for approval.') && act('confirm', 'Sent to HR')}><${Icon} name="check" />Signed, send to HR</button>`}
      ${r.status === 'pending' && html`
        <a class="btn small" href="#/slip/${r.id}"><${Icon} name="print" />Slip</a>
        <button class="btn small" disabled=${busy} onClick=${() => act('recall', 'Taken back from HR')}><${Icon} name="undo" />Take back</button>`}
      ${['approved', 'declined', 'cancelled'].includes(r.status) && html`
        ${wa ? html`<a class="btn small" href=${wa} target="_blank" rel="noopener"><${Icon} name="chat" />WhatsApp them</a>` : ''}
        <button class="btn small" onClick=${tell}><${Icon} name="copy" />Copy message</button>`}
      ${r.status === 'approved' && html`<button class="btn small primary" onClick=${() => ctx.close(r)}><${Icon} name="home" />Back from leave</button>`}
      ${r.status === 'closed' && html`<a class="btn small ghost" href="#/slip/${r.id}"><${Icon} name="print" />Slip</a>`}
    </footer>
  </article>`;
}

// ---------------------------------------------------------------- new / edit request
function DeskForm({ ctx, request }) {
  const { employees, byId, policy, today } = ctx;
  const isEdit = !!request;
  const [f, setF] = useState(() =>
    request
      ? {
          employeeId: String(request.employee_id), department: request.department || '', position: request.position || '', type: request.type,
          start: request.start_date, end: request.end_date, reason: request.reason || '', contact: request.contact || '',
          replacement_name: request.replacement_name || '', replacement_position: request.replacement_position || '',
          replacement_start: request.replacement_start || request.start_date, replacement_end: request.replacement_end || request.end_date,
        }
      : { employeeId: '', department: '', position: '', type: 'monthly', start: today, end: today, reason: '', contact: '', replacement_name: '', replacement_position: '', replacement_start: today, replacement_end: today }
  );
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const active = employees.filter((e) => e.active);
  const grouped = useMemo(() => {
    const g = {};
    for (const e of active) (g[e.department || 'Other'] ||= []).push(e);
    return Object.entries(g).sort(([a], [b]) => a.localeCompare(b));
  }, [employees]);
  const depts = useMemo(() => [...new Set(employees.map((e) => e.department).filter(Boolean))].sort(), [employees]);

  const set = (k) => (e) => {
    const v = e.target.value;
    setF((p) => {
      const n = { ...p, [k]: v };
      if (k === 'employeeId') {
        const emp = byId[Number(v)];
        const prev = byId[Number(p.employeeId)];
        // Fill in what we know, without overwriting anything typed by hand.
        if (emp && (!p.department || p.department === (prev?.department || ''))) n.department = emp.department || '';
        if (emp && (!p.position || p.position === (prev?.its_id ? `ITS ${prev.its_id}` : ''))) n.position = emp.its_id ? `ITS ${emp.its_id}` : '';
      }
      if (k === 'start' && (!p.end || p.end < v)) n.end = v;
      // Replacement dates follow the leave dates until changed by hand.
      if ((k === 'start' || k === 'end') && p.replacement_start === p.start && p.replacement_end === p.end) {
        n.replacement_start = n.start;
        n.replacement_end = n.end;
      }
      if (k === 'replacement_start' && (!p.replacement_end || p.replacement_end < v)) n.replacement_end = v;
      return n;
    });
  };
  const emp = byId[Number(f.employeeId)];
  const days = f.start && f.end && f.end >= f.start ? countDays(f.start, f.end, policy) : 0;

  const save = async (e) => {
    e.preventDefault();
    setErr('');
    if (f.replacement_name.trim() && emp && f.replacement_name.trim().toLowerCase() === emp.name.trim().toLowerCase()) {
      setErr('The replacement has to be someone else.');
      return;
    }
    setBusy(true);
    try {
      const body = { ...f, employeeId: Number(f.employeeId) };
      const { request: row } = isEdit
        ? await api(`/api/desk/requests/${request.id}`, { method: 'PATCH', body: { action: 'edit', ...body } })
        : await api('/api/desk/requests', { method: 'POST', body });
      ctx.update(row);
      ctx.toast(isEdit ? 'Changes saved' : 'Request saved. Print the slip for signatures.');
      go(`slip/${row.id}${isEdit ? '' : '/print'}`);
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  };

  return html`<div class="page desk-form-page">
    <a class="back-link" href="#/"><${Icon} name="back" />Back to the desk</a>
    <div class="page-head"><div>
      <h1 class="serif page-title">${isEdit ? 'Edit request' : 'New leave request'}</h1>
      <p class="muted">Fill in everything on the slip. Only the three signatures are left blank for people to sign by hand.</p>
    </div></div>
    <form class="panel block-pad desk-form" onSubmit=${save}>
      <fieldset>
        <legend class="block-title">1. Employee leave details</legend>
        <div class="field"><label for="de">Employee name</label>
          <select id="de" class="input" value=${f.employeeId} onChange=${set('employeeId')} required>
            <option value="" disabled>Choose the person</option>
            ${grouped.map(([d, list]) => html`<optgroup label=${d}>${list.map((e) => html`<option value=${e.id}>${e.name}</option>`)}</optgroup>`)}
          </select>
          <span class="hint">Not on the list? HR adds people under People in the admin desk.</span></div>
        <div class="two">
          <div class="field"><label for="dd">Department</label><input id="dd" class="input" list="desk-depts" value=${f.department} onInput=${set('department')} required />
            <datalist id="desk-depts">${depts.map((d) => html`<option value=${d} />`)}</datalist></div>
          <div class="field"><label for="dp">Employee ID / position</label><input id="dp" class="input" value=${f.position} onInput=${set('position')} placeholder="For example, ITS 12345, cook" required /></div>
        </div>
        <div class="field"><span class="label">Type of leave</span>
          <div class="type-pick">${Object.keys(LEAVE_TYPES).map((t) => html`<label class="type-opt t-${t}"><input type="radio" name="dt" value=${t} checked=${f.type === t} onChange=${set('type')} /><span class="dot t-${t}"></span>${LEAVE_TYPES[t].label}</label>`)}</div></div>
        <div class="two">
          <div class="field"><label for="ds">Leave from</label><input id="ds" type="date" class="input" value=${f.start} onInput=${set('start')} required /></div>
          <div class="field"><label for="dt2">Leave to</label><input id="dt2" type="date" class="input" min=${f.start} value=${f.end} onInput=${set('end')} required /></div>
        </div>
        ${days > 0 && html`<p class="hint num">${plural(days, 'day')} of leave${!policy.countFridays ? ', Fridays not counted' : ''}.</p>`}
        <div class="field"><label for="dr">Reason for leave <span class="muted">(optional)</span></label><input id="dr" class="input" value=${f.reason} onInput=${set('reason')} /></div>
        <div class="field"><label for="dc">Their phone <span class="muted">(optional)</span></label><input id="dc" class="input" type="tel" inputmode="tel" value=${f.contact} onInput=${set('contact')} placeholder="07…" />
          <span class="hint">So you can WhatsApp them HR’s decision. Not printed on the slip.</span></div>
      </fieldset>

      <fieldset>
        <legend class="block-title">2. Replacement details</legend>
        <div class="two">
          <div class="field"><label for="rn">Person assigned as replacement</label><input id="rn" class="input" list="desk-staff" value=${f.replacement_name} onInput=${set('replacement_name')} required autocomplete="off" />
            <datalist id="desk-staff">${active.map((e) => html`<option value=${e.name.trim()} />`)}</datalist></div>
          <div class="field"><label for="rp">Position</label><input id="rp" class="input" value=${f.replacement_position} onInput=${set('replacement_position')} required /></div>
        </div>
        <div class="two">
          <div class="field"><label for="rs">Replacement from</label><input id="rs" type="date" class="input" value=${f.replacement_start} onInput=${set('replacement_start')} required /></div>
          <div class="field"><label for="re">Replacement to</label><input id="re" type="date" class="input" min=${f.replacement_start} value=${f.replacement_end} onInput=${set('replacement_end')} required /></div>
        </div>
      </fieldset>

      <fieldset class="sig-note">
        <legend class="block-title">3. Signatures</legend>
        <p class="muted">Left blank on the slip. The employee, the replacement and the supervisor sign it by hand. Bring the signed slip back here and press <b>Signed, send to HR</b>.</p>
      </fieldset>

      ${err && html`<p class="form-error" role="alert">${err}</p>`}
      <div class="dialog-actions">
        <a class="btn" href="#/">Cancel</a>
        <button class="btn primary" disabled=${busy}><${Icon} name="print" />${busy ? 'Saving…' : isEdit ? 'Save and view slip' : 'Save and print slip'}</button>
      </div>
    </form>
  </div>`;
}

// ---------------------------------------------------------------- the printed slip
const Line = ({ label, value, wide }) => html`<li class="sl-line ${wide ? 'wide' : ''}"><span class="sl-label">${label}:</span><span class="sl-val">${value || ''}</span></li>`;

function monthOf(r) {
  const a = r.start_date, b = r.end_date;
  const ma = MONTHS[Number(a.slice(5, 7)) - 1], mb = MONTHS[Number(b.slice(5, 7)) - 1];
  if (a.slice(0, 7) === b.slice(0, 7)) return `${ma} ${a.slice(0, 4)}`;
  return a.slice(0, 4) === b.slice(0, 4) ? `${ma} – ${mb} ${b.slice(0, 4)}` : `${ma} ${a.slice(0, 4)} – ${mb} ${b.slice(0, 4)}`;
}

export function Slip({ r, policy }) {
  const days = countDays(r.start_date, r.end_date, policy);
  return html`<article class="slip" aria-label="Leave and replacement slip">
    <header class="sl-head">
      <h1>FAIZ E HUSAINI – IRAQ</h1>
      <h2>Monthly Leave ${'&'} Replacement Form</h2>
    </header>
    <ul class="sl-list">
      <${Line} label="Date" value=${prettyDate(iraqDateOf(r.submitted_at))} />
      <${Line} label="Department" value=${r.department} />
      <${Line} label="Month" value=${monthOf(r)} />
    </ul>
    <hr />
    <h3>1. Employee Leave Details</h3>
    <ul class="sl-list">
      <${Line} label="Employee Name" value=${r.name?.trim()} wide />
      <${Line} label="Employee ID / Position" value=${r.position} wide />
      <${Line} label="Type of Leave" value=${LEAVE_TYPES[r.type].label} wide />
      <li class="sl-line split">
        <span class="sl-label">Leave Dates (${plural(days, 'Day')}): From</span><span class="sl-val">${prettyDate(r.start_date)}</span>
        <span class="sl-label">To</span><span class="sl-val">${prettyDate(r.end_date)}</span>
      </li>
      <${Line} label="Reason for Leave (Optional)" value=${r.reason} wide />
    </ul>
    <hr />
    <h3>2. Replacement Details</h3>
    <ul class="sl-list">
      <${Line} label="Person Assigned as Replacement" value=${r.replacement_name} wide />
      <${Line} label="Position" value=${r.replacement_position} wide />
      <li class="sl-line split">
        <span class="sl-label">Replacement Duration: From</span><span class="sl-val">${r.replacement_start ? prettyDate(r.replacement_start) : ''}</span>
        <span class="sl-label">To</span><span class="sl-val">${r.replacement_end ? prettyDate(r.replacement_end) : ''}</span>
      </li>
    </ul>
    <hr />
    <h3>3. Signatures</h3>
    <ul class="sl-list sigs">
      <${Line} label="Employee (Going on Leave) Signature" wide />
      <${Line} label="Replacement Employee Signature" wide />
      <${Line} label="Supervisor / Incharge Signature" wide />
    </ul>
    <hr />
    <div class="sl-notes">
      <p class="sl-notes-h">Notes:</p>
      <ul>
        <li>Har aadmi ko leave pe jaate waqt yeh form submit karna zaroori hai.</li>
        <li>Replacement ka naam clearly likhna hoga.</li>
      </ul>
    </div>
    <footer class="sl-foot"><span>Ref <b>${r.ref}</b></span><span>Return this slip to the desk once all three have signed.</span></footer>
  </article>`;
}

function SlipPage({ id, autoPrint }) {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    Promise.all([api(`/api/slip/${id}`), api('/api/desk/data').catch(() => null)])
      .then(([{ request }, d]) => setState({ r: request, policy: d?.policy || { countFridays: true } }))
      .catch((e) => setState({ error: e.message }));
  }, [id]);
  useEffect(() => {
    if (!state.r || !autoPrint) return;
    history.replaceState(null, '', `#/slip/${id}`);
    const t = setTimeout(() => print(), 400);
    return () => clearTimeout(t);
  }, [state.r]);
  const back = () => (history.length > 1 && document.referrer.includes(location.host) ? history.back() : go(''));

  if (state.loading) return html`<p class="boot">Loading the slip…</p>`;
  if (state.error) return html`<div class="page"><p>${state.error}</p><p><a href="#/">Back to the desk</a></p></div>`;
  const { r, policy } = state;
  return html`<div class="slip-page">
    <div class="slip-bar no-print">
      <a class="btn small ghost" href="#/" onClick=${(e) => { e.preventDefault(); back(); }}><${Icon} name="back" />Desk</a>
      <span class="slip-bar-title">${r.name?.trim()} <${StatusChip} status=${r.status} label=${r.status === 'pending' ? 'With HR' : r.status === 'signing' ? 'To sign' : undefined} /></span>
      <button class="btn small primary" onClick=${() => print()}><${Icon} name="print" />Print slip</button>
    </div>
    ${r.status === 'signing' && html`<p class="slip-tip no-print">After printing, get it signed by ${firstLast(r.name)}, ${r.replacement_name ? r.replacement_name.trim() : 'the replacement'} and the supervisor. Then press <b>Signed, send to HR</b> on the desk.</p>`}
    <div class="slip-sheet"><${Slip} r=${r} policy=${policy} /></div>
  </div>`;
}

render(html`<${App} />`, document.getElementById('app'));

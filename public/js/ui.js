// Pieces shared by the admin app (app.js) and the desk app (desk.js).
import { html, useState, useEffect, useRef, useCallback } from '/vendor/preact-htm.js';
import { LEAVE_TYPES, prettyDate, prettyRange, plural, countDays, addDays, span, iraqDateOf } from '/js/logic.js';

// ---------------------------------------------------------------- api
export async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'content-type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Something went wrong. Check your connection and try again.');
    err.status = res.status;
    throw err;
  }
  return data;
}

// ---------------------------------------------------------------- small pieces
const ICONS = {
  inbox: 'M3 13h5l1.5 3h5L16 13h5M5.5 5h13L21 13v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z',
  users: 'M16 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 17.5V19M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM20 19v-1.5a3.5 3.5 0 0 0-2.5-3.35M15.5 4.15a3.5 3.5 0 0 1 0 6.7',
  calendar: 'M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM4 10h16M8 3v4M16 3v4',
  settings: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  x: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  link: 'M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  print: 'M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2M7 14h10v6H7z',
  send: 'M4 12l16-8-6 16-2.5-6.5zM11.5 13.5L20 4',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  home: 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6',
  chat: 'M5 18.5V6a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H8z',
};
export const Icon = ({ name, label }) =>
  html`<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden=${label ? undefined : 'true'} role=${label ? 'img' : undefined} aria-label=${label}><path d=${ICONS[name]} /></svg>`;

export const TypeLabel = ({ type, short }) =>
  html`<span class="type-label"><span class="dot t-${type}"></span>${short ? LEAVE_TYPES[type].short : LEAVE_TYPES[type].label}</span>`;
export const STATUS_LABEL = { signing: 'At the desk', pending: 'Waiting', approved: 'Approved', declined: 'Not approved', cancelled: 'Cancelled', closed: 'Closed' };
export const StatusChip = ({ status, label }) => html`<span class="chip ${status}">${label || STATUS_LABEL[status]}</span>`;
export const firstLast = (name) => {
  const p = name.trim().split(/\s+/);
  return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : p[0];
};
export const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map((s) => s[0]).join('').toUpperCase();

let toastTimer;
export function useToast() {
  const [msg, setMsg] = useState(null);
  const show = useCallback((m) => {
    setMsg(m);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => setMsg(null), 2600);
  }, []);
  return [msg, show];
}

export function Dialog({ title, onClose, children, wide }) {
  const ref = useRef();
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    const onCancel = (e) => {
      e.preventDefault();
      onClose();
    };
    d.addEventListener('cancel', onCancel);
    return () => d.removeEventListener('cancel', onCancel);
  }, []);
  return html`<dialog ref=${ref} class="dialog ${wide ? 'wide' : ''}" onClick=${(e) => e.target === ref.current && onClose()}>
    <div class="dialog-inner">
      <header class="dialog-head">
        <h2 class="serif">${title}</h2>
        <button class="btn ghost small icon-only" onClick=${onClose} aria-label="Close"><${Icon} name="x" /></button>
      </header>
      ${children}
    </div>
  </dialog>`;
}

// ---------------------------------------------------------------- request details shared by both desks
export function ReplacementBlock({ r }) {
  if (!r.replacement_name) return null;
  const sameDates = r.replacement_start === r.start_date && r.replacement_end === r.end_date;
  return html`<dl class="detail-list">
    <div><dt>Replacement</dt><dd><b>${r.replacement_name}</b>${r.replacement_position ? html`<span class="muted">, ${r.replacement_position}</span>` : ''}</dd></div>
    ${r.replacement_start && html`<div><dt>Covering</dt><dd class="num">${prettyRange(r.replacement_start, r.replacement_end)}${sameDates ? html` <span class="muted">(same as the leave)</span>` : ''}</dd></div>`}
    ${(r.department || r.position) && html`<div><dt>On the slip</dt><dd>${[r.department, r.position].filter(Boolean).join(' · ')}</dd></div>`}
    ${r.desk_confirmed_at && html`<div><dt>Signatures</dt><dd><span class="signed"><${Icon} name="check" />All three signed</span> <span class="muted">confirmed by the desk on ${prettyDate(iraqDateOf(r.desk_confirmed_at))}</span></dd></div>`}
  </dl>`;
}

export function ClosedBlock({ r, policy }) {
  if (r.status !== 'closed') return null;
  const s = span(r);
  const planned = countDays(r.start_date, r.end_date, policy);
  const actual = countDays(s.start, s.end, policy);
  const diff = actual - planned;
  return html`<div class="closed-block">
    <p class="closed-head"><${Icon} name="home" />Back at work since <b>${prettyDate(r.actual_return)}</b></p>
    <dl class="detail-list">
      <div><dt>Planned</dt><dd class="num">${prettyRange(r.start_date, r.end_date)} <span class="muted">(${plural(planned, 'day')})</span></dd></div>
      <div><dt>Actual</dt><dd class="num">${prettyRange(s.start, s.end)} <span class="muted">(${plural(actual, 'day')})</span>
        ${diff !== 0 && html` <span class="chip ${diff > 0 ? 'declined' : 'approved'}">${diff > 0 ? `${plural(diff, 'day')} longer` : `${plural(-diff, 'day')} shorter`}</span>`}</dd></div>
      ${r.closing_note && html`<div><dt>Note</dt><dd>${r.closing_note}</dd></div>`}
    </dl>
  </div>`;
}

// Close out approved leave once the person is back: the day they actually left and the day they came back.
export function CloseDialog({ request: r, name, today, policy, onClose, onSave }) {
  const [f, setF] = useState({ actual_start: r.start_date, actual_return: addDays(r.end_date, 1) <= today ? addDays(r.end_date, 1) : today, closing_note: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const valid = f.actual_start && f.actual_return && f.actual_return > f.actual_start;
  const actualDays = valid ? countDays(f.actual_start, addDays(f.actual_return, -1), policy) : 0;
  const planned = countDays(r.start_date, r.end_date, policy);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await onSave(f);
      onClose();
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  };
  return html`<${Dialog} title="Close out leave" onClose=${onClose}>
    <form class="form-grid" onSubmit=${save}>
      <p class="muted">${name} was approved for <b class="num">${prettyRange(r.start_date, r.end_date)}</b> (${plural(planned, 'day')}). Enter what actually happened. The actual dates are what count against their allowance.</p>
      <div class="two">
        <div class="field"><label for="ca">Left on</label><input id="ca" type="date" class="input" max=${today} value=${f.actual_start} onInput=${set('actual_start')} required /><span class="hint">Their first day off</span></div>
        <div class="field"><label for="cb">Back at work on</label><input id="cb" type="date" class="input" min=${f.actual_start} max=${today} value=${f.actual_return} onInput=${set('actual_return')} required /><span class="hint">Their first day back</span></div>
      </div>
      ${valid && html`<p class="close-sum num">${plural(actualDays, 'day')} of leave${actualDays !== planned ? html`, <b>${actualDays > planned ? `${actualDays - planned} more` : `${planned - actualDays} fewer`}</b> than approved` : ', as approved'}.</p>`}
      <div class="field"><label for="cn">Note (optional)</label><input id="cn" class="input" placeholder="For example, came back a day late because of travel" value=${f.closing_note} onInput=${set('closing_note')} /></div>
      ${err && html`<p class="form-error" role="alert">${err}</p>`}
      <div class="dialog-actions"><button type="button" class="btn" onClick=${onClose}>Cancel</button><button class="btn primary" disabled=${busy || !valid}>Close out leave</button></div>
    </form>
  </${Dialog}>`;
}

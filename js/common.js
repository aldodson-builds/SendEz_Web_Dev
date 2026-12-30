import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

export const $ = (id) => document.getElementById(id);

// Read before the Supabase client clears it from the address bar.
const linkFailed = new URLSearchParams(location.hash.slice(1)).has('error_description');

export const db = SUPABASE_URL
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
    : null;

export const STAFF_ROLES = {
    exec_admin: { title: 'Executive Command Admin', badge: 'EXEC COMMAND ADMIN', css: 'role-exec', hub: 'Global HQ (Georgetown & US Entity)' },
    us_procurement: { title: 'US B2B Procurement Specialist', badge: 'US B2B DESK', css: 'role-us', hub: 'United States Purchasing Entity' },
    gy_customs: { title: 'Guyana Customs & Logistics Manager', badge: 'GY CUSTOMS DESK', css: 'role-gy', hub: '288 Middle Street, Georgetown' },
};

// --- Safe HTML: every ${value} is escaped unless it came from html`` itself. ---
class Html extends String {}
const escape = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const put = (v) => (v instanceof Html ? v : Array.isArray(v) ? v.map(put).join('') : escape(v));
export const html = (parts, ...values) =>
    new Html(parts.reduce((out, part, i) => out + put(values[i - 1]) + part));

export const options = (list, selected) =>
    list.map((v) => html`<option value="${v}" ${v === selected ? 'selected' : ''}>${v}</option>`);

export const emptyRow = (cols, text) =>
    html`<tr><td colspan="${cols}" style="color:var(--zinc-500);">${text}</td></tr>`;

export function auditRows(log) {
    if (!log.length) return emptyRow(4, 'No activity recorded yet.');
    return log.map((l) => html`
        <tr>
            <td class="mono" style="font-size:0.75rem; color:var(--zinc-500);">${formatTime(l.at)}</td>
            <td><strong>${l.actor_email || 'System'}</strong></td>
            <td><span style="font-size:0.76rem; font-weight:700; color:var(--gold-dark);">${STAFF_ROLES[l.actor_role]?.title || (l.actor_role === 'partner' ? 'Partner' : '')}</span></td>
            <td>${l.action}</td>
        </tr>`);
}

const GUYANA = { timeZone: 'America/Guyana' };
export const formatTime = (t) =>
    new Date(t).toLocaleString('en-US', { ...GUYANA, month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
export const formatDate = (t) => new Date(t).toLocaleDateString('en-CA', GUYANA);

let toastTimer;
export function toast(message) {
    $('toast-text').textContent = message;
    $('toast-msg').classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast-msg').classList.remove('show'), 4500);
}

// --- Database helpers ---
export async function must(query) {
    const { data, error } = await query;
    if (error) throw error;
    return data;
}

const DENIED = '42501';
export function explain(error) {
    if (error.code === DENIED) return 'Your role does not allow that.';
    return error.message || 'Something went wrong. Please try again.';
}

// Updates that the access rules filter out return no rows and no error, so check.
export async function update(table, id, values) {
    const rows = await must(db.from(table).update(values).eq('id', id).select('id'));
    if (!rows.length) throw { code: DENIED };
}

// --- Buttons and forms: data-act="name" data-arg="value" calls actions.name(value, element). ---
export function wire(actions, forms) {
    const guard = async (fn, control) => {
        if (control) control.disabled = true;
        try {
            await fn();
        } catch (error) {
            console.error(error);
            toast(explain(error));
        } finally {
            if (control) control.disabled = false;
        }
    };
    const listen = (event, attr) => document.addEventListener(event, (e) => {
        const el = e.target.closest(`[data-${attr}]`);
        if (!el) return;
        const fn = actions[el.dataset[attr]];
        guard(() => fn(el.dataset.arg, el), event === 'click' && el.tagName === 'BUTTON' ? el : null);
    });
    listen('click', 'act');
    listen('change', 'change');
    listen('input', 'input');
    for (const [id, fn] of Object.entries(forms)) {
        $(id).addEventListener('submit', (e) => {
            e.preventDefault();
            guard(() => fn(e.target), e.submitter);
        });
    }
}

// --- Signing in: we email a link and a 6-digit code; either one works. ---
export async function sendCode(email, application) {
    if (!db) throw new Error('Sign-in is not switched on yet. Please check back soon.');
    await must(db.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: location.origin + location.pathname, data: application && { application } },
    }));
}

export async function verifyCode(email, token) {
    await must(db.auth.verifyOtp({ email, token: token.replace(/\s/g, ''), type: 'email' }));
}

export async function signOut() {
    await db.auth.signOut({ scope: 'local' });
    location.reload();
}

// Who is signed in? Returns null, or { user, profile } where profile may be null.
export async function loadAccount() {
    if (!db) return null;
    const { data: { session } } = await db.auth.getSession();
    if (!session) return null;
    const user = session.user;
    const find = () => must(db.from('profiles').select('*').eq('id', user.id).maybeSingle());
    let profile = await find();
    if (!profile) {
        await must(db.rpc('claim_staff_profile'));
        profile = await find();
    }
    return { user, profile };
}

// Shared by both sign-in screens. onDone runs once the code is accepted.
let pendingEmail = '';
export function askForCode(email) {
    pendingEmail = email;
    $('code-email').textContent = email;
    $('email-form').style.display = 'none';
    $('code-form').style.display = '';
    $('signin-code').value = '';
    $('signin-code').focus();
}
export function askForEmail() {
    $('email-form').style.display = '';
    $('code-form').style.display = 'none';
}
export const signInForms = (onDone) => ({
    'email-form': async () => {
        const email = $('signin-email').value.trim().toLowerCase();
        await sendCode(email);
        askForCode(email);
    },
    'code-form': async () => {
        await verifyCode(pendingEmail, $('signin-code').value);
        await onDone();
    },
});

// Runs first on each page.
export async function start(show) {
    if (!db) return toast('Sign-in is not switched on yet. Please check back soon.');
    if (linkFailed) toast('That sign-in link has expired or was already used. Please request a new one.');
    try {
        await show();
    } catch (error) {
        console.error(error);
        toast(explain(error));
    }
}

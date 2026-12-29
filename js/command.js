import {
    $, db, html, options, emptyRow, auditRows, STAFF_ROLES, formatTime, toast, must, update, wire,
    signOut, loadAccount, askForEmail, signInForms, start,
} from './common.js';

let me = null;
let data = {};
let frequency = 'Weekly FCL / LCL';
let inspected = null;

const can = (...roles) => roles.includes(me.profile.role);
const find = (table, id) => data[table].find((row) => row.id === id);
const clientOf = (r) => r.client_name || data.partners.find((p) => p.id === r.partner_id)?.company || '';

async function enter() {
    me = await loadAccount();
    if (!me) return;
    if (!me.profile || me.profile.role === 'partner') {
        $('email-form').style.display = $('code-form').style.display = 'none';
        $('no-access').style.display = '';
        $('no-access-email').textContent = me.user.email;
        return;
    }
    const role = STAFF_ROLES[me.profile.role];
    $('ws-role-badge').className = `role-badge ${role.css}`;
    $('ws-role-badge').textContent = role.badge;
    $('ws-staff-name').textContent = role.title;
    $('ws-staff-id').textContent = me.user.email;
    $('ws-header-sub').textContent = role.hub;
    document.querySelectorAll('[data-needs]').forEach((el) => {
        el.style.display = can(...el.dataset.needs.split(' ')) ? '' : 'none';
    });
    await refresh();
    $('staff-gate').style.display = 'none';
    $('command-workspace').style.display = 'flex';
}

async function refresh() {
    const list = (table, column = 'created_at', ascending = false) =>
        must(db.from(table).select('*').order(column, { ascending }));
    const admin = can('exec_admin');
    const [pipelines, projects, requests, partners, documents, inquiries, audit, staff, invites] = await Promise.all([
        list('pipelines', 'created_at', true), list('projects'), list('requests'), list('partners'), list('documents'), list('inquiries'),
        must(db.from('audit_log').select('*').order('at', { ascending: false }).limit(100)),
        admin ? must(db.from('profiles').select('*').neq('role', 'partner').order('email')) : [],
        admin ? must(db.from('staff_invites').select('*').order('email')) : [],
    ]);
    data = { pipelines, projects, requests, partners, documents, inquiries, audit, staff, invites };
    draw();
}

const picker = (action, row, list, allowed) => (allowed
    ? html`<select class="status-select" aria-label="Status" data-change="${action}" data-arg="${row.id}">${options(list, row.status)}</select>`
    : html`<span class="cat-pill">${row.status}</span>`);

function draw() {
    const { pipelines, projects, requests, partners, documents, inquiries, audit, staff, invites } = data;
    const pending = partners.filter((p) => p.status === 'pending').length;
    $('kpi-pipelines').textContent = pipelines.length;
    $('kpi-projects').textContent = projects.length;
    $('kpi-leads').textContent = requests.length;
    $('kpi-vault').textContent = documents.length;
    $('nav-access').lastChild.textContent = ` Partners & Staff${pending ? ` (${pending} new)` : ''}`;

    $('overview-pipelines-body').innerHTML = html`${pipelines.slice(0, 5).map((p) => html`
        <tr>
            <td><strong>${p.origin}</strong></td>
            <td>${p.frequency}</td>
            <td class="mono">${p.lead_time}</td>
            <td><span class="${p.status === 'Operational' ? 'dot-live' : 'dot-warn'}"></span>${p.status}</td>
        </tr>`)}`;
    $('overview-leads-body').innerHTML = html`${requests.length ? requests.slice(0, 5).map((r) => html`
        <tr>
            <td class="mono" style="font-weight:700;">${r.ref}</td>
            <td><strong>${clientOf(r)}</strong><br><span style="font-size:0.74rem; color:var(--zinc-500);">${r.specs.slice(0, 60)}</span></td>
            <td><span class="cat-pill">${r.status}</span></td>
        </tr>`) : emptyRow(3, 'No leads yet.')}`;

    $('pipelines-table-body').innerHTML = html`${pipelines.map((p) => html`
        <tr>
            <td><strong>${p.origin}</strong></td>
            <td>${p.cargo}</td>
            <td>${p.frequency}</td>
            <td class="mono">${p.lead_time}</td>
            <td>${picker('setPipeline', p, ['Operational', 'Allocation Open', 'Port Delay'], can('exec_admin'))}</td>
            <td>${can('exec_admin') ? html`<button type="button" class="btn btn-danger-ghost" data-act="removePipeline" data-arg="${p.id}">Remove</button>` : ''}</td>
        </tr>`)}`;

    $('innovation-cards-grid').innerHTML = projects.length ? html`${projects.map((p) => html`
        <div class="inno-card">
            <div>
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.65rem;">
                    <span class="cat-pill">${p.category}</span>
                    <span class="mono" style="font-size:0.74rem; color:var(--zinc-500);">${p.ref}</span>
                </div>
                <h4 style="font-size:1.02rem; font-weight:800; margin-bottom:0.25rem;">${p.name}</h4>
                <div style="font-size:0.8rem; font-weight:700; color:var(--gold-dark); margin-bottom:0.5rem;">Client: ${p.client}</div>
                <p style="font-size:0.8rem; color:var(--zinc-600);">Milestone: ${p.milestone}</p>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; padding-top:0.75rem; border-top:1px solid var(--zinc-200);">
                ${picker('setProject', p, ['Planning', 'In Transit', 'Clearing', 'Deployed'], can('exec_admin', 'gy_customs'))}
                <button type="button" class="btn btn-dark" style="padding:0.38rem 0.7rem; font-size:0.74rem;" data-act="roadmap" data-arg="${p.id}">Checklist</button>
            </div>
        </div>`)}` : '<p style="color:var(--zinc-500); font-size:0.88rem;">No projects yet.</p>';

    $('procurement-table-body').innerHTML = html`${requests.length ? requests.map((r) => html`
        <tr>
            <td class="mono" style="font-weight:700;">${r.ref}</td>
            <td><strong>${clientOf(r)}</strong></td>
            <td><strong>${r.pillar}</strong><br><span style="font-size:0.74rem; color:var(--zinc-500);">${r.manufacturer}</span></td>
            <td>${r.specs}</td>
            <td>${picker('setLead', r, ['New Lead', 'Sourcing', 'Quoted', 'Ordered', 'Fulfilled', 'Closed'], can('exec_admin', 'us_procurement'))}</td>
            <td><button type="button" class="btn btn-outline-light" style="padding:0.35rem 0.7rem; font-size:0.74rem;" data-act="inspect" data-arg="${r.id}">Inspect</button></td>
        </tr>`) : emptyRow(6, 'No leads yet.')}`;
    drawInspector();

    $('inquiries-table-body').innerHTML = html`${inquiries.length ? inquiries.map((q) => html`
        <tr>
            <td class="mono" style="font-size:0.75rem;">${formatTime(q.created_at)}</td>
            <td><strong>${q.company}</strong><br>${q.name}<br><a href="mailto:${q.email}">${q.email}</a></td>
            <td>${q.division}</td>
            <td>${q.notes}</td>
        </tr>`) : emptyRow(4, 'No enquiries yet.')}`;
    $('cmd-audit-body').innerHTML = html`${auditRows(audit)}`;

    const small = 'padding:0.35rem 0.7rem; font-size:0.74rem;';
    $('partners-table-body').innerHTML = html`${partners.length ? partners.map((p) => html`
        <tr>
            <td><strong>${p.company}</strong><br><span class="mono" style="font-size:0.74rem; color:var(--zinc-500);">${p.code} ${p.tin ? `• TIN ${p.tin}` : ''}</span></td>
            <td>${p.contact_name}<br>${p.email}<br>${p.phone}</td>
            <td>${p.industry}<br><span style="font-size:0.74rem; color:var(--zinc-500);">${p.focus}</span></td>
            <td><span class="cat-pill">${p.status}</span></td>
            <td style="white-space:nowrap;">
                ${p.status !== 'approved' ? html`<button type="button" class="btn btn-gold" style="${small}" data-act="approve" data-arg="${p.id}">Approve</button>` : ''}
                ${p.status !== 'declined' ? html`<button type="button" class="btn btn-danger-ghost" data-act="decline" data-arg="${p.id}">${p.status === 'approved' ? 'Close Access' : 'Decline'}</button>` : ''}
            </td>
        </tr>`) : emptyRow(5, 'No partners yet.')}`;
    $('staff-role').innerHTML = html`${Object.entries(STAFF_ROLES).map(([key, r]) => html`<option value="${key}" ${key === 'gy_customs' ? 'selected' : ''}>${r.title}</option>`)}`;
    $('staff-table-body').innerHTML = html`${[...staff, ...invites].map((s) => html`
        <tr>
            <td><strong>${s.email}</strong></td>
            <td>${STAFF_ROLES[s.role].title}</td>
            <td><span class="cat-pill">${s.id ? 'Active' : 'Not signed in yet'}</span></td>
            <td>${s.id === me.user.id ? 'You' : html`<button type="button" class="btn btn-danger-ghost" data-act="removeStaff" data-arg="${s.email}">Remove</button>`}</td>
        </tr>`)}`;
}

function drawInspector() {
    const r = find('requests', inspected) || data.requests[0];
    inspected = r?.id || null;
    $('lead-inspector-box').style.display = r ? '' : 'none';
    if (!r) return;
    $('insp-id').textContent = `INSPECTING LEAD: ${r.ref} • ${r.status.toUpperCase()}`;
    $('insp-title').textContent = `${clientOf(r)}: ${r.manufacturer}`;
    $('insp-details').innerHTML = html`${[['Division', r.pillar], ['Urgency', r.urgency], ['Target', r.target_date || 'Not given'], ['Specifications', r.specs]].map(([label, value]) => html`
        <div style="background:var(--zinc-900); padding:0.75rem; border-radius:6px; border:1px solid var(--zinc-800);">
            <div style="font-size:0.68rem; color:var(--zinc-400); text-transform:uppercase;">${label}</div>
            <div style="font-weight:700; font-size:0.85rem;">${value}</div>
        </div>`)}`;
}

function output(id, title, items) {
    $(id).classList.add('visible');
    $(id).innerHTML = html`
        <div style="font-size:0.78rem; font-weight:800; color:var(--gold-light); margin-bottom:6px;">${title}</div>
        <ul style="padding-left:1.25rem; font-size:0.83rem; line-height:1.6;">${items.map((i) => html`<li>${i}</li>`)}</ul>`;
}

const openModal = (id) => $(id).classList.add('open');
const closeModal = (id) => $(id).classList.remove('open');

function tab(name) {
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.arg === name));
    document.querySelectorAll('.tab-section').forEach((s) => s.classList.toggle('active', s.id === `cmd-tab-${name}`));
}

async function change(table, id, values, message) {
    try {
        await update(table, id, values);
        toast(message);
    } finally {
        await refresh();
    }
}

const add = (table, modal, read, message) => async (form) => {
    await must(db.from(table).insert(read()));
    form.reset();
    closeModal(modal);
    await refresh();
    toast(message);
};
const text = (id) => $(id).value.trim();

wire({
    signOut, tab, openModal, closeModal,
    useOtherEmail: askForEmail,
    pickFrequency(_, el) {
        frequency = el.dataset.freq;
        document.querySelectorAll('.freq-btn').forEach((b) => b.classList.toggle('active', b === el));
    },
    inspect(id) { inspected = id; drawInspector(); $('sourcing-ai-output').classList.remove('visible'); },
    setPipeline: (id, el) => change('pipelines', id, { status: el.value }, 'Corridor updated.'),
    setProject: (id, el) => change('projects', id, { status: el.value }, 'Project updated.'),
    setLead: (id, el) => change('requests', id, { status: el.value }, 'Lead updated.'),
    approve: (id) => change('partners', id, { status: 'approved' }, 'Partner approved. They can now sign in to the portal.'),
    decline: (id) => change('partners', id, { status: 'declined' }, 'Partner access closed.'),
    async removePipeline(id, el) {
        if (!confirmed(el)) return;
        await must(db.from('pipelines').delete().eq('id', id));
        await refresh();
        toast('Corridor removed.');
    },
    async removeStaff(email, el) {
        if (!confirmed(el)) return;
        await must(db.from('profiles').delete().eq('email', email).neq('role', 'partner'));
        await must(db.from('staff_invites').delete().eq('email', email));
        await refresh();
        toast('Staff access removed.');
    },
    summary() {
        const count = (table, status) => data[table].filter((r) => r.status === status).length;
        output('network-ai-output', 'Where things stand', [
            `${count('pipelines', 'Operational')} of ${data.pipelines.length} corridors operational, ${count('pipelines', 'Port Delay')} with port delays`,
            `${data.projects.length - count('projects', 'Deployed')} projects in progress`,
            `${count('requests', 'New Lead')} new leads waiting for a first look`,
            `${count('documents', 'Under Broker Review')} documents to review, ${count('documents', 'Action Required')} still missing`,
            `${count('partners', 'pending')} partner applications to decide`,
        ]);
    },
    sourcingChecklist() {
        const r = find('requests', inspected);
        output('sourcing-ai-output', `Standard checklist for ${r.ref}`, [
            'Confirm the supplier, model and quantity with the client.',
            'Get an itemized commercial invoice and certificate of origin from the supplier.',
            'Choose air or ocean freight based on weight and deadline.',
            'Issue the quote with the 5% service charge and 14% VAT on that charge.',
        ]);
    },
    roadmap(id) {
        const p = find('projects', id);
        output('project-roadmap-output', `Standard deployment checklist: ${p.name}`, [
            'Confirm HS classification, certificate of origin and any battery or chemical safety sheets.',
            'Complete the pre-shipment inspection and packing.',
            'Send the commercial invoice and bill of lading to the Georgetown customs desk before arrival.',
            `Clear customs and arrange delivery to ${p.client}.`,
            'Test on site and file the signed delivery receipt.',
        ]);
        $('project-roadmap-output').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    },
}, {
    ...signInForms(enter),
    'pipeline-form': add('pipelines', 'pipeline-modal', () => ({ origin: text('pl-origin'), cargo: text('pl-cargo'), frequency, lead_time: text('pl-lead') }), 'Corridor added.'),
    'project-form': add('projects', 'project-modal', () => ({ name: text('pj-name'), client: text('pj-client'), category: $('pj-category').value, milestone: text('pj-milestone') }), 'Project added.'),
    'lead-form': add('requests', 'lead-modal', () => ({ client_name: text('ld-client'), pillar: $('ld-pillar').value, manufacturer: text('ld-mfr'), specs: text('ld-specs') }), 'Lead saved.'),
    'staff-form': async (form) => {
        const email = text('staff-email').toLowerCase();
        await must(db.from('staff_invites').insert({ email, role: $('staff-role').value }));
        form.reset();
        await refresh();
        toast(`${email} can now sign in to the Command Center.`);
    },
});

// Removing something takes two clicks.
function confirmed(el) {
    if (el.dataset.sure) return true;
    el.dataset.sure = '1';
    const label = el.textContent;
    el.textContent = 'Click again to remove';
    setTimeout(() => { delete el.dataset.sure; el.textContent = label; }, 4000);
    return false;
}

start(enter);

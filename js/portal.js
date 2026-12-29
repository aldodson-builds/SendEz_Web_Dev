import {
    $, db, html, options, emptyRow, auditRows, STAFF_ROLES, formatDate, toast, must, update, wire,
    sendCode, signOut, loadAccount, askForCode, askForEmail, signInForms, start,
} from './common.js';

const REQUEST_STATUSES = ['New Lead', 'Sourcing', 'Quoted', 'Ordered', 'Fulfilled', 'Closed'];
const SHIPMENT_STATUSES = ['Preparing', 'In Transit', 'Customs Clearing', 'Delivered'];
const APPLICATION_KEY = 'sendeazy_application';

let me = null;          // { user, profile }
let data = {};          // everything this person is allowed to see
let focus = 'Global Supply Chain Pipelines';
let pillar = 'Global Supply Chain';
let vaultFilter = 'ALL';
let activeInvoice = null;
let lines = [];

const role = () => me.profile.role;
const isStaff = () => role() !== 'partner';
const can = (...roles) => roles.includes(role());
const canVerify = () => can('exec_admin', 'gy_customs');
const canInvoice = () => can('exec_admin', 'us_procurement');
const show = (id, visible, display = '') => { $(id).style.display = visible ? display : 'none'; };
const openModal = (id) => $(id).classList.add('open');
const closeModal = (id) => $(id).classList.remove('open');
const partnerName = (id) => data.partners.find((p) => p.id === id)?.company || '';

// --- Which screen? ---------------------------------------------------------
async function enter() {
    me = await loadAccount();
    if (!me) return;

    if (!me.profile) {
        const saved = JSON.parse(sessionStorage.getItem(APPLICATION_KEY) || 'null');
        const application = saved || me.user.user_metadata.application;
        if (application) {
            await must(db.rpc('apply_as_partner', application));
            me = await loadAccount();
        }
    }
    sessionStorage.removeItem(APPLICATION_KEY);
    closeModal('signin-modal');

    if (!me.profile) {
        // Signed in, but never applied: finish the form without another email.
        $('ob-email').value = me.user.email;
        $('ob-email').readOnly = true;
        show('have-account', false);
        toast('You are signed in. Please complete your partner application.');
        return;
    }
    await refresh();
    if (!isStaff()) {
        const status = data.partners[0].status;
        if (status !== 'approved') return showNotice(status);
    }
    $('onboarding-view').style.display = 'none';
    $('console-view').style.display = 'flex';
}

function showNotice(status) {
    const pending = status === 'pending';
    $('account-notice-title').textContent = pending ? 'Application received' : 'Application not approved';
    $('account-notice-text').textContent = pending
        ? 'Thank you. Our team is reviewing your application. Sign in here again once we have contacted you to open your portal.'
        : 'We could not approve this application. Please contact info@sendeazy.gy if you have questions.';
    show('account-notice', true);
    show('onboarding-form', false);
    show('wizard-steps', false);
    show('have-account', false);
}

// --- Load and draw everything ------------------------------------------------
async function refresh() {
    const list = (table, column = 'created_at', ascending = false) =>
        must(db.from(table).select('*').order(column, { ascending }));
    const [partners, shipments, documents, invoices, requests, pipelines, audit] = await Promise.all([
        list('partners', 'company', true), list('shipments'), list('documents'), list('invoices'), list('requests'),
        list('pipelines', 'created_at', true),
        isStaff() ? must(db.from('audit_log').select('*').order('at', { ascending: false }).limit(50)) : [],
    ]);
    data = { partners, shipments, documents, invoices, requests, pipelines, audit };
    drawFrame();
    drawShipments();
    drawVault();
    drawInvoices();
    drawRequests();
    $('corridors-table-body').innerHTML = html`${pipelines.map((p) => html`
        <tr>
            <td><strong>${p.origin}</strong></td>
            <td>${p.cargo}</td>
            <td>${p.frequency}</td>
            <td class="mono">${p.lead_time}</td>
            <td><span class="${p.status === 'Operational' ? 'dot-live' : 'dot-warn'}"></span>${p.status}</td>
        </tr>`)}`;
    $('audit-log-body').innerHTML = html`${auditRows(audit)}`;
}

function drawFrame() {
    const staff = isStaff();
    const company = data.partners[0];
    const staffRole = STAFF_ROLES[role()];

    $('sidebar-portal-subtitle').textContent = staff ? 'Staff View' : 'Partner Console';
    $('sidebar-badge-card').className = staff ? 'staff-session-card' : 'partner-badge-card';
    $('sidebar-role-pill').className = staff ? `staff-role-pill ${staffRole.css}` : 'tier-pill';
    $('sidebar-role-pill').textContent = staff ? staffRole.badge : 'Approved Partner';
    $('sidebar-company').textContent = staff ? me.user.email : company.company;
    $('sidebar-partner-id').textContent = staff ? '' : `ID: ${company.code}`;
    $('nav-profile-label').textContent = staff ? 'Role & Audit Log' : 'Entity Credentials';
    show('sidebar-command-link', staff);

    $('console-greeting').textContent = staff ? 'All Partner Records' : company.company;
    $('console-sub').textContent = staff ? `${staffRole.title} • ${staffRole.hub}` : `Primary Focus: ${company.focus || 'Not set'}`;
    $('topbar-actions').innerHTML = html`
        <button type="button" class="btn btn-dark" data-act="openDocument">&#8682; ${staff ? 'Add or Request Document' : 'Upload GRA / Customs Doc'}</button>
        ${canInvoice()
            ? html`<button type="button" class="btn btn-gold" data-act="openInvoice">+ New Tax Invoice / Quote</button>`
            : staff ? '' : html`<button type="button" class="btn btn-gold" data-act="openRequest">+ New Partner Request</button>`}`;
    document.querySelectorAll('#tab-requests [data-act="openRequest"], #tab-corridors [data-act="openRequest"]')
        .forEach((b) => { b.style.display = staff ? 'none' : ''; });

    $('vault-rbac-badge').textContent = !staff ? 'ACCESS: VIEW / UPLOAD'
        : canVerify() ? 'GRA VERIFICATION: AUTHORIZED' : 'GRA VERIFICATION: VIEW / UPLOAD ONLY';
    show('btn-generate-invoice', canInvoice());
    show('btn-new-shipment', staff);
    show('doc-reminder-row', staff, 'block');
    show('staff-audit-panel', staff, 'block');

    const profile = staff
        ? [['Staff Member', me.user.email], ['Assigned Division', staffRole.title], ['Operational Hub', staffRole.hub]]
        : [['Business Name', company.company], ['Industry Sector', company.industry], ['Primary Corridor Focus', company.focus],
           ['TIN / Registration', company.tin], ['Authorized Representative', company.contact_name],
           ['Contact Email & Phone', [company.email, company.phone].filter(Boolean).join(' | ')]];
    $('profile-panel-title').textContent = staff ? 'Your Staff Account' : 'Registered Partner Profile';
    ['company', 'industry', 'focus', 'tin', 'contact', 'comm'].forEach((key, i) => {
        $(`prof-lbl-${i + 1}`).textContent = profile[i]?.[0] || '';
        $(`prof-${key}`).textContent = profile[i] ? profile[i][1] || 'Not provided' : '';
    });
    const abilities = staff
        ? ['View All Partner Records', 'Add Consignments', 'Add or Request Documents',
           canVerify() && 'Verify Documents', canVerify() && 'Approve Payments',
           canInvoice() && 'Issue Quotes & Tax Invoices', canInvoice() && 'Update Requests']
        : ['Track Your Consignments', 'Upload Customs Documents', 'View & Print Your Invoices', 'Submit Sourcing Requests'];
    $('rbac-permissions-list').innerHTML = html`${abilities.filter(Boolean).map((a) => html`<span class="permission-tag">&check; ${a}</span> `)}`;

    document.querySelectorAll('select[data-partners]').forEach((select) => {
        const optional = select.dataset.partners;
        select.innerHTML = html`<option value="">${optional || 'Choose a partner'}</option>${data.partners
            .filter((p) => p.status === 'approved').map((p) => html`<option value="${p.id}">${p.company}</option>`)}`;
    });
}

const ownerLine = (id) => (isStaff() ? html`<div style="font-size:0.75rem; color:var(--gold-dark); font-weight:700;">${partnerName(id)}</div>` : '');

function drawShipments() {
    const active = data.shipments.filter((s) => s.status !== 'Delivered');
    $('kpi-active-count').textContent = active.length;
    $('kpi-active-sub').textContent = `${active.filter((s) => s.status === 'Customs Clearing').length} in customs`;
    const badge = { 'In Transit': 'status-transit', Delivered: 'status-delivered' };
    const mark = { 'GRA Verified': ['&check;', 'emerald'], 'Under Broker Review': ['&#9679;', 'amber'], 'Action Required': ['&#9888;', 'red'] };

    $('shipments-list').innerHTML = !data.shipments.length
        ? '<p style="color:var(--zinc-500); font-size:0.88rem;">No consignments yet. They will appear here once an order is under way.</p>'
        : html`${data.shipments.map((s) => html`
        <div class="shipment-card">
            <div class="shipment-top">
                <div>
                    <span class="shipment-id mono">${s.ref} &bull; ${s.division.toUpperCase()}</span>
                    ${ownerLine(s.partner_id)}
                    <div class="shipment-title">${s.title}</div>
                    <div class="shipment-meta">${[`Origin: ${s.origin}`, s.carrier && `Carrier: ${s.carrier}`, s.eta && `ETA: ${s.eta}`].filter(Boolean).join(' • ')}</div>
                </div>
                ${isStaff()
                    ? html`<select class="form-select" style="width:auto;" aria-label="Status of ${s.ref}" data-change="setShipmentStatus" data-arg="${s.id}">${options(SHIPMENT_STATUSES, s.status)}</select>`
                    : html`<span class="status-badge ${badge[s.status] || 'status-customs'}">${s.status}</span>`}
            </div>
            <div class="node-track">${s.steps.map((step, i) => html`
                <div class="node-step ${i < s.current_step ? 'done' : i === s.current_step ? 'current' : ''}">
                    <div class="node-step-head"><span>Step ${i + 1}</span><span>${i < s.current_step ? '✓' : i === s.current_step ? 'NOW' : 'PENDING'}</span></div>
                    <div class="node-step-name">${step.title}</div>
                </div>`)}
            </div>
            <div class="shipment-doc-strip">
                <div class="doc-mini-chips">${data.documents.filter((d) => d.consignment_ref === s.ref && d.partner_id === s.partner_id).map((d) => {
                    const [symbol, color] = mark[d.status];
                    return html`<span class="doc-mini-chip"><span style="color:var(--${color});">${html([symbol])}</span> ${d.category}</span>`;
                })}</div>
                <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
                    ${isStaff() && s.current_step > 0 ? html`<button type="button" class="btn btn-outline-light" style="padding:0.35rem 0.75rem; font-size:0.75rem;" data-act="stepBack" data-arg="${s.id}">Undo Step</button>` : ''}
                    ${isStaff() && s.current_step < s.steps.length ? html`<button type="button" class="btn btn-dark" style="padding:0.35rem 0.75rem; font-size:0.75rem;" data-act="stepForward" data-arg="${s.id}">Complete Step ${s.current_step + 1}</button>` : ''}
                    <button type="button" class="btn btn-outline-light" style="padding:0.35rem 0.75rem; font-size:0.75rem;" data-act="showDocumentsFor" data-arg="${s.ref}">Documents &rarr;</button>
                </div>
            </div>
        </div>`)}`;
}

function drawVault() {
    const docs = data.documents;
    const count = (status) => docs.filter((d) => d.status === status).length;
    $('kpi-vault-count').textContent = docs.length;
    $('kpi-vault-sub').textContent = `${count('GRA Verified')} Verified • ${count('Action Required')} Action Needed`;

    const refs = [...new Set(docs.map((d) => d.consignment_ref))];
    if (vaultFilter !== 'ALL' && !refs.includes(vaultFilter)) refs.push(vaultFilter);
    $('vault-filters').innerHTML = html`${['ALL', ...refs].map((ref) => html`
        <button type="button" class="filter-chip ${ref === vaultFilter ? 'active' : ''}" data-act="filterVault" data-arg="${ref}">${ref === 'ALL' ? 'All' : ref}</button>`)}`;

    const css = { 'GRA Verified': 'doc-verified', 'Action Required': 'doc-required' };
    const small = 'padding:0.35rem 0.7rem; font-size:0.74rem;';
    const rows = docs.filter((d) => vaultFilter === 'ALL' || d.consignment_ref === vaultFilter).map((d) => html`
        <tr>
            <td class="mono" style="font-weight:700;">${d.ref}</td>
            <td><span class="shipment-id mono" style="margin-bottom:0;">${d.consignment_ref}</span>${ownerLine(d.partner_id)}</td>
            <td><strong>${d.category}</strong></td>
            <td>
                <div style="font-weight:700; color:var(--zinc-900);">${d.file_name || 'Waiting for upload'}</div>
                <div style="font-size:0.75rem; color:var(--zinc-500);">${d.notes}</div>
            </td>
            <td><span class="doc-status-pill ${css[d.status] || 'doc-review'}">${d.status}</span><div class="mono" style="font-size:0.72rem; color:var(--zinc-500);">${formatDate(d.created_at)}</div></td>
            <td style="white-space:nowrap;">
                ${d.storage_path
                    ? html`<button type="button" class="btn btn-outline-light" style="${small}" data-act="download" data-arg="${d.id}">Download</button>`
                    : html`<button type="button" class="btn btn-gold" style="${small}" data-act="openDocument" data-arg="${d.id}">Upload Now</button>`}
                ${d.storage_path && canVerify() ? html`<button type="button" class="btn btn-dark" style="${small}" data-act="toggleVerified" data-arg="${d.id}">${d.status === 'GRA Verified' ? 'Undo Verify' : 'Verify'}</button>` : ''}
            </td>
        </tr>`);
    $('vault-table-body').innerHTML = html`${rows.length ? rows : emptyRow(6, 'No documents here yet.')}`;
}

function drawRequests() {
    const open = data.requests.filter((r) => !['Fulfilled', 'Closed'].includes(r.status));
    $('kpi-requests-count').textContent = open.length;
    $('kpi-requests-sub').textContent = `${open.filter((r) => r.status === 'New Lead').length} awaiting review`;
    $('requests-table-body').innerHTML = html`${data.requests.length ? data.requests.map((r) => html`
        <tr>
            <td class="mono" style="font-weight:700;">${r.ref}${isStaff() ? html`<div style="font-size:0.75rem; color:var(--gold-dark);">${r.client_name || partnerName(r.partner_id)}</div>` : ''}</td>
            <td><strong>${r.pillar}</strong><br><span style="font-size:0.75rem; color:var(--zinc-500);">${r.manufacturer}</span></td>
            <td>${r.specs}</td>
            <td><span style="font-size:0.76rem; font-weight:700;">${r.urgency}</span>${r.target_date ? html`<div style="font-size:0.75rem;">${r.target_date}</div>` : ''}</td>
            <td>${canInvoice()
                ? html`<select class="form-select" style="width:auto;" aria-label="Status of ${r.ref}" data-change="setRequestStatus" data-arg="${r.id}">${options(REQUEST_STATUSES, r.status)}</select>`
                : html`<span class="status-badge status-customs">${r.status}</span>`}</td>
            <td>${canInvoice()
                ? html`<button type="button" class="btn btn-gold" style="padding:0.35rem 0.7rem; font-size:0.74rem;" data-act="quoteRequest" data-arg="${r.id}">Generate Quote</button>`
                : html`<span class="mono" style="font-size:0.73rem; color:var(--zinc-500);">${formatDate(r.created_at)}</span>`}</td>
        </tr>`) : emptyRow(6, 'No requests yet.')}`;
}

// --- Invoices ----------------------------------------------------------------
const money = (n) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function totalsFor(inv) {
    const rate = Number(inv.exchange_rate) || 0;
    const itemsUsd = inv.items.reduce((sum, it) => sum + (Number(it.qty) || 0) * (Number(it.unitUsd) || 0), 0);
    const subTotalGyd = (itemsUsd + Number(inv.us_shipping_usd || 0)) * rate;
    const serviceChargeGyd = subTotalGyd * 0.05; // 5% Send Eazy procurement service fee
    const vatGyd = serviceChargeGyd * 0.14;      // 14% Guyana VAT on the service fee
    const invoiceTotalGyd = subTotalGyd + serviceChargeGyd + vatGyd;
    const shippingTotalGyd = Number(inv.freight_gyd || 0) + Number(inv.insurance_gyd || 0) + Number(inv.arlf_gyd || 0);
    const paid = inv.status === 'Paid / Approved';
    const paidGyd = paid ? invoiceTotalGyd : 0;
    const purchaseBalanceGyd = invoiceTotalGyd - paidGyd;
    return {
        rate, subTotalGyd, serviceChargeGyd, vatGyd, invoiceTotalGyd, shippingTotalGyd, paidGyd,
        purchaseBalanceGyd, totalBalanceGyd: purchaseBalanceGyd + shippingTotalGyd,
    };
}

function drawInvoices() {
    const list = data.invoices;
    $('kpi-invoices-count').textContent = list.length;
    const active = list.find((i) => i.id === activeInvoice) || list[0];
    activeInvoice = active?.id || null;
    $('invoices-table-body').innerHTML = html`${list.length ? list.map((inv) => {
        const t = totalsFor(inv);
        const selected = inv === active;
        return html`
        <tr style="${selected ? 'background: rgba(245, 158, 11, 0.07);' : ''}">
            <td class="mono" style="font-weight:800; color:var(--gold-dark);">${inv.quote_no}</td>
            <td><strong>${inv.billed_to_name}</strong><br><span class="mono" style="font-size:0.73rem; color:var(--zinc-500);">${inv.billed_to_code}</span></td>
            <td><strong>${inv.vendor}</strong><br><span style="font-size:0.73rem; color:var(--zinc-500);">ETA: ${inv.eta || 'To be confirmed'}</span></td>
            <td class="mono">${money(t.subTotalGyd)}</td>
            <td class="mono" style="font-weight:800; color:#b41414;">${money(t.totalBalanceGyd)}</td>
            <td><span class="status-badge ${inv.status === 'Paid / Approved' ? 'status-delivered' : 'status-customs'}">${inv.status}</span></td>
            <td><button type="button" class="btn ${selected ? 'btn-dark' : 'btn-outline-light'}" style="padding:0.35rem 0.7rem; font-size:0.74rem;" data-act="viewInvoice" data-arg="${inv.id}">${selected ? 'Viewing Below' : 'View Invoice'}</button></td>
        </tr>`;
    }) : emptyRow(7, 'No invoices yet.')}`;

    show('invoice-viewer', active);
    if (!active) return;
    show('inv-approve-btn', canVerify() && active.status !== 'Void');
    $('inv-approve-btn').textContent = active.status === 'Paid / Approved' ? 'Mark Unpaid' : '✓ Approve / Mark Paid';
    $('active-invoice-badge').textContent = active.quote_no;
    $('invoice-print-area').innerHTML = invoicePaper(active);
}

function invoicePaper(inv) {
    const t = totalsFor(inv);
    const rows = inv.items.map((it) => html`
        <tr>
            <td style="text-align:center;">${it.qty}</td>
            <td><div style="font-weight:700;">${it.desc}</div></td>
            <td style="text-align:right;" class="mono">${money(it.unitUsd)}</td>
            <td style="text-align:right;" class="mono">${money(it.qty * it.unitUsd)}</td>
            <td style="text-align:right;" class="mono">${money(it.qty * it.unitUsd * t.rate)}</td>
        </tr>`);
    return html`
        <div class="inv-header-grid">
            <div class="inv-brand-block">
                <img 
                    src="logo.png" 
                    alt="Send Eazy Logistics Logo" 
                    class="brand-logo-img"
                    style="height:44px;"
                >
                <div>
                    <div class="inv-brand-title">SEND EAZY LOGISTICS</div>
                    <div class="inv-brand-sub">FREIGHT &amp; PROCUREMENT SERVICES</div>
                </div>
            </div>
            <div class="inv-contact-block">
                288 Middle Street<br>
                South Cummingsburg, Georgetown<br>
                <a href="mailto:info@sendeazy.gy">info@sendeazy.gy</a><br>
                223-5055 | +592 624 7729<br>
                www.sendeazy.gy
            </div>
        </div>

        <div class="inv-meta-bar">
            <div>TAX INVOICE</div>
            <div style="text-align:center;">TIN # 016002577</div>
            <div style="text-align:right;">QUOTATION # ${inv.quote_no}</div>
        </div>

        <div class="inv-billed-grid">
            <div>
                <div style="font-weight:700; font-size:0.84rem; margin-bottom:2px;">BILLED TO:</div>
                <div style="font-weight:700;">${inv.billed_to_name}</div>
                <div>${inv.billed_to_code}</div>
                <div style="margin-top:6px; color:#555;">${inv.billed_to_email}</div>
            </div>
            <div style="text-align:right;">
                <div style="font-weight:700; font-size:0.9rem;">DATE: ${inv.issued_on}</div>
                <div style="color:#b41414; margin-top:3px; font-size:0.78rem; line-height:1.35;">
                    <strong>Quote Validity:</strong> 30 Days<br>
                    <strong>Payment Method:</strong> Cash, Cheque, PO or Bank Transfer.<br>
                    <strong>ETA:</strong> ${inv.eta || 'To be confirmed'}
                </div>
            </div>
        </div>

        <div class="inv-red-banner">
            INTERNATIONAL PROCUREMENT AND LOGISTICS
        </div>

        <div style="font-weight:700; font-size:0.78rem; margin-bottom:8px;">
            Shipped &nbsp;&nbsp;&nbsp;&nbsp;<span>${inv.vendor}</span>
        </div>

        <table class="inv-items-table">
            <thead>
                <tr>
                    <th style="width:7%; text-align:center;">QTY</th>
                    <th style="width:47%; text-align:left;">ITEMS</th>
                    <th style="width:14%; text-align:right;">UNIT<br>COST</th>
                    <th style="width:16%; text-align:right;">COST<br>PER QTY<br>(USD)</th>
                    <th style="width:16%; text-align:right;">COST<br>PER QTY<br>(GYD)</th>
                </tr>
            </thead>
            <tbody>
                ${rows}
                <tr>
                    <td></td>
                    <td style="text-align:right; font-weight:700; padding-top:8px;">US SHIPPING AND TAXES</td>
                    <td></td>
                    <td style="text-align:right; padding-top:8px;" class="mono">${money(inv.us_shipping_usd)}</td>
                    <td style="text-align:right; padding-top:8px;" class="mono">${money(inv.us_shipping_usd * t.rate)}</td>
                </tr>
            </tbody>
        </table>

        <div class="inv-summary-grid">
            <div>
                <div style="font-weight:700; font-size:0.82rem; margin-bottom:4px;">SHIPPING CHARGES</div>
                <table class="inv-sum-table">
                    <tr>
                        <td>FREIGHT</td>
                        <td style="text-align:right;" class="mono">${money(inv.freight_gyd)}</td>
                    </tr>
                    <tr>
                        <td>INSURANCE</td>
                        <td style="text-align:right;" class="mono">${money(inv.insurance_gyd)}</td>
                    </tr>
                    <tr>
                        <td>ARLF (VAT INCLUSIVE)</td>
                        <td style="text-align:right;" class="mono">${money(inv.arlf_gyd)}</td>
                    </tr>
                    <tr><td style="height:10px;"></td><td></td></tr>
                    <tr style="font-weight:700;">
                        <td>SHIPPING TOTAL</td>
                        <td style="text-align:right;" class="mono">${money(t.shippingTotalGyd)}</td>
                    </tr>
                </table>
            </div>

            <div>
                <div style="font-weight:700; font-size:0.82rem; margin-bottom:4px;">WEBSITE CHARGES</div>
                <table class="inv-sum-table">
                    <tr>
                        <td>SUB-TOTAL</td>
                        <td style="text-align:right;" class="mono">${money(t.subTotalGyd)}</td>
                    </tr>
                    <tr>
                        <td>SERVICE CHARGE (5%)</td>
                        <td style="text-align:right;" class="mono">${money(t.serviceChargeGyd)}</td>
                    </tr>
                    <tr>
                        <td>VAT (14)%</td>
                        <td style="text-align:right;" class="mono">${money(t.vatGyd)}</td>
                    </tr>
                    <tr>
                        <td>INVOICE TOTAL</td>
                        <td style="text-align:right;" class="mono">${money(t.invoiceTotalGyd)}</td>
                    </tr>
                    <tr>
                        <td>TOTAL PAID</td>
                        <td style="text-align:right;" class="mono">${money(t.paidGyd)}</td>
                    </tr>
                    <tr style="font-weight:700;">
                        <td>PURCHASE BALANCE</td>
                        <td style="text-align:right;" class="mono">${money(t.purchaseBalanceGyd)}</td>
                    </tr>
                    <tr style="font-weight:900; color:#b41414; font-size:0.86rem;">
                        <td>TOTAL BALANCE</td>
                        <td style="text-align:right;" class="mono">${money(t.totalBalanceGyd)}</td>
                    </tr>
                </table>
            </div>
        </div>

        <div class="inv-disclaimer">
            <div style="font-weight:700; font-size:0.75rem; margin-bottom:3px;">DISCLAIMER</div>
            <p style="font-size:0.66rem; color:#555555; line-height:1.25;">
                PLEASE NOTE: Send Eazy Logistics acts as a third party payment method between the customer and the respective website(s) or international manufacturers. We do not accept responsibility for any errors or mistakes that are made by online sellers in the selection and shipment of your purchase. Exchange rates are expected to change without notice. All estimated shipping and local fee values are pending until the packages have been cleared by GRA.
            </p>
            <div style="font-size:0.7rem; color:#777; margin-top:6px;">Page 1 of 1</div>
        </div>`;
}

function readInvoiceForm() {
    const n = (id) => Number($(id).value) || 0;
    return {
        exchange_rate: n('qb-rate'), us_shipping_usd: n('qb-us-shipping'), freight_gyd: n('qb-freight-gyd'),
        insurance_gyd: n('qb-insurance-gyd'), arlf_gyd: n('qb-arlf-gyd'),
        items: lines.map((l) => ({ qty: Number(l.qty) || 0, desc: l.desc.trim().toUpperCase(), unitUsd: Number(l.unitUsd) || 0 })),
    };
}

function drawLines() {
    $('qb-lines-container').innerHTML = html`${lines.map((line, i) => html`
        <div class="builder-line-row">
            <input type="number" min="1" class="form-input mono" value="${line.qty}" aria-label="Quantity" required data-input="editLine" data-arg="${i}:qty">
            <input type="text" class="form-input" value="${line.desc}" placeholder="Item description / model" aria-label="Description" required data-input="editLine" data-arg="${i}:desc">
            <input type="number" min="0" step="0.01" class="form-input mono" value="${line.unitUsd}" placeholder="Unit USD" aria-label="Unit price in USD" required data-input="editLine" data-arg="${i}:unitUsd">
            <button type="button" class="btn btn-outline" style="padding:0.45rem;" data-act="removeLine" data-arg="${i}" aria-label="Remove line">&times;</button>
        </div>`)}`;
    recalc();
}

function recalc() {
    const t = totalsFor(readInvoiceForm());
    $('qb-prev-subtotal').textContent = money(t.subTotalGyd);
    $('qb-prev-fees').textContent = money(t.serviceChargeGyd + t.vatGyd);
    $('qb-prev-shipping').textContent = money(t.shippingTotalGyd);
    $('qb-prev-grand').textContent = money(t.totalBalanceGyd);
}

function openInvoice(request) {
    $('quote-builder-form').reset();
    lines = [{ qty: 1, desc: request?.specs || '', unitUsd: '' }];
    $('qb-partner').value = request?.partner_id || '';
    fillInvoiceClient();
    if (request?.client_name) $('qb-client-name').value = request.client_name;
    $('qb-vendor').value = request?.manufacturer || '';
    drawLines();
    openModal('quote-builder-modal');
}

function fillInvoiceClient() {
    const p = data.partners.find((x) => x.id === $('qb-partner').value);
    $('qb-client-name').value = p?.company || '';
    $('qb-client-code').value = p ? `${p.tin || p.code} | ${p.email}` : '';
}

// --- Documents -----------------------------------------------------------------
function openDocument(reminderId) {
    $('doc-upload-form').reset();
    pickFile();
    const reminder = data.documents.find((d) => d.id === reminderId);
    const choices = data.partners.filter((p) => p.status === 'approved').flatMap((p) => [
        ...data.shipments.filter((s) => s.partner_id === p.id).map((s) => [s.ref, s.title]),
        ...data.requests.filter((r) => r.partner_id === p.id).map((r) => [r.ref, r.specs.slice(0, 40)]),
        ['GENERAL', 'Company TIN / general compliance'],
    ].map(([ref, text]) => ({ value: `${p.id}|${ref}`, text: `${isStaff() ? p.company + ': ' : ''}${ref} (${text})` })));
    $('doc-consignment').innerHTML = html`${choices.map((c) => html`<option value="${c.value}">${c.text}</option>`)}`;
    if (reminder) {
        $('doc-consignment').value = `${reminder.partner_id}|${reminder.consignment_ref}`;
        $('doc-category').value = reminder.category;
    }
    openModal('doc-modal');
}

function pickFile() {
    const file = $('doc-file-input').files[0];
    $('dropzone-filename').textContent = file ? `Selected: ${file.name}` : 'Choose or drag a file here';
}

async function saveDocument() {
    const [partner_id, consignment_ref] = $('doc-consignment').value.split('|');
    const row = { partner_id, consignment_ref, category: $('doc-category').value, notes: $('doc-notes').value.trim() || null };
    if (isStaff() && $('doc-reminder').checked) {
        await must(db.from('documents').insert({ ...row, status: 'Action Required' }));
    } else {
        const file = $('doc-file-input').files[0];
        if (!file) return toast('Please choose a file to upload.');
        if (file.size > 20 * 1024 * 1024) return toast('That file is over 20 MB. Please upload a smaller one.');
        const extension = (file.name.match(/\.[a-z0-9]+$/i) || [''])[0].toLowerCase();
        const storage_path = `${partner_id}/${crypto.randomUUID()}${extension}`;
        await must(db.storage.from('documents').upload(storage_path, file));
        await must(db.from('documents').insert({ ...row, file_name: file.name, storage_path }));
    }
    closeModal('doc-modal');
    await refresh();
    tab('vault');
    toast('Document record saved.');
}

// --- Navigation ------------------------------------------------------------------
function tab(name) {
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.arg === name));
    document.querySelectorAll('.tab-section').forEach((s) => s.classList.toggle('active', s.id === `tab-${name}`));
}

function step(target) {
    if (target > 1 && !$('ob-company').reportValidity()) return;
    document.querySelectorAll('.wizard-panel').forEach((p) => p.classList.toggle('active', p.id === `wizard-step-${target}`));
    for (let i = 1; i <= 3; i++) {
        $(`step-ind-${i}`).classList.toggle('completed', i < target);
        $(`step-ind-${i}`).classList.toggle('active', i === Number(target));
    }
}

const find = (table, id) => data[table].find((row) => row.id === id);
async function change(table, id, values, message) {
    try {
        await update(table, id, values);
        toast(message);
    } finally {
        await refresh();
    }
}

wire({
    signOut, tab, step, openModal, closeModal, recalc, pickFile, openDocument, fillInvoiceClient,
    useOtherEmail: askForEmail,
    openSignIn() { askForEmail(); openModal('signin-modal'); $('signin-email').focus(); },
    pickFocus(_, el) {
        focus = el.dataset.value;
        document.querySelectorAll('.focus-option').forEach((o) => o.classList.toggle('selected', o === el));
    },
    pickPillar(_, el) { setPillar(el.dataset.pillar); },
    openRequest(preset) { if (preset) setPillar(preset); openModal('request-modal'); },
    filterVault(ref) { vaultFilter = ref; drawVault(); },
    showDocumentsFor(ref) { vaultFilter = ref; drawVault(); tab('vault'); },
    async download(id) {
        const d = find('documents', id);
        const { signedUrl } = await must(db.storage.from('documents').createSignedUrl(d.storage_path, 60, { download: d.file_name }));
        location.assign(signedUrl);
    },
    toggleVerified(id) {
        const status = find('documents', id).status === 'GRA Verified' ? 'Under Broker Review' : 'GRA Verified';
        return change('documents', id, { status }, `Document marked: ${status}`);
    },
    stepForward: (id) => change('shipments', id, { current_step: find('shipments', id).current_step + 1 }, 'Step completed.'),
    stepBack: (id) => change('shipments', id, { current_step: find('shipments', id).current_step - 1 }, 'Step reopened.'),
    setShipmentStatus: (id, el) => change('shipments', id, { status: el.value }, `Consignment marked: ${el.value}`),
    setRequestStatus: (id, el) => change('requests', id, { status: el.value }, `Request marked: ${el.value}`),
    openInvoice: () => openInvoice(),
    quoteRequest: (id) => openInvoice(find('requests', id)),
    viewInvoice(id) { activeInvoice = id; drawInvoices(); },
    toggleInvoicePaid() {
        const status = find('invoices', activeInvoice).status === 'Paid / Approved' ? 'Issued / Pending Payment' : 'Paid / Approved';
        return change('invoices', activeInvoice, { status }, `Invoice marked: ${status}`);
    },
    print: () => window.print(),
    addLine() { lines.push({ qty: 1, desc: '', unitUsd: '' }); drawLines(); },
    removeLine(i) { if (lines.length > 1) { lines.splice(i, 1); drawLines(); } },
    editLine(arg, el) { const [i, field] = arg.split(':'); lines[i][field] = el.value; recalc(); },
}, {
    ...signInForms(enter),
    'onboarding-form': async () => {
        const application = {
            company: $('ob-company').value.trim(), industry: $('ob-industry').value, tin: $('ob-tin').value.trim(),
            focus, contact_name: $('ob-contact').value.trim(), phone: $('ob-phone').value.trim(),
        };
        sessionStorage.setItem(APPLICATION_KEY, JSON.stringify(application));
        if (me) return enter();
        const email = $('ob-email').value.trim().toLowerCase();
        await sendCode(email, application);
        openModal('signin-modal');
        askForCode(email);
    },
    'new-request-form': async (form) => {
        await must(db.from('requests').insert({
            partner_id: me.profile.partner_id, pillar,
            manufacturer: $('req-manufacturer').value.trim() || 'Open Global Sourcing',
            specs: $('req-specs').value.trim(), urgency: $('req-urgency').value,
            target_date: $('req-target-date').value.trim() || null,
        }));
        form.reset();
        closeModal('request-modal');
        await refresh();
        tab('requests');
        toast('Request sent to the Send Eazy team.');
    },
    'doc-upload-form': saveDocument,
    'shipment-form': async (form) => {
        const steps = $('sh-steps').value.split('\n').map((t) => t.trim()).filter(Boolean).map((title) => ({ title }));
        if (!steps.length || steps.length > 8) return toast('Please enter between 1 and 8 journey steps.');
        await must(db.from('shipments').insert({
            partner_id: $('sh-partner').value, title: $('sh-title').value.trim(), division: $('sh-division').value,
            origin: $('sh-origin').value.trim(), carrier: $('sh-carrier').value.trim() || null, eta: $('sh-eta').value.trim() || null, steps,
        }));
        form.reset();
        closeModal('shipment-modal');
        await refresh();
        toast('Consignment added.');
    },
    'quote-builder-form': async () => {
        const [code, email] = $('qb-client-code').value.split('|').map((t) => t.trim());
        const [invoice] = await must(db.from('invoices').insert({
            ...readInvoiceForm(), partner_id: $('qb-partner').value || null,
            billed_to_name: $('qb-client-name').value.trim(), billed_to_code: code || null, billed_to_email: email || null,
            vendor: $('qb-vendor').value.trim(), eta: $('qb-eta').value.trim() || null,
        }).select('id, quote_no'));
        closeModal('quote-builder-modal');
        activeInvoice = invoice.id;
        await refresh();
        tab('invoices');
        toast(`Tax invoice ${invoice.quote_no} issued.`);
    },
});

function setPillar(name) {
    pillar = name;
    document.querySelectorAll('.pillar-btn').forEach((b) => b.classList.toggle('active', b.dataset.pillar === name));
}

start(enter);

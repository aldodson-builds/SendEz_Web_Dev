// Receives the website enquiry form: saves it to the database, then emails the team.
const LIMITS = { name: 200, company: 200, email: 320, division: 200, notes: 5000 };

export async function POST(request) {
    let input;
    try {
        input = await request.json();
    } catch {
        return Response.json({ error: 'Invalid request' }, { status: 400 });
    }
    // Hidden field that people never see. Bots fill it in, so pretend it worked.
    if (input?.website) return Response.json({ ok: true });

    const inquiry = {};
    for (const [field, max] of Object.entries(LIMITS)) {
        const value = typeof input?.[field] === 'string' ? input[field].trim() : '';
        if (value.length > max) return Response.json({ error: `${field} is too long` }, { status: 400 });
        inquiry[field] = value;
    }
    if (!inquiry.name || !inquiry.company || !/^[^\s@<>,;]+@[^\s@<>,;]+$/.test(inquiry.email)) {
        return Response.json({ error: 'Name, company and a valid email are required' }, { status: 400 });
    }

    const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, RESEND_API_KEY, INQUIRY_FROM, INQUIRY_TO } = process.env;
    const [saved, emailed] = await Promise.all([
        send(`${SUPABASE_URL}/rest/v1/inquiries`, { apikey: SUPABASE_PUBLISHABLE_KEY, Prefer: 'return=minimal' }, inquiry, SUPABASE_URL),
        send('https://api.resend.com/emails', { Authorization: `Bearer ${RESEND_API_KEY}` }, {
            from: INQUIRY_FROM,
            to: INQUIRY_TO,
            reply_to: inquiry.email,
            subject: `Website enquiry from ${inquiry.company.replace(/\s+/g, ' ')}`,
            text: `Name: ${inquiry.name}\nCompany: ${inquiry.company}\nEmail: ${inquiry.email}\nInterest: ${inquiry.division}\n\n${inquiry.notes}`,
        }, RESEND_API_KEY),
    ]);
    // One copy is enough: only ask the visitor to retry if both failed.
    return saved || emailed ? Response.json({ ok: true }) : Response.json({ error: 'Could not send' }, { status: 502 });
}

async function send(url, headers, body, configured) {
    if (!configured) return false;
    try {
        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify(body),
        });
        if (!response.ok) console.error(new URL(url).host, response.status, await response.text());
        return response.ok;
    } catch (error) {
        console.error(new URL(url).host, error.message);
        return false;
    }
}

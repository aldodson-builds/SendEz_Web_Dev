# Send Eazy Logistics website and portal

| Page | Who it is for |
| --- | --- |
| `index.html` | Public website. Its form posts to `api/inquiry.js`. |
| `partner-portal.html` | Partners apply, sign in, and see only their own records. Staff see all partners. |
| `command-center.html` | Staff only: corridors, projects, leads, partner approvals and staff access. |

There is no build step. Vercel serves the files as they are, and Supabase holds the data, logins and documents.

## How access works
- People sign in with a code or link sent to their email. There are no passwords.
- A new partner sees nothing until an Executive Command Admin approves them.
- The rules live in the database (`supabase/migrations`), so changing the pages cannot bypass them.
- The database writes the audit log. Nobody can edit it from the site.

| | Executive Admin | US Procurement | Guyana Customs |
| --- | --- | --- | --- |
| See all partner records, add consignments and documents | Yes | Yes | Yes |
| Issue invoices, update requests | Yes | Yes | |
| Verify documents, approve payments, manage projects | Yes | | Yes |
| Manage corridors, partners and staff | Yes | | |

## Setting it up
1. In Supabase, run each file in `supabase/migrations` in order.
2. Add the first admin in the SQL editor: `insert into staff_invites values ('you@example.com', 'exec_admin');`
3. In Supabase Authentication, set the Site URL, add both page addresses as redirect URLs, keep "Confirm email" on, and add `{{ .Token }}` to the Magic Link and Confirm Signup emails so they show the code.
4. Put the project URL and publishable key in `js/config.js`. Never put a secret key there.
5. In Vercel, set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `RESEND_API_KEY`, `INQUIRY_FROM` and `INQUIRY_TO`.

## Checking the access rules
With a local Postgres server running: `supabase/tests/run.sh`

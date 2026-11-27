# QA: final Hygears HQ prototype (5 roles)

How it was checked (2026-11-27):
- Read every page's HTML and its handler in `app.js`.
- Took screenshots in headless Chrome: laptop 1280 (kiosk, dashboard, requests, items, people, attendance), phone 390 (kiosk, requests, items, attendance, dashboard) and tablet 768 (kiosk). One Chrome at a time. Screenshots deleted after.
- Ran a scripted click-through: a throwaway harness page loaded each real page in an iframe, filled the forms, clicked the buttons and read the results back. **50/50 checks passed** after the fixes.
- Ran a data-layer self-check in Node. It checks the seed against every schema rule (FKs, CHECKs, triggers, date order, no negative stock) and walks one request through pending, approved and completed.

Neither script is part of the deliverable. Severity: **B** = blocker, **M** = major, **m** = minor.

## 1. Prof Espineli (Database Administration)
*"Does every screen map to the schema, are the rules visible and enforced, and is the SQL real?"*

| # | Finding | Sev | Fix |
|---|---|---|---|
| 1.1 | The Low stock report sorted by `quantity_available - reorder_level`. `reorder_level` is `INT UNSIGNED`, so MySQL fails with "BIGINT UNSIGNED value is out of range" as soon as the result is negative. That is exactly the low-stock case. | B | Now `ORDER BY quantity_available, name`. The JS result uses the same order. |
| 1.2 | "Most borrowed items" also counts consumables, which are used up, not borrowed. | m | Renamed to "Most borrowed or used items". |
| 1.3 | The schema has no "release" step, so "approve then release" can't be stored. | M | Approval is the hand-over (`borrowed_at` = `decided_at`). The Requests page says so. NOTES gap 9. |
| 1.4 | Several rules exist only in the UI (over-approval, status order, no double sign-in, tool total not below units out, inactive requester). The professor should not think the DB enforces them. | M | NOTES has a "Backed by the DB?" table that marks each one UI only. Approve and Reject messages name the real constraint or trigger when there is one (`chk_request_not_self`, `trg_request_approver_upd`, `v_item_stock`). |
| 1.5 | Checked: every panel names its table or view (`SQL` caption, or a black tag on the kiosk and attendance pages), and form labels print their column. All 8 reports show their SQL, and the results come from the same data as the other pages. Visitors (no `student_id`) show "Needs a student ID to become a member". Consumables turn the due date off. | ok | |
| 1.6 | The adviser has `FAC-2019-014` in `student_id` because the trigger demands one. That is not a student ID. | m | Kept as the honest workaround. The person form hint and NOTES gap 3 flag it for Rico. |

## 2. Officer tracking borrowing and inventory
*Paolo approves, rejects, returns, checks overdue and low stock, adds an item, finds a person.*

| # | Finding | Sev | Fix |
|---|---|---|---|
| 2.1 | A blocked request said "Cannot approve yet" but gave no next step. | m | Added "Wait for returns or a restock, or reject it with a reason." |
| 2.2 | On the dashboard at 1280, "Review requests" wrapped onto two lines inside its button. | m | `td.act .btn { white-space: nowrap }`. |
| 2.3 | Inventory showed consumables as "12 + 0 restocked" next to Available 6. The numbers did not explain each other. | M | Now "12 + 0 restocked − 6 issued", which is the `v_item_stock` formula. |
| 2.4 | On a phone, the Type filter was cut off ("Tools and consu"). | m | Option renamed "All types". |
| 2.5 | Checked: Approve and Reject both ask first (inline confirm, Cancel gets focus), so one stray tap does nothing. Approve re-checks stock at the moment of the click. Returning Jun's multimeters made #1018 approvable at once. Overdue rows sort first with a red edge and "Overdue N days". Search finds Rina by name, number or contact. A new item, a restock (2 → 7) and the dashboard's low-stock link (`items.html?low=1`) all work. | ok | |

## 3. Member or visitor at the kiosk
*Mika with one hand full, a first-time visitor, a wrong ID, someone who forgot to sign out.*

| # | Finding | Sev | Fix |
|---|---|---|---|
| 3.1 | The door device showed "Signed in as Paolo Reyes, Officer" in the top bar. A kiosk should not show an officer's identity. | M | Hidden on the kiosk. NOTES says the PHP kiosk runs without login and hides the officer links. |
| 3.2 | The empty match line left a big gap between the student-number hint and the purposes. On a phone this pushed Sign in further down. | m | `.match:empty { display: none }`. |
| 3.3 | A visitor reusing a saved number only had to match the **last** name. A sibling sharing the phone would have been signed in as the other person. | M | The full name must match. Otherwise "This number is saved under another name." |
| 3.4 | Forgot to sign out: yesterday's open row stayed open forever, and the "In the HQ now" list would grow without end. | M | The kiosk lists only today's open rows. Older ones go to Attendance > "Forgot to sign out", where an officer sets the real time (checked against `time_in`). The dashboard shows "1 sign-in from earlier days never signed out. Close them". The person's next sign-in still works and tells them. |
| 3.5 | Checked: Mika types `00101`, sees "✓ Mika Santos, Member", taps Project work, taps Sign in. That is 3 actions. A full-panel "Welcome, Mika" clears itself in 8 s. A wrong ID gets a plain fix-it message that points first-timers to Visitor. A double sign-in is caught, with a "Go to my Sign out" button. A member's number typed as a visitor is sent back to "PUP student". Sign out is one tap with a 7 s Undo. At 390 the Sign in button stays pinned in thumb reach and a black "Leaving? Sign out here" bar jumps to the list. Every target is 52 to 64 px. | ok | |

## 4. Logic checker
*Hunts for impossible states and numbers that don't add up.*

| # | Finding | Sev | Fix |
|---|---|---|---|
| 4.1 | The source prototypes hard-coded each count separately. The dashboard said 3 pending while the lists could say otherwise, and approving changed nothing anywhere else. | B | Rebuilt on one data store. Every number is counted from the same rows. The harness compared dashboard vs kiosk, requests, low-stock filter and attendance, before and after 20+ actions. All equal. |
| 4.2 | The schema lets status jump anywhere (`rejected` → `approved`, `pending` → `completed`). | M | Every change goes through `setStatus()`, which allows only pending→approved/rejected and approved→completed. The self-check confirms the bad jumps throw. |
| 4.3 | Nothing set `completed`, so finished requests stayed "approved" forever. | M | Set when the last tool comes back (#1014 stayed approved after the multimeters returned and completed after the drill), or at once for consumable-only requests. A request is never completed while a tool is out, which would hide it from `v_open_loans`. |
| 4.4 | The error "Too low: 1 are out or issued" was ungrammatical and mixed tools with consumables. | m | "Too low: 1 out on loan, so the total must be at least 1." |
| 4.5 | A pending request whose due date had already passed could have been approved. That would create a loan that is overdue from the start. | M | Approve is blocked with "The due date … has already passed". Reject still works. |
| 4.6 | The seed restock note ("for body panels") claimed something about the org's projects. | m | Removed (`notes` NULL). The seed invents no facts. |
| 4.7 | Checked in the seed: `requested_at ≤ decided_at ≤ returned_at`, `time_in < time_out`, nothing in the future (dates are relative to the first day the page is opened), no negative stock, no consumable with a due date, no self-decided request. Stock math: drill 2 − 2 out = 0, multimeter 3 − 2 = 1, cutting disc 12 + 0 − 6 = 6 (≤ 10, low), solder 2 + 1 − 1 = 2 (≤ 2, low), sandpaper 25 + 20 − 5 = 40. Every button in the click-through did something visible. | ok | |

## 5. Student developer rebuilding it in PHP/MySQL
*Can each page be built from `hygears.sql` with prepared statements?*

| # | Finding | Sev | Fix |
|---|---|---|---|
| 5.1 | There is no table for officer passwords, so the PHP version can't log anyone in. Every "decided_by = me" depends on a session. | B (schema) | Can't be fixed in the UI. NOTES gap 8 proposes a `password_hash` column on `member` (or an `account` table). The prototype fixes "me" as person #2. |
| 5.2 | `v_open_loans` has no `person_id`, so "tools out per person" on People can't join on the key. | m | NOTES joins on `student_id` (members always have one) and explains why. |
| 5.3 | Approve needs a transaction with `FOR UPDATE`, or two officers could over-approve at the same moment. | M | The full Approve transaction is written out in NOTES. |
| 5.4 | Checked: form `name=` attributes are the column names. `data-label` on phone rows is the column name. Header and footer are marked as `header.php` / `footer.php`. Every page's SELECT/INSERT/UPDATE is listed in NOTES with `?` placeholders. Reports paste in as is. The code is plain functions with `var` and string building, the same level as the class. | ok | |

## De-duplicated fix list (all done)
1. Low stock report SQL failed on unsigned subtraction (1.1). **B**
2. All counts now come from one data store, so they always agree (4.1). **B**
3. Status order is enforced, `completed` is set, and an expired due date blocks Approve (4.2, 4.3, 4.5). **M**
4. Officer identity hidden on the kiosk; visitor reuse needs the full name; forgot-to-sign-out flow (3.1, 3.3, 3.4). **M**
5. Consumable stock shows its own formula (2.3). **M**
6. UI-only rules are labelled as such in NOTES (1.4). **M**
7. Minor fixes: next step on blocked requests, nowrap buttons, phone Type filter, kiosk gap, grammar, seed note, report title (2.1, 2.2, 2.4, 3.2, 4.4, 4.6, 1.2).

## After fixes
- Scripted click-through: 50/50 pass. This covers the kiosk (empty submit, wrong ID, 5-digit match, sign in, double sign-in, new visitor, someone else's number, returning visitor, sign out + undo), requests (own and short-stock blocked, approve with confirm, reject with remarks, return → approvable, partial return stays approved, last return → completed, new-request validation, duplicate line, consumable without date, send), items (duplicate name, add consumable, total below loans blocked, restock, zero restock blocked), people (member without ID, duplicate ID, add member, search, make member), attendance (time out before time in blocked, close forgotten row), settings (removing `can_approve` blocks approving and updates the header), and counts matching before and after.
- Data self-check: passes.
- Re-shot after fixes: phone 390 (items, attendance, dashboard, requests, kiosk) and tablet 768 (kiosk). No horizontal scroll. Column labels no longer break mid-word. The two-line black tag no longer overlaps the panel title.

## Not fixed, and why
- **No officer login (5.1).** The schema has nowhere to store credentials, and this task does not change `hygears.sql`. Rico needs to decide.
- **Kiosk sign-out is one tap for anyone in the list,** so someone could sign another person out. It works like the paper logbook and has Undo. Making it stricter (type your number to sign out) would slow everyone at the door. Left as a group decision.
- **The adviser's `student_id` holds a faculty number (1.6).** This is a schema decision for Rico. The UI flags it.
- **Fonts load from Google Fonts.** Offline, the fallbacks (Segoe UI, Consolas) are used and the layout holds.

# Hygears HQ System: final prototype (DBA)

The internal logbook and borrowing system for the Hygears HQ room. It replaces the paper entry/exit logbook and tracks inventory and borrowing. Open any `.html` file by double-click. No server, no build step.

All data lives in this browser's `localStorage` under the key `hygears_db_v1`, as one array per table with the **exact table and column names of `hygears.sql`**. The views (`v_item_stock`, `v_low_stock`, `v_open_loans`) are never stored. `app.js` computes them from the tables the same way the SQL views do, so dashboard counts, list counts and stock always agree. **Settings > Reset sample data** reloads the seed.

## Where each piece came from

| Piece | Source | What changed |
|---|---|---|
| Look of officer pages (charcoal top bar, white tab row with ink underline, hairline sheets, mono ids, `SQL` captions, column names beside labels) | `taste/` "Ledger" | Kept as is |
| Kiosk `index.html` (PUP student / Visitor tiles, purpose tiles, 5-digit lookup, sticky Sign in, "Leaving? Sign out here" bar, full-panel confirmation that clears in 8 s, "already signed in" jump) | `uiux-pro-max/` "Tool Tags" | Now uses Ledger's top bar and fonts. Space Grotesk dropped so there are only 2 fonts |
| `attendance.html` (black tag on each panel, hard 2px borders and shadows) | Tool Tags | Same tokens as the officer pages |
| One `style.css` | Merged | Ledger is the base. Tool Tags rules only apply under `body.tags` (kiosk + attendance) |
| `app.js` | New | Both sources hard-coded rows in the HTML. The final version renders every list from one data store, so the numbers cannot drift |
| Forgot-to-sign-out panel, CSV export, status-order guard, auto-`completed`, visitor de-duplication, approval re-check | New | Added for the QA findings and the schema gaps below |

**Palette:** white `#FFFFFF`, gray `#F4F5F7` (plus `#E6E8EC` table heads), ink `#14161A`, muted `#5B6270`, red `#D7261E` (primary actions and alerts only, `#B01E17` for red text so it passes 4.5:1), charcoal `#1B1D22`. All are hex CSS variables in `:root`.
**Fonts:** Instrument Sans (UI) + DM Mono (ids, times, SQL), from Google Fonts with Segoe UI / Consolas fallbacks for offline use.
**Class level:** plain HTML, one stylesheet, Flexbox + simple Grid, media queries, plain functions with `var`. No modules, frameworks, `oklch`, `color-mix` or `:has()`. `[hidden]{display:none !important}` is set.

## Business rules the UI enforces

| Rule | Where | Backed by the DB? |
|---|---|---|
| Members need a student ID | People forms | Yes, `trg_member_requires_student_id_ins` |
| `time_out` after `time_in` | Kiosk sign-out, Forgot-to-sign-out panel | Yes, `chk_attendance_times` |
| No double sign-in (one open row per person per day) | Kiosk | **No.** UI only |
| Only active members whose role `can_approve` may decide | Requests (Approve/Reject disabled, reason shown) | Yes, `trg_request_approver_ins/upd` |
| Nobody decides their own request | Requests | Yes, `chk_request_not_self` |
| Cannot approve more than `quantity_available` | Requests (blocked, shows the shortfall, re-checked at the moment of the click) | **No.** UI only, see gaps |
| Status order: `pending` -> `approved`/`rejected`, `approved` -> `completed` | `setStatus()` in app.js, used by every change | **No.** UI only |
| Borrower must be an existing active member | New request form (select lists active members only, checked again on submit) | Partly. The FK needs a `member` row, but not an active one |
| Tools need a due date, consumables have none | New request form (date box turns off) | Consumables: yes, `trg_line_consumable_*`. Tools needing one: UI only |
| One line per item per request | New request form | Yes, `uq_line_request_item` |
| Unique names / student IDs | Item, person, purpose, category forms | Yes, the UNIQUE keys |
| Tool total cannot go below units out | Item edit | **No.** UI only |

## Known schema gaps and how the UI handles them

1. **Over-approval is not blocked.** `v_item_stock` can go negative. The UI reads `quantity_available` and refuses. PHP must repeat the check inside a transaction (query below).
2. **Nothing sets `completed`.** The UI sets it when the last tool line of an approved request gets `returned_at`, and right away when an approved request has no tools (consumables only). `v_open_loans` only lists `approved` requests, so a request must never be `completed` while a tool is still out. The UI guarantees that.
3. **Advisers need a `student_id`.** The member trigger requires one. The sample adviser uses a faculty number (`FAC-2019-014`) in `student_id`. Ask Rico whether to relax the trigger for the Adviser role or rename the column.
4. **Duplicate visitors.** `person` has no unique key for people without a student ID. The kiosk looks up `contact_number` first and reuses that row when the full name matches. Another name on the same number is refused. People > Add also refuses a contact number that is already saved. Optional fix: `UNIQUE (contact_number)` or an index on it.
5. **No unit column.** `quantity_total` is a bare number. The item form asks to put the unit in the name ("Solder wire 0.8 mm spool").
6. **Restocks only count for consumables.** `v_item_stock` ignores `restock` rows for tools, so the Restock form lists consumables only. For tools, edit `quantity_total`.
7. **Editing a consumable's `quantity_total` rewrites history** (it is the opening count). The form says so and steers to Restock.
8. **No officer login.** No table holds passwords. The prototype assumes the signed-in officer is person #2 (`ME` in app.js). The PHP rebuild needs a `password_hash` column on `member` (or an `account` table) and a session. The kiosk runs without login and should hide the officer links.
9. **No "release" step.** Approval is the hand-over: `v_open_loans.borrowed_at` is `decided_at`. The Requests page says so.
10. **Forgotten sign-outs.** Rows from earlier days with `time_out IS NULL` stay open forever. The kiosk only lists today's open rows. Attendance > "Forgot to sign out" lets an officer set the real time. The next kiosk sign-in still works and mentions it.
11. **Inactive requesters.** The FK only needs a `member` row, so an inactive member's pending request could be approved. The UI blocks it.

## Per page: tables, views and the SQL a PHP rebuild needs

Use prepared statements (`$stmt = $conn->prepare(...); $stmt->bind_param(...)`) for every `?`. Escape all output with `htmlspecialchars()` (the prototype's `esc()`). `?me` = the signed-in officer's `person_id` from the session.

### Shared header (`header.php`)
```sql
-- pending badge
SELECT COUNT(*) FROM item_request WHERE status = 'pending';
-- signed-in officer
SELECT p.first_name, p.last_name, r.name AS role, r.can_approve, m.is_active
FROM member m JOIN person p ON p.person_id = m.person_id JOIN role r ON r.role_id = m.role_id
WHERE m.person_id = ?;
```

### index.html (kiosk): `person`, `member`, `role`, `purpose`, `attendance`
```sql
SELECT purpose_id, name FROM purpose ORDER BY purpose_id;
-- student lookup: full number, or the 5 middle digits
SELECT p.person_id, p.first_name, p.last_name, r.name AS role
FROM person p LEFT JOIN member m ON m.person_id = p.person_id LEFT JOIN role r ON r.role_id = m.role_id
WHERE p.student_id = ? OR SUBSTRING_INDEX(SUBSTRING_INDEX(p.student_id, '-', 2), '-', -1) = ?;
-- visitor lookup before inserting
SELECT person_id, student_id, first_name, last_name FROM person WHERE contact_number = ?;
INSERT INTO person (student_id, first_name, last_name, contact_number, affiliation) VALUES (NULL, ?, ?, ?, ?);
-- block double sign-in
SELECT attendance_id, time_in FROM attendance WHERE person_id = ? AND time_out IS NULL AND DATE(time_in) = CURDATE();
-- mention an older unclosed sign-in
SELECT time_in FROM attendance WHERE person_id = ? AND time_out IS NULL AND DATE(time_in) < CURDATE();
INSERT INTO attendance (person_id, purpose_id) VALUES (?, ?);          -- time_in defaults to NOW()
-- In the HQ now
SELECT a.attendance_id, p.first_name, p.last_name, p.student_id, pu.name AS purpose, a.time_in,
       (m.person_id IS NOT NULL) AS is_member
FROM attendance a JOIN person p ON p.person_id = a.person_id JOIN purpose pu ON pu.purpose_id = a.purpose_id
LEFT JOIN member m ON m.person_id = a.person_id
WHERE a.time_out IS NULL AND DATE(a.time_in) = CURDATE() ORDER BY a.time_in;
UPDATE attendance SET time_out = NOW() WHERE attendance_id = ? AND time_out IS NULL;
-- Undo (prototype only, within 7 s)
UPDATE attendance SET time_out = NULL WHERE attendance_id = ?;
```

### dashboard.html: `attendance`, `item_request`, `v_open_loans`, `v_low_stock`
```sql
SELECT COUNT(*) FROM attendance WHERE time_out IS NULL AND DATE(time_in) = CURDATE();   -- In the HQ now
SELECT COUNT(*) FROM item_request WHERE status = 'pending';                               -- Pending
SELECT COUNT(*) FROM v_open_loans WHERE is_overdue = 1;                                   -- Overdue tools (lines)
SELECT COUNT(*) FROM v_low_stock;                                                          -- Low stock
SELECT COUNT(*) FROM attendance WHERE DATE(time_in) = CURDATE();                          -- Sign-ins today
SELECT COUNT(*) FROM attendance WHERE time_out IS NULL AND DATE(time_in) < CURDATE();     -- never signed out
-- Needs an officer
SELECT request_id, first_name, last_name, item_name, quantity, due_date, DATEDIFF(CURDATE(), due_date) AS days_late
FROM v_open_loans WHERE is_overdue = 1 ORDER BY due_date;
SELECT q.request_id, q.requested_at, p.first_name FROM item_request q JOIN person p ON p.person_id = q.requested_by
WHERE q.status = 'pending' ORDER BY q.requested_at;
SELECT item_id, name, item_type, quantity_available, reorder_level FROM v_low_stock ORDER BY quantity_available;
-- In the HQ now table: same query as the kiosk list
```

### attendance.html: `attendance`, `person`, `purpose`, `member`, `role`
```sql
SELECT DISTINCT DATE(time_in) AS day FROM attendance ORDER BY day DESC;    -- date filter
SELECT a.attendance_id, p.first_name, p.last_name, p.student_id, p.affiliation, r.name AS role,
       pu.name AS purpose, a.time_in, a.time_out, a.notes
FROM attendance a
JOIN person p   ON p.person_id = a.person_id
JOIN purpose pu ON pu.purpose_id = a.purpose_id
LEFT JOIN member m ON m.person_id = a.person_id
LEFT JOIN role r   ON r.role_id = m.role_id
WHERE (? = '' OR DATE(a.time_in) = ?)
  AND (? = 0  OR a.purpose_id = ?)
  AND (? = '' OR (? = 'member' AND m.person_id IS NOT NULL) OR (? = 'visitor' AND m.person_id IS NULL))
  AND (? = 0  OR a.time_out IS NULL)
ORDER BY a.time_in DESC;
-- Export CSV: same query, header('Content-Type: text/csv') and fputcsv() per row
-- Forgot to sign out
SELECT a.attendance_id, p.first_name, p.last_name, a.time_in FROM attendance a JOIN person p ON p.person_id = a.person_id
WHERE a.time_out IS NULL AND DATE(a.time_in) < CURDATE() ORDER BY a.time_in;
UPDATE attendance SET time_out = ?, notes = CONCAT_WS('; ', notes, 'Time out set by officer')
WHERE attendance_id = ? AND time_out IS NULL;              -- PHP checks time_out > time_in first; the CHECK also does
```

### people.html: `person`, `member`, `role`, `v_open_loans`
```sql
SELECT p.person_id, p.first_name, p.last_name, p.student_id, p.contact_number, p.affiliation,
       r.name AS role, m.is_active, m.email, m.joined_on,
       (SELECT COUNT(*) FROM v_open_loans l WHERE l.student_id = p.student_id) AS tools_out
FROM person p LEFT JOIN member m ON m.person_id = p.person_id LEFT JOIN role r ON r.role_id = m.role_id
WHERE CONCAT_WS(' ', p.first_name, p.last_name, p.student_id, p.contact_number, p.affiliation) LIKE ?   -- '%term%'
ORDER BY p.last_name, p.first_name;
SELECT role_id, name, can_approve FROM role ORDER BY role_id;
SELECT 1 FROM person WHERE student_id = ?;          -- duplicate student ID (also uq_person_student_id)
SELECT person_id FROM person WHERE contact_number = ?;   -- duplicate person
INSERT INTO person (student_id, first_name, last_name, contact_number, affiliation) VALUES (?, ?, ?, ?, ?);
INSERT INTO member (person_id, role_id, email, is_active, joined_on) VALUES (?, ?, ?, TRUE, ?);   -- $conn->insert_id
UPDATE member SET role_id = ?, email = ?, joined_on = ?, is_active = ? WHERE person_id = ?;
-- warning before deactivating
SELECT COUNT(*) FROM item_request WHERE requested_by = ? AND status = 'pending';
```
Note: `v_open_loans` has no `person_id`, so the "tools out" count joins on `student_id` (members always have one).

### items.html: `item`, `category`, `restock`, `request_line`, `v_item_stock`, `v_low_stock`
```sql
SELECT i.item_id, i.name, c.name AS category, i.item_type, i.quantity_total, i.reorder_level, i.is_active,
       s.quantity_available,
       COALESCE((SELECT SUM(quantity) FROM restock r WHERE r.item_id = i.item_id), 0) AS restocked,
       (s.quantity_available <= i.reorder_level AND i.is_active) AS is_low
FROM item i JOIN category c ON c.category_id = i.category_id JOIN v_item_stock s ON s.item_id = i.item_id
WHERE (? = '' OR i.name LIKE ?) AND (? = 0 OR i.category_id = ?) AND (? = '' OR i.item_type = ?)
ORDER BY i.name;
-- ?low=1 from the dashboard: same list filtered to the item_ids in v_low_stock
SELECT category_id, name FROM category ORDER BY name;
SELECT 1 FROM item WHERE name = ? AND item_id <> ?;                         -- uq_item_name
INSERT INTO item (category_id, name, item_type, quantity_total, reorder_level, is_active) VALUES (?, ?, ?, ?, ?, ?);
-- before UPDATE: type may not change once used, total may not drop below what is out
SELECT COUNT(*) FROM request_line WHERE item_id = ?;
SELECT quantity_available FROM v_item_stock WHERE item_id = ?;              -- new total - old total + this >= 0
UPDATE item SET category_id = ?, name = ?, item_type = ?, quantity_total = ?, reorder_level = ?, is_active = ? WHERE item_id = ?;
INSERT INTO restock (item_id, quantity, restocked_on, notes) VALUES (?, ?, ?, ?);   -- item must be a consumable
SELECT r.restocked_on, i.name, r.quantity, r.notes FROM restock r JOIN item i ON i.item_id = r.item_id
ORDER BY r.restocked_on DESC, r.restock_id DESC;
```

### requests.html: `item_request`, `request_line`, `item`, `person`, `member`, `v_item_stock`, `v_open_loans`
```sql
-- Pending, oldest first, with each line's stock
SELECT q.request_id, q.requested_by, q.requested_at, p.first_name, p.last_name
FROM item_request q JOIN person p ON p.person_id = q.requested_by
WHERE q.status = 'pending' ORDER BY q.requested_at;
SELECT rl.line_id, rl.item_id, i.name, i.item_type, i.is_active, rl.quantity, rl.due_date, s.quantity_available
FROM request_line rl JOIN item i ON i.item_id = rl.item_id JOIN v_item_stock s ON s.item_id = rl.item_id
WHERE rl.request_id = ?;

-- Approve (the stock check the database does not do)
START TRANSACTION;
SELECT status, requested_by FROM item_request WHERE request_id = ? FOR UPDATE;       -- must be 'pending', not ?me
SELECT is_active FROM member WHERE person_id = ?;                                   -- requester still active
SELECT rl.quantity, s.quantity_available, rl.due_date
FROM request_line rl JOIN v_item_stock s ON s.item_id = rl.item_id
WHERE rl.request_id = ?;                    -- refuse if any quantity > quantity_available or due_date < CURDATE()
UPDATE item_request SET status = 'approved', decided_by = ?, decided_at = NOW() WHERE request_id = ? AND status = 'pending';
-- consumables only: nothing to return, so finish it
UPDATE item_request q SET q.status = 'completed'
WHERE q.request_id = ? AND NOT EXISTS (SELECT 1 FROM request_line rl JOIN item i ON i.item_id = rl.item_id
                                       WHERE rl.request_id = q.request_id AND i.item_type = 'tool');
COMMIT;

-- Reject
UPDATE item_request SET status = 'rejected', decided_by = ?, decided_at = NOW(), remarks = ?
WHERE request_id = ? AND status = 'pending';

-- Tools out (overdue first)
SELECT line_id, request_id, first_name, last_name, contact_number, item_name, quantity, borrowed_at, due_date, is_overdue
FROM v_open_loans ORDER BY is_overdue DESC, due_date;
-- Mark returned, then complete the request if every tool is back
UPDATE request_line SET returned_at = NOW() WHERE line_id = ? AND returned_at IS NULL;
UPDATE item_request q SET q.status = 'completed'
WHERE q.request_id = ? AND q.status = 'approved'
  AND NOT EXISTS (SELECT 1 FROM request_line rl JOIN item i ON i.item_id = rl.item_id
                  WHERE rl.request_id = q.request_id AND i.item_type = 'tool' AND rl.returned_at IS NULL);

-- New request
SELECT m.person_id, p.first_name, p.last_name, r.name AS role
FROM member m JOIN person p ON p.person_id = m.person_id JOIN role r ON r.role_id = m.role_id
WHERE m.is_active = TRUE ORDER BY p.first_name;
SELECT i.item_id, i.name, i.item_type, s.quantity_available
FROM item i JOIN v_item_stock s ON s.item_id = i.item_id WHERE i.is_active = TRUE ORDER BY i.item_type DESC, i.name;
INSERT INTO item_request (requested_by) VALUES (?);                                   -- $conn->insert_id
INSERT INTO request_line (request_id, item_id, quantity, due_date) VALUES (?, ?, ?, ?); -- due_date NULL for consumables

-- Decided
SELECT q.request_id, rp.first_name, rp.last_name, q.requested_at, dp.first_name AS decided_first, dp.last_name AS decided_last,
       q.decided_at, q.status, q.remarks,
       GROUP_CONCAT(CONCAT(i.name, ' x', rl.quantity) SEPARATOR ', ') AS items
FROM item_request q
JOIN person rp ON rp.person_id = q.requested_by
JOIN person dp ON dp.person_id = q.decided_by
JOIN request_line rl ON rl.request_id = q.request_id
JOIN item i ON i.item_id = rl.item_id
WHERE q.status <> 'pending'
GROUP BY q.request_id ORDER BY q.decided_at DESC;
```

### reports.html
Each report's SQL is printed on the page beside its result (8 reports: stock, open loans, overdue, low stock, attendance per day, per purpose, most borrowed or used, requests by status). Paste them into PHP as is. They only read, so no parameters are needed.

### settings.html: `role`, `purpose`, `category`
```sql
SELECT r.role_id, r.name, r.can_approve, COUNT(m.person_id) AS members
FROM role r LEFT JOIN member m ON m.role_id = r.role_id GROUP BY r.role_id ORDER BY r.role_id;
UPDATE role SET can_approve = NOT can_approve WHERE role_id = ?;
SELECT p.purpose_id, p.name, COUNT(a.attendance_id) AS used FROM purpose p LEFT JOIN attendance a ON a.purpose_id = p.purpose_id GROUP BY p.purpose_id;
SELECT c.category_id, c.name, COUNT(i.item_id) AS used FROM category c LEFT JOIN item i ON i.category_id = c.category_id GROUP BY c.category_id;
INSERT INTO purpose (name) VALUES (?);
INSERT INTO category (name) VALUES (?);
```
No deletes: these rows are referenced by foreign keys. "Reset sample data" is prototype only.

## Sample data (all made up)
9 people: 6 members (Member x2, Officer x2 with Bea Lim inactive, President, Adviser), Rina Torres (PUP student, not a member) and 2 outside visitors. 12 items (8 tools with the Angle grinder inactive, 4 consumables). Requests #1011 to #1020: 2 completed, 1 rejected, 3 approved with 5 tools out (2 overdue), 4 pending (one is yours, two are short of stock). 19 attendance rows over the last week: 6 sign-ins today with 4 still inside, plus Rina's unclosed sign-in from yesterday. Dates are relative to the day the page is first opened, so every timestamp is in order and none is in the future. Emails use `@example.com` and numbers `0917 555 01xx`.

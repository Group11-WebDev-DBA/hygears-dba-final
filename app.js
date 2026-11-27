/* =========================================================
   Hygears HQ System - shared script for all 8 pages
   The prototype keeps a copy of hygears_db in localStorage:
   one array per table, same column names as hygears.sql.
   Views (v_item_stock, v_low_stock, v_open_loans) are computed
   from the tables, never stored, exactly like the SQL views.
   In the PHP rebuild every read becomes a SELECT and every
   save becomes a prepared INSERT/UPDATE (see NOTES.md).
   ========================================================= */

document.documentElement.className = "js";

var DB_KEY = "hygears_db_v1";
var ME = 2; // person_id of the signed-in officer (PHP: $_SESSION['person_id'])
var db;

/* ---------- Dates: stored as MySQL DATE / DATETIME strings ---------- */

function pad(n) { return (n < 10 ? "0" : "") + n; }
function toDate(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
function toDateTime(d) { return toDate(d) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds()); }
function parseDT(s) {
  var p = s.split(/[- :]/);
  return new Date(+p[0], p[1] - 1, +p[2], +(p[3] || 0), +(p[4] || 0), +(p[5] || 0));
}
function today() { return toDate(new Date()); }          // CURDATE()
function now() { return toDateTime(new Date()); }         // NOW()
function addDays(dateStr, n) { var d = parseDT(dateStr); d.setDate(d.getDate() + n); return toDate(d); }
function daysBetween(a, b) { return Math.round((parseDT(b.slice(0, 10)) - parseDT(a.slice(0, 10))) / 86400000); }

var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function fmtDate(s) { if (!s) return ""; var d = parseDT(s); return DAYS[d.getDay()] + " " + d.getDate() + " " + MONTHS[d.getMonth()]; }
function fmtTime(s) { return s ? s.slice(11, 16) : ""; }
function fmtDT(s) { return s ? fmtDate(s) + " " + fmtTime(s) : ""; }

/* ---------- Small helpers ---------- */

// Escape typed text before it goes into HTML (PHP: htmlspecialchars).
function esc(text) {
  return String(text == null ? "" : text)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function $(id) { return document.getElementById(id); }
function find(table, key, value) {
  for (var i = 0; i < db[table].length; i++) if (db[table][i][key] === value) return db[table][i];
  return null;
}
function nextId(table, key) {
  var max = 0;
  db[table].forEach(function (r) { if (r[key] > max) max = r[key]; });
  return max + 1; // AUTO_INCREMENT
}
function byName(a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; }

// One table cell for the responsive tables; data-label shows as the row label on phones.
function td(label, html, cls) {
  return '<td' + (cls ? ' class="' + cls + '"' : "") + ' data-label="' + label + '"><span class="v">' + html + "</span></td>";
}
function statusLabel(kind, text) { return '<span class="status status-' + kind + '">' + text + "</span>"; }
function options(rows, valueKey, labelFn, selected) {
  return rows.map(function (r) {
    return '<option value="' + r[valueKey] + '"' + (r[valueKey] === selected ? " selected" : "") + ">" + esc(labelFn(r)) + "</option>";
  }).join("");
}

function setError(input, text) {
  var box = $(input.id + "-msg");
  input.setAttribute("aria-invalid", "true");
  if (box) box.innerHTML = '<p class="error">' + text + "</p>";
}
function clearErrors(form) {
  form.querySelectorAll("[aria-invalid]").forEach(function (el) { el.removeAttribute("aria-invalid"); });
  form.querySelectorAll("[id$='-msg']").forEach(function (el) { el.innerHTML = ""; });
}
function showMsg(box, html, type) {
  box.innerHTML = '<div class="msg' + (type === "error" ? " msg-error" : "") + '" tabindex="-1">' + html + "</div>";
  box.firstChild.focus();
}

// Inline "are you sure" step so one stray tap never approves, rejects or returns anything.
function askConfirm(host, question, yesLabel, onYes, extraHtml) {
  host.innerHTML = '<div class="confirm" role="group"><p>' + question + "</p>" + (extraHtml || "") +
    '<div class="actions"><button class="btn btn-dark" type="button" data-yes>' + yesLabel + "</button>" +
    '<button class="btn" type="button" data-no>Cancel</button></div></div>';
  host.querySelector("[data-yes]").onclick = function () { onYes(host); };
  host.querySelector("[data-no]").onclick = function () { host.innerHTML = ""; };
  host.querySelector("[data-no]").focus();
}

function toast(text, undoFn) {
  var region = $("toast-region");
  if (!region) return;
  region.innerHTML = '<div class="toast"><p>' + text + "</p>" + (undoFn ? '<button class="btn" type="button">Undo</button>' : "") + "</div>";
  if (undoFn) region.querySelector("button").onclick = function () { region.innerHTML = ""; undoFn(); };
  clearTimeout(toast.timer);
  toast.timer = setTimeout(function () { region.innerHTML = ""; }, 7000);
}

/* ---------- Storage ---------- */

function loadDb() {
  var raw = null;
  try { raw = localStorage.getItem(DB_KEY); } catch (e) { /* storage blocked: run from memory */ }
  db = raw ? JSON.parse(raw) : seedDb();
  if (!raw) saveDb();
}
function saveDb() {
  try { localStorage.setItem(DB_KEY, JSON.stringify(db)); } catch (e) { /* storage blocked */ }
}

/* ---------- Lookups that stand in for JOINs ---------- */

function person(id) { return find("person", "person_id", id); }
function fullName(p) { return p ? p.first_name + " " + p.last_name : "(unknown)"; }
function nameOf(id) { return fullName(person(id)); }
function memberOf(id) { return find("member", "person_id", id); }
function roleOf(id) { var m = memberOf(id); return m ? find("role", "role_id", m.role_id) : null; }
function item(id) { return find("item", "item_id", id); }
function request(id) { return find("item_request", "request_id", id); }
function linesOf(requestId) { return db.request_line.filter(function (l) { return l.request_id === requestId; }); }
function personType(p) {
  var r = roleOf(p.person_id);
  if (r) return r.name;
  return p.student_id ? "PUP student, not a member" : "Visitor";
}

// Same test the triggers use: an active member whose role has can_approve.
function canApprove(id) {
  var m = memberOf(id), r = roleOf(id);
  return !!(m && m.is_active && r && r.can_approve);
}

/* ---------- Views, computed the same way as hygears.sql ---------- */

// v_item_stock.quantity_available
function available(it) {
  var restocked = 0, issued = 0, out = 0;
  db.restock.forEach(function (r) { if (r.item_id === it.item_id) restocked += r.quantity; });
  db.request_line.forEach(function (l) {
    if (l.item_id !== it.item_id) return;
    var q = request(l.request_id);
    if (q.status === "approved" || q.status === "completed") {
      issued += l.quantity;
      if (!l.returned_at) out += l.quantity;
    }
  });
  return it.item_type === "consumable" ? it.quantity_total + restocked - issued : it.quantity_total - out;
}
function restockedTotal(it) {
  var sum = 0;
  db.restock.forEach(function (r) { if (r.item_id === it.item_id) sum += r.quantity; });
  return sum;
}
// v_low_stock
function lowStock() {
  return db.item.filter(function (it) {
    return it.is_active && it.reorder_level !== null && available(it) <= it.reorder_level;
  });
}
function isLow(it) { return it.is_active && it.reorder_level !== null && available(it) <= it.reorder_level; }
// v_open_loans, overdue first then by due date
function openLoans() {
  var t = today();
  return db.request_line.filter(function (l) {
    return item(l.item_id).item_type === "tool" && request(l.request_id).status === "approved" && !l.returned_at;
  }).map(function (l) {
    var q = request(l.request_id);
    return { line: l, req: q, who: person(q.requested_by), it: item(l.item_id), is_overdue: l.due_date < t };
  }).sort(function (a, b) { return a.line.due_date < b.line.due_date ? -1 : a.line.due_date > b.line.due_date ? 1 : 0; });
}
function pendingRequests() {
  return db.item_request.filter(function (q) { return q.status === "pending"; })
    .sort(function (a, b) { return a.requested_at < b.requested_at ? -1 : 1; });
}
// Open attendance rows: today's = in the HQ now; older ones = forgot to sign out
function openAttendance(todayOnly) {
  var t = today();
  return db.attendance.filter(function (a) {
    return a.time_out === null && (todayOnly ? a.time_in.slice(0, 10) === t : a.time_in.slice(0, 10) < t);
  }).sort(function (a, b) { return a.time_in < b.time_in ? -1 : 1; });
}
function signInsOn(dateStr) {
  return db.attendance.filter(function (a) { return a.time_in.slice(0, 10) === dateStr; });
}

/* ---------- Business rules for item_request.status ----------
   pending -> approved | rejected, approved -> completed. Nothing else.
   The schema allows any jump, so every status change goes through here. */

var NEXT_STATUS = { pending: ["approved", "rejected"], approved: ["completed"], rejected: [], completed: [] };

function setStatus(q, status) {
  if (NEXT_STATUS[q.status].indexOf(status) === -1) {
    throw new Error("A request cannot go from " + q.status + " to " + status + ".");
  }
  q.status = status;
}

// Reasons an officer may not decide a request. Empty list = allowed.
function decideProblems(q, approving) {
  var problems = [];
  if (q.status !== "pending") problems.push("It is already " + q.status + ".");
  if (q.requested_by === ME) problems.push("This is your own request. Another officer, the president or the adviser has to decide it (<code>chk_request_not_self</code>).");
  if (!canApprove(ME)) problems.push("Your role cannot approve requests, or your membership is inactive (<code>trg_request_approver_upd</code>).");
  if (!approving) return problems;
  var m = memberOf(q.requested_by);
  if (!m || !m.is_active) problems.push(esc(nameOf(q.requested_by)) + " is no longer an active member.");
  linesOf(q.request_id).forEach(function (l) {
    var it = item(l.item_id), avail = available(it);
    if (!it.is_active) problems.push(esc(it.name) + " is marked inactive.");
    if (l.quantity > avail) problems.push("Asks for " + l.quantity + " &times; " + esc(it.name) + " but only " + Math.max(avail, 0) + " " + (avail === 1 ? "is" : "are") + " available (<code>v_item_stock</code>).");
    if (l.due_date && l.due_date < today()) problems.push("The due date for " + esc(it.name) + " (" + fmtDate(l.due_date) + ") has already passed.");
  });
  return problems;
}

// UPDATE item_request SET status = ?, decided_by = ?, decided_at = NOW(), remarks = ?
function decide(q, status, remarks) {
  setStatus(q, status);
  q.decided_by = ME;
  q.decided_at = now();
  q.remarks = remarks || null;
  // A request with no tools has nothing to bring back, so it is finished at once.
  if (status === "approved" && !hasTools(q)) setStatus(q, "completed");
  saveDb();
}
function hasTools(q) {
  return linesOf(q.request_id).some(function (l) { return item(l.item_id).item_type === "tool"; });
}
// UPDATE request_line SET returned_at = NOW(); then complete the request if every tool is back
function markReturned(line) {
  var q = request(line.request_id);
  if (q.status !== "approved" || line.returned_at) return false;
  line.returned_at = now();
  var allBack = linesOf(q.request_id).every(function (l) {
    return item(l.item_id).item_type !== "tool" || l.returned_at;
  });
  if (allBack) setStatus(q, "completed");
  saveDb();
  return allBack;
}

/* ---------- Sample data ----------
   Built relative to the day it is first opened, so dates always run in order:
   requested_at <= decided_at <= returned_at, time_in < time_out, no future rows. */

function seedDb() {
  var T = today();
  var minsToday = new Date().getHours() * 60 + new Date().getMinutes();
  // Today's sign-ins happen "N minutes ago", squeezed if the page is opened very early.
  function ago(mins) {
    var f = Math.min(1, Math.max(0, (minsToday - 2) / 160));
    return toDateTime(new Date(Date.now() - Math.round(mins * f) * 60000 - 1000));
  }
  function at(dayOffset, hhmm) { return addDays(T, dayOffset) + " " + hhmm + ":00"; }

  var d = {};
  d.role = [
    { role_id: 1, name: "Member", can_approve: false },
    { role_id: 2, name: "Officer", can_approve: true },
    { role_id: 3, name: "President", can_approve: true },
    { role_id: 4, name: "Adviser", can_approve: true }
  ];
  d.purpose = ["Meeting", "Project work", "Workshop", "Tool use", "Study", "Visit"].map(function (n, i) { return { purpose_id: i + 1, name: n }; });
  d.category = ["Hand tools", "Power tools", "Electronics", "Measuring instruments", "Cutting consumables", "Soldering consumables"].map(function (n, i) { return { category_id: i + 1, name: n }; });

  d.person = [
    { person_id: 1, student_id: "2023-00101-MN-0", first_name: "Mika", last_name: "Santos", contact_number: "09175550101", affiliation: null },
    { person_id: 2, student_id: "2022-00214-MN-0", first_name: "Paolo", last_name: "Reyes", contact_number: "09175550102", affiliation: null },
    { person_id: 3, student_id: "2021-00330-MN-0", first_name: "Andrea", last_name: "Cruz", contact_number: "09175550103", affiliation: null },
    { person_id: 4, student_id: "2024-00418-MN-0", first_name: "Jun", last_name: "Bautista", contact_number: "09175550104", affiliation: null },
    { person_id: 5, student_id: "2022-00522-MN-0", first_name: "Bea", last_name: "Lim", contact_number: "09175550105", affiliation: null },
    { person_id: 6, student_id: "FAC-2019-014", first_name: "Rafael", last_name: "Dizon", contact_number: "09175550106", affiliation: "PUP faculty" },
    { person_id: 7, student_id: "2024-00655-MN-0", first_name: "Rina", last_name: "Torres", contact_number: "09175550107", affiliation: null },
    { person_id: 8, student_id: null, first_name: "Carlo", last_name: "Navarro", contact_number: "09175550108", affiliation: "TUP Manila" },
    { person_id: 9, student_id: null, first_name: "Ben", last_name: "Ocampo", contact_number: "09175550109", affiliation: "Mapua University" }
  ];
  d.member = [
    { person_id: 1, role_id: 1, email: "mika.santos@example.com", is_active: true, joined_on: "2025-08-18" },
    { person_id: 2, role_id: 2, email: "paolo.reyes@example.com", is_active: true, joined_on: "2024-08-19" },
    { person_id: 3, role_id: 3, email: "andrea.cruz@example.com", is_active: true, joined_on: "2023-08-21" },
    { person_id: 4, role_id: 1, email: "jun.bautista@example.com", is_active: true, joined_on: "2025-09-01" },
    { person_id: 5, role_id: 2, email: "bea.lim@example.com", is_active: false, joined_on: "2024-08-19" },
    { person_id: 6, role_id: 4, email: "rafael.dizon@example.com", is_active: true, joined_on: "2023-06-01" }
  ];

  d.item = [
    [1, 1, "Torque wrench set", "tool", 2, null, true],
    [2, 1, "Hex key set", "tool", 3, null, true],
    [3, 2, "Cordless drill", "tool", 2, null, true],
    [4, 2, "Angle grinder", "tool", 1, null, false],
    [5, 3, "Bench power supply", "tool", 1, null, true],
    [6, 4, "Digital multimeter", "tool", 3, null, true],
    [7, 4, "Vernier caliper", "tool", 2, null, true],
    [8, 3, "Soldering iron 60 W", "tool", 3, null, true],
    [9, 5, "Cutting disc 4 in", "consumable", 12, 10, true],
    [10, 5, "Sandpaper sheet 120 grit", "consumable", 25, 15, true],
    [11, 6, "Solder wire 0.8 mm spool", "consumable", 2, 2, true],
    [12, 6, "Flux paste tub", "consumable", 3, 1, true]
  ].map(function (r) {
    return { item_id: r[0], category_id: r[1], name: r[2], item_type: r[3], quantity_total: r[4], reorder_level: r[5], is_active: r[6] };
  });
  d.restock = [
    { restock_id: 1, item_id: 10, quantity: 20, restocked_on: addDays(T, -10), notes: null },
    { restock_id: 2, item_id: 11, quantity: 1, restocked_on: addDays(T, -4), notes: null }
  ];

  function req(id, by, reqAt, status, decBy, decAt, remarks) {
    return { request_id: id, requested_by: by, decided_by: decBy, requested_at: reqAt, decided_at: decAt, status: status, remarks: remarks };
  }
  d.item_request = [
    req(1011, 1, at(-9, "10:00"), "completed", 2, at(-9, "13:00"), null),
    req(1012, 4, at(-8, "09:00"), "rejected", 3, at(-8, "11:00"), "Grinder is out for repair"),
    req(1013, 3, at(-6, "09:30"), "approved", 2, at(-6, "10:12"), null),
    req(1014, 4, at(-3, "14:00"), "approved", 3, at(-3, "14:30"), null),
    req(1015, 1, at(-5, "09:00"), "approved", 3, at(-5, "09:40"), null),
    req(1016, 5, at(-7, "13:00"), "completed", 2, at(-7, "13:40"), null),
    req(1017, 1, at(-1, "16:10"), "pending", null, null, null),
    req(1018, 4, at(-1, "17:30"), "pending", null, null, null),
    req(1019, 2, at(-1, "15:00"), "pending", null, null, null),
    req(1020, 3, at(-1, "17:05"), "pending", null, null, null)
  ];
  var lineId = 2001;
  function line(reqId, itemId, qty, due, returned) {
    return { line_id: lineId++, request_id: reqId, item_id: itemId, quantity: qty, due_date: due, returned_at: returned };
  }
  d.request_line = [
    line(1011, 9, 6, null, null),
    line(1011, 10, 5, null, null),
    line(1012, 4, 1, addDays(T, -6), null),
    line(1013, 1, 1, addDays(T, -1), null),
    line(1013, 2, 1, addDays(T, 2), null),
    line(1014, 3, 1, addDays(T, 1), null),
    line(1014, 6, 2, addDays(T, 1), null),
    line(1015, 3, 1, addDays(T, -2), null),
    line(1016, 8, 1, addDays(T, -5), at(-5, "16:00")),
    line(1016, 11, 1, null, null),
    line(1016, 12, 1, null, null),
    line(1017, 7, 1, addDays(T, 2), null),
    line(1017, 10, 5, null, null),
    line(1018, 6, 2, addDays(T, 2), null),
    line(1018, 11, 1, null, null),
    line(1019, 1, 1, addDays(T, 3), null),
    line(1020, 9, 10, null, null)
  ];

  var rows = [
    [1, 2, at(-6, "13:00"), at(-6, "17:20"), null],
    [3, 1, at(-6, "15:00"), at(-6, "17:00"), "Officers' meeting"],
    [2, 1, at(-6, "15:00"), at(-6, "17:00"), "Officers' meeting"],
    [4, 4, at(-5, "09:00"), at(-5, "11:30"), null],
    [1, 5, at(-5, "13:00"), at(-5, "15:00"), null],
    [9, 6, at(-4, "10:00"), at(-4, "10:50"), "Visited with a friend from Hygears"],
    [4, 2, at(-3, "13:00"), at(-3, "17:00"), null],
    [2, 2, at(-3, "14:00"), at(-3, "16:30"), null],
    [6, 1, at(-2, "10:00"), at(-2, "11:00"), null],
    [3, 1, at(-2, "10:00"), at(-2, "11:30"), null],
    [1, 2, at(-1, "13:00"), at(-1, "17:30"), null],
    [7, 5, at(-1, "14:00"), null, null],
    [2, 1, at(-1, "16:00"), at(-1, "17:00"), null],
    [2, 1, ago(150), null, null],
    [1, 2, ago(140), ago(40), null],
    [8, 3, ago(130), null, "Guest for the soldering workshop"],
    [7, 5, ago(120), ago(60), null],
    [4, 4, ago(110), null, null],
    [3, 1, ago(95), null, null]
  ];
  d.attendance = rows.map(function (r, i) {
    return { attendance_id: i + 1, person_id: r[0], purpose_id: r[1], time_in: r[2], time_out: r[3], notes: r[4] };
  });
  d.seeded_on = T;
  return d;
}

/* ---------- Shared header: signed-in officer + pending badge ---------- */

function initHeader() {
  var who = document.querySelector(".who");
  var r = roleOf(ME);
  if (who) who.innerHTML = "Signed in as <strong>" + esc(nameOf(ME)) + "</strong><br>" + esc(r ? r.name : "No role") + (canApprove(ME) ? ", can approve" : ", cannot approve");
  var badge = document.querySelector(".nav .count");
  var n = pendingRequests().length;
  if (badge) {
    badge.hidden = n === 0;
    badge.innerHTML = n + '<span class="visually-hidden"> pending</span>';
  }
  var btn = document.querySelector(".menu-btn"), nav = $("nav");
  if (btn && nav) {
    btn.onclick = function () {
      var open = nav.classList.toggle("open");
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    };
  }
}

/* =========================================================
   index.html: door kiosk
   ========================================================= */

function initKiosk() {
  var form = $("signin-form"), done = $("signin-done");
  var resetTimer = null;

  function tick() {
    var d = new Date();
    $("clock-time").textContent = pad(d.getHours()) + ":" + pad(d.getMinutes());
    $("clock-date").textContent = fmtDate(toDate(d));
  }
  tick();
  setInterval(tick, 15000);

  $("purposes").insertAdjacentHTML("beforeend", db.purpose.map(function (p) {
    return '<label class="tile"><input type="radio" name="purpose_id" value="' + p.purpose_id + '"><span>' + esc(p.name) + "</span></label>";
  }).join("") + '<div id="k-purpose-msg"></div>');

  function kind() { return form.querySelector("input[name=kind]:checked").value; }
  form.querySelectorAll("input[name=kind]").forEach(function (r) {
    r.onchange = function () {
      $("student-fields").hidden = kind() !== "student";
      $("visitor-fields").hidden = kind() !== "visitor";
      $("already").hidden = true;
      clearErrors(form);
    };
  });

  // Full student number, or just the 5 middle digits (2023-00101-MN-0 -> 00101)
  function lookup(text) {
    var t = text.trim().toUpperCase();
    if (!t) return [];
    return db.person.filter(function (p) {
      if (!p.student_id) return false;
      var sid = p.student_id.toUpperCase();
      return sid === t || (/^\d{5}$/.test(t) && sid.split("-")[1] === t);
    });
  }
  $("k-sid").oninput = function () {
    var hits = lookup(this.value), box = $("k-sid-match");
    if (hits.length === 1) box.textContent = "\u2713 " + fullName(hits[0]) + ", " + personType(hits[0]);
    else if (hits.length > 1) box.textContent = "More than one match. Type the full student number.";
    else box.textContent = "";
  };

  function insideRow(personId) {
    return openAttendance(true).filter(function (a) { return a.person_id === personId; })[0];
  }

  form.onsubmit = function (e) {
    e.preventDefault();
    clearErrors(form);
    $("already").hidden = true;
    var purpose = form.querySelector("input[name=purpose_id]:checked");
    var p = null, isNew = false, ok = true;

    if (kind() === "student") {
      var input = $("k-sid"), hits = lookup(input.value);
      if (!input.value.trim()) { setError(input, "Type your student number."); ok = false; }
      else if (hits.length !== 1) {
        setError(input, hits.length ? "More than one match. Type the full student number." :
          "No one with that student number. Check it, or ask an officer to add you on People. First time and not a member? Choose Visitor.");
        ok = false;
      } else p = hits[0];
    } else {
      var f = $("k-first"), l = $("k-last"), c = $("k-contact"), a = $("k-aff");
      var digits = c.value.replace(/[\s-]/g, "");
      if (!f.value.trim()) { setError(f, "Type your first name."); ok = false; }
      if (!l.value.trim()) { setError(l, "Type your last name."); ok = false; }
      if (!/^09\d{9}$/.test(digits)) { setError(c, "Use an 11-digit mobile number that starts with 09."); ok = false; }
      if (ok) {
        // Reuse the visitor's earlier person row instead of creating a duplicate.
        var same = db.person.filter(function (x) { return x.contact_number === digits; })[0];
        if (same && same.student_id) { setError(c, "This number belongs to a PUP student profile. Choose PUP student and type your student number."); ok = false; }
        else if (same && (same.first_name + " " + same.last_name).toLowerCase() !== (f.value.trim() + " " + l.value.trim()).toLowerCase()) {
          setError(c, "This number is saved under another name. Use your own number, or ask an officer."); ok = false;
        } else if (same) p = same;
        else {
          p = { person_id: nextId("person", "person_id"), student_id: null, first_name: f.value.trim(), last_name: l.value.trim(), contact_number: digits, affiliation: a.value.trim() || null };
          isNew = true;
        }
      }
    }
    if (!purpose) { $("k-purpose-msg").innerHTML = '<p class="error">Pick why you are here.</p>'; ok = false; }
    if (!ok) { var bad = form.querySelector("[aria-invalid=true]"); if (bad) bad.focus(); return; }

    var open = insideRow(p.person_id);
    if (open) {
      $("already-text").textContent = fullName(p) + " signed in at " + fmtTime(open.time_in) + " and has not signed out yet.";
      $("already").hidden = false;
      $("already-go").onclick = function () { flashRow(open.attendance_id); };
      $("already-go").focus();
      return;
    }
    var forgot = openAttendance(false).filter(function (x) { return x.person_id === p.person_id; })[0];

    if (isNew) db.person.push(p);
    var row = { attendance_id: nextId("attendance", "attendance_id"), person_id: p.person_id, purpose_id: +purpose.value, time_in: now(), time_out: null, notes: null };
    db.attendance.push(row);
    saveDb();

    $("done-name").textContent = "Welcome, " + p.first_name;
    $("done-detail").innerHTML = "Signed in at <strong>" + fmtTime(row.time_in) + "</strong> for " + esc(find("purpose", "purpose_id", row.purpose_id).name) + "." +
      (isNew ? " Saved as a visitor (no student ID)." : "") +
      (forgot ? "<br>Your sign-in on " + fmtDate(forgot.time_in) + " was never closed. An officer will fix it." : "");
    form.hidden = true;
    done.hidden = false;
    done.focus();
    renderInside();
    resetTimer = setTimeout(resetForm, 8000);
  };

  function resetForm() {
    clearTimeout(resetTimer);
    form.reset();
    clearErrors(form);
    $("k-sid-match").textContent = "";
    $("student-fields").hidden = false;
    $("visitor-fields").hidden = true;
    done.hidden = true;
    form.hidden = false;
    $("k-sid").focus();
  }
  $("done-next").onclick = resetForm;

  function flashRow(id) {
    var li = document.querySelector('[data-att="' + id + '"]');
    if (!li) return;
    li.classList.add("flash");
    li.scrollIntoView({ block: "center" });
    li.querySelector("button").focus();
  }

  function renderInside() {
    var rows = openAttendance(true);
    $("inside-count").textContent = "(" + rows.length + ")";
    $("jump-count").textContent = rows.length + " inside";
    $("inside-empty").hidden = rows.length > 0;
    $("inside-list").innerHTML = rows.map(function (a) {
      var p = person(a.person_id);
      return '<li data-att="' + a.attendance_id + '"><div class="person"><strong>' + esc(fullName(p)) +
        (memberOf(p.person_id) ? "" : ' <span class="tag">' + (p.student_id ? "PUP student" : "visitor") + "</span>") + "</strong>" +
        "<span>" + esc(find("purpose", "purpose_id", a.purpose_id).name) + " &middot; in <span class=\"mono\">" + fmtTime(a.time_in) + "</span></span></div>" +
        '<button class="btn btn-dark" type="button" data-out="' + a.attendance_id + '">Sign out<span class="visually-hidden"> ' + esc(fullName(p)) + "</span></button></li>";
    }).join("");
  }

  // UPDATE attendance SET time_out = NOW() WHERE attendance_id = ? AND time_out IS NULL
  $("inside-list").onclick = function (e) {
    var b = e.target.closest("[data-out]");
    if (!b) return;
    var a = find("attendance", "attendance_id", +b.getAttribute("data-out"));
    var t = now();
    if (t <= a.time_in) { toast("Signed in a moment ago. Try again in a second."); return; } // chk_attendance_times
    a.time_out = t;
    saveDb();
    renderInside();
    toast("Signed out " + esc(nameOf(a.person_id)) + " at " + fmtTime(t) + ". Thanks!", function () {
      a.time_out = null;
      saveDb();
      renderInside();
    });
  };
  renderInside();
}

/* =========================================================
   dashboard.html
   ========================================================= */

function initDashboard() {
  var inside = openAttendance(true), pending = pendingRequests();
  var loans = openLoans(), overdue = loans.filter(function (l) { return l.is_overdue; });
  var low = lowStock(), todayRows = signInsOn(today());

  $("today-line").textContent = fmtDate(today()) + " \u00b7 as of " + fmtTime(now());
  $("s-inside").textContent = inside.length;
  $("s-pending").textContent = pending.length;
  $("s-overdue").textContent = overdue.length;
  $("s-low").textContent = low.length;
  $("s-today").textContent = todayRows.length;
  ["s-pending", "s-overdue", "s-low"].forEach(function (id) {
    $(id).parentNode.classList.toggle("needs", +$(id).textContent > 0);
  });

  var todo = [];
  overdue.forEach(function (l) {
    var late = daysBetween(l.line.due_date, today());
    todo.push('<tr class="flag">' + td("What", esc(l.it.name) + " &times;" + l.line.quantity + '<span class="sub">Request <span class="mono">#' + l.req.request_id + "</span>, due " + fmtDate(l.line.due_date) + "</span>", "lead") +
      td("Who", esc(fullName(l.who))) + td("Status", statusLabel("alert", "Overdue " + late + (late === 1 ? " day" : " days"))) +
      '<td class="act"><a class="btn" href="requests.html#loans">See loan</a></td></tr>');
  });
  if (pending.length) {
    todo.push("<tr>" + td("What", pending.length + (pending.length === 1 ? " request waiting" : " requests waiting") + '<span class="sub">Oldest: <span class="mono">#' + pending[0].request_id + "</span>, " + fmtDT(pending[0].requested_at) + "</span>", "lead") +
      td("Who", esc(pending.map(function (q) { return person(q.requested_by).first_name; }).join(", "))) + td("Status", statusLabel("wait", "Pending")) +
      '<td class="act"><a class="btn btn-primary" href="requests.html#pending">Review requests</a></td></tr>');
  }
  low.forEach(function (it) {
    todo.push('<tr class="flag">' + td("What", esc(it.name) + '<span class="sub">' + available(it) + " available, reorder at " + it.reorder_level + "</span>", "lead") +
      td("Who", "Inventory") + td("Status", statusLabel("alert", "Low stock")) +
      '<td class="act"><a class="btn" href="items.html?restock=' + it.item_id + '#restock">' + (it.item_type === "consumable" ? "Restock" : "See item") + "</a></td></tr>");
  });
  $("todo-body").innerHTML = todo.join("") || '<tr><td class="empty" colspan="4">Nothing needs an officer right now.</td></tr>';

  $("inside-body").innerHTML = inside.map(function (a) {
    var p = person(a.person_id);
    return "<tr>" + td("Name", esc(fullName(p)) + (memberOf(p.person_id) ? "" : ' <span class="tag">' + (p.student_id ? "PUP student" : "visitor") + "</span>"), "lead") +
      td("Purpose", esc(find("purpose", "purpose_id", a.purpose_id).name)) + td("time_in", fmtTime(a.time_in), "num") + "</tr>";
  }).join("") || '<tr><td class="empty" colspan="3">Nobody is in the HQ right now.</td></tr>';

  var forgot = openAttendance(false).length;
  $("forgot-line").hidden = forgot === 0;
  $("forgot-line").innerHTML = statusLabel("alert", forgot + (forgot === 1 ? " sign-in" : " sign-ins") + " from earlier days never signed out.") + ' <a href="attendance.html#forgot">Close them</a>';
}

/* =========================================================
   attendance.html
   ========================================================= */

function initAttendance() {
  var f = $("att-filters");
  var dates = [];
  db.attendance.forEach(function (a) { var dd = a.time_in.slice(0, 10); if (dates.indexOf(dd) === -1) dates.push(dd); });
  if (dates.indexOf(today()) === -1) dates.push(today());
  dates.sort().reverse();
  $("f-date").innerHTML = '<option value="">All dates</option>' + dates.map(function (dd) {
    return '<option value="' + dd + '"' + (dd === today() ? " selected" : "") + ">" + (dd === today() ? "Today, " : "") + fmtDate(dd) + "</option>";
  }).join("");
  $("f-purpose").innerHTML = '<option value="">All purposes</option>' + options(db.purpose, "purpose_id", function (p) { return p.name; });

  function filtered() {
    var dd = $("f-date").value, pu = +$("f-purpose").value || 0, who = $("f-who").value, inside = $("f-inside").checked;
    return db.attendance.filter(function (a) {
      if (dd && a.time_in.slice(0, 10) !== dd) return false;
      if (pu && a.purpose_id !== pu) return false;
      var isMember = !!memberOf(a.person_id);
      if (who === "member" && !isMember) return false;
      if (who === "visitor" && isMember) return false;
      if (inside && a.time_out !== null) return false;
      return true;
    }).sort(function (a, b) { return a.time_in < b.time_in ? 1 : -1; });
  }

  function render() {
    var rows = filtered(), t = today();
    $("att-count").textContent = rows.length + (rows.length === 1 ? " entry" : " entries");
    $("att-body").innerHTML = rows.map(function (a) {
      var p = person(a.person_id), out;
      if (a.time_out) out = '<span class="mono">' + fmtTime(a.time_out) + "</span>";
      else if (a.time_in.slice(0, 10) === t) out = statusLabel("in", "Still inside");
      else out = statusLabel("alert", "Never signed out");
      return '<tr' + (!a.time_out && a.time_in.slice(0, 10) < t ? ' class="flag"' : "") + ">" +
        td("attendance_id", a.attendance_id, "id") + td("Name", esc(fullName(p)), "lead") +
        td("Type", esc(personType(p)) + (p.affiliation && !memberOf(p.person_id) ? '<span class="sub">' + esc(p.affiliation) + "</span>" : "")) +
        td("purpose", esc(find("purpose", "purpose_id", a.purpose_id).name)) +
        td("Date", fmtDate(a.time_in)) + td("time_in", '<span class="mono">' + fmtTime(a.time_in) + "</span>") +
        td("time_out", out) + td("notes", a.notes ? esc(a.notes) : '<span class="muted">None</span>') + "</tr>";
    }).join("") || '<tr><td class="empty" colspan="8">No entries match these filters. Try "All dates".</td></tr>';
  }
  f.onchange = render;
  f.onreset = function () { setTimeout(function () { $("f-date").value = ""; render(); }, 0); };

  // Export what is on screen. PHP: header('Content-Type: text/csv') + fputcsv per row.
  $("export-btn").onclick = function () {
    var lines = [["attendance_id", "first_name", "last_name", "student_id", "purpose", "time_in", "time_out", "notes"]];
    filtered().forEach(function (a) {
      var p = person(a.person_id);
      lines.push([a.attendance_id, p.first_name, p.last_name, p.student_id || "", find("purpose", "purpose_id", a.purpose_id).name, a.time_in, a.time_out || "", a.notes || ""]);
    });
    var csv = lines.map(function (r) { return r.map(function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(","); }).join("\r\n");
    var link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    link.download = "attendance-" + ($("f-date").value || "all") + ".csv";
    link.click();
  };

  // Rows from earlier days with no time_out: an officer sets the real leaving time.
  function renderForgot() {
    var rows = openAttendance(false);
    $("forgot-count").textContent = "(" + rows.length + ")";
    $("forgot-body").innerHTML = rows.map(function (a) {
      return "<tr>" + td("attendance_id", a.attendance_id, "id") + td("Name", esc(nameOf(a.person_id)), "lead") +
        td("time_in", fmtDT(a.time_in)) +
        '<td class="act" data-label="time_out"><span class="v"><label class="visually-hidden" for="fo-' + a.attendance_id + '">Time out for ' + esc(nameOf(a.person_id)) + "</label>" +
        '<input type="time" id="fo-' + a.attendance_id + '" value="' + "17:00" + '"> <button class="btn" type="button" data-close="' + a.attendance_id + '">Set time out</button></span>' +
        '<div id="fo-' + a.attendance_id + '-msg"></div></td></tr>';
    }).join("") || '<tr><td class="empty" colspan="4">Every earlier sign-in has a time out.</td></tr>';
  }
  // UPDATE attendance SET time_out = ?, notes = 'Time out set by officer' WHERE attendance_id = ?
  $("forgot-body").onclick = function (e) {
    var b = e.target.closest("[data-close]");
    if (!b) return;
    var a = find("attendance", "attendance_id", +b.getAttribute("data-close"));
    var input = $("fo-" + a.attendance_id);
    if (!/^\d\d:\d\d$/.test(input.value)) { setError(input, "Enter a time."); return; }
    var out = a.time_in.slice(0, 10) + " " + input.value + ":00";
    if (out <= a.time_in) { setError(input, "Must be later than the sign-in at " + fmtTime(a.time_in) + " (chk_attendance_times)."); return; }
    a.time_out = out;
    a.notes = (a.notes ? a.notes + "; " : "") + "Time out set by officer";
    saveDb();
    renderForgot();
    render();
    toast("Closed entry #" + a.attendance_id + " at " + fmtTime(out) + ".");
  };
  if (location.hash === "#forgot") $("f-date").value = "";
  render();
  renderForgot();
}

/* =========================================================
   people.html
   ========================================================= */

function initPeople() {
  var selected = null; // person_id open in the member form

  $("pf-role").innerHTML = options(db.role, "role_id", function (r) { return r.name; }, 1);
  $("m-role").innerHTML = options(db.role, "role_id", function (r) { return r.name + (r.can_approve ? " (can approve)" : ""); });

  function render() {
    var q = $("p-search").value.trim().toLowerCase(), type = $("p-type").value;
    var rows = db.person.filter(function (p) {
      var m = memberOf(p.person_id);
      if (type === "member" && !m) return false;
      if (type === "inactive" && !(m && !m.is_active)) return false;
      if (type === "visitor" && m) return false;
      if (!q) return true;
      return (fullName(p) + " " + (p.student_id || "") + " " + p.contact_number + " " + (p.affiliation || "")).toLowerCase().indexOf(q) !== -1;
    }).sort(function (a, b) { return a.last_name < b.last_name ? -1 : 1; });
    $("p-count").textContent = rows.length + " of " + db.person.length + " people";
    $("p-body").innerHTML = rows.map(function (p) {
      var m = memberOf(p.person_id), status, action;
      if (m) {
        status = m.is_active ? statusLabel("ok", "Active") : statusLabel("off", "Inactive");
        action = '<button class="btn" type="button" data-edit="' + p.person_id + '">Edit membership</button>';
      } else if (p.student_id) {
        status = '<span class="muted">Not a member</span>';
        action = '<button class="btn" type="button" data-edit="' + p.person_id + '">Make member</button>';
      } else {
        status = '<span class="muted">Visitor</span>';
        action = '<span class="hint">Needs a student ID to become a member</span>';
      }
      var loans = openLoans().filter(function (l) { return l.who.person_id === p.person_id; }).length;
      return "<tr>" + td("person_id", p.person_id, "id") +
        td("Name", esc(fullName(p)) + (p.person_id === ME ? ' <span class="tag">you</span>' : ""), "lead") +
        td("student_id", p.student_id ? '<span class="mono">' + esc(p.student_id) + "</span>" : '<span class="muted">NULL</span>') +
        td("role", esc(m ? roleOf(p.person_id).name : p.affiliation || "None") + (loans ? '<span class="sub">' + loans + (loans === 1 ? " tool" : " tools") + " out</span>" : "")) +
        td("contact_number", '<span class="mono">' + esc(p.contact_number) + "</span>") +
        td("is_active", status) + '<td class="act">' + action + "</td></tr>";
    }).join("") || '<tr><td class="empty" colspan="7">No one matches. Check the spelling or add the person below.</td></tr>';
  }
  $("p-filters").oninput = render;
  $("p-filters").onsubmit = function (e) { e.preventDefault(); };

  // Member form: INSERT INTO member or UPDATE member for the chosen person
  $("p-body").onclick = function (e) {
    var b = e.target.closest("[data-edit]");
    if (!b) return;
    openMemberForm(+b.getAttribute("data-edit"));
  };
  function openMemberForm(id) {
    var p = person(id), m = memberOf(id);
    selected = id;
    $("member-panel").hidden = false;
    $("member-title").textContent = (m ? "Edit membership: " : "Make member: ") + fullName(p);
    $("member-source").textContent = m ? "UPDATE member" : "INSERT INTO member";
    $("m-role").value = m ? m.role_id : 1;
    $("m-email").value = m && m.email ? m.email : "";
    $("m-joined").value = m ? m.joined_on : today();
    $("m-active").checked = m ? m.is_active : true;
    $("m-active-row").hidden = !m;
    $("m-result").innerHTML = "";
    clearErrors($("member-form"));
    $("member-panel").scrollIntoView({ block: "start" });
    $("m-role").focus();
  }
  $("m-cancel").onclick = function () { $("member-panel").hidden = true; selected = null; };
  $("member-form").onsubmit = function (e) {
    e.preventDefault();
    var form = this, p = person(selected), m = memberOf(selected);
    clearErrors(form);
    var email = $("m-email").value.trim(), joined = $("m-joined").value, ok = true;
    if (!p.student_id) { showMsg($("m-result"), "A member must have a student ID (<code>trg_member_requires_student_id_ins</code>).", "error"); return; }
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { setError($("m-email"), "Check the email address."); ok = false; }
    if (!joined) { setError($("m-joined"), "Pick the date they joined."); ok = false; }
    else if (joined > today()) { setError($("m-joined"), "Joined on cannot be in the future."); ok = false; }
    if (!ok) return;
    var active = m ? $("m-active").checked : true;
    var warn = "";
    if (m && m.is_active && !active) {
      var loans = openLoans().filter(function (l) { return l.who.person_id === selected; }).length;
      var pend = pendingRequests().filter(function (q) { return q.requested_by === selected; }).length;
      if (loans) warn += " They still have " + loans + (loans === 1 ? " tool" : " tools") + " out.";
      if (pend) warn += " Their " + pend + " pending " + (pend === 1 ? "request" : "requests") + " can no longer be approved.";
    }
    if (!m) { m = { person_id: selected }; db.member.push(m); }
    m.role_id = +$("m-role").value;
    m.email = email || null;
    m.joined_on = joined;
    m.is_active = active;
    saveDb();
    initHeader();
    render();
    showMsg($("m-result"), "<strong>Saved.</strong> " + esc(fullName(p)) + " is now " + (active ? "an active " : "an inactive ") + esc(roleOf(selected).name) + "." + warn, warn ? "error" : "ok");
  };

  // Add person: INSERT INTO person (+ INSERT INTO member when ticked)
  $("pf-member").onchange = function () { $("pf-member-fields").hidden = !this.checked; };
  $("pf-joined").value = today();
  $("person-form").onsubmit = function (e) {
    e.preventDefault();
    var form = this, ok = true;
    clearErrors(form);
    var v = {
      first_name: $("pf-first").value.trim(), last_name: $("pf-last").value.trim(),
      student_id: $("pf-sid").value.trim().toUpperCase() || null,
      contact_number: $("pf-contact").value.replace(/[\s-]/g, ""), affiliation: $("pf-aff").value.trim() || null
    };
    var asMember = $("pf-member").checked;
    if (!v.first_name) { setError($("pf-first"), "Required."); ok = false; }
    if (!v.last_name) { setError($("pf-last"), "Required."); ok = false; }
    if (!/^09\d{9}$/.test(v.contact_number)) { setError($("pf-contact"), "11-digit mobile number starting with 09."); ok = false; }
    if (v.student_id && find("person", "student_id", v.student_id)) { setError($("pf-sid"), "That student ID is already saved (uq_person_student_id)."); ok = false; }
    if (asMember && !v.student_id) { setError($("pf-sid"), "Members need a student ID (trigger trg_member_requires_student_id_ins)."); ok = false; }
    var joined = $("pf-joined").value;
    if (asMember && (!joined || joined > today())) { setError($("pf-joined"), "Pick a date that is not in the future."); ok = false; }
    var email = $("pf-email").value.trim();
    if (asMember && email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { setError($("pf-email"), "Check the email address."); ok = false; }
    var dup = db.person.filter(function (p) { return p.contact_number === v.contact_number; })[0];
    if (ok && dup) { setError($("pf-contact"), "Already saved for " + esc(fullName(dup)) + ". Search for them instead of adding a duplicate."); ok = false; }
    if (!ok) { form.querySelector("[aria-invalid=true]").focus(); return; }
    v.person_id = nextId("person", "person_id");
    db.person.push(v);
    if (asMember) db.member.push({ person_id: v.person_id, role_id: +$("pf-role").value, email: email || null, is_active: true, joined_on: joined });
    saveDb();
    form.reset();
    $("pf-member-fields").hidden = true;
    $("pf-joined").value = today();
    render();
    showMsg($("pf-result"), "<strong>Added " + esc(fullName(v)) + "</strong> as person #" + v.person_id + (asMember ? " and member." : v.student_id ? " (PUP student, not a member)." : " (visitor, no student ID)."));
  };
  render();
}

/* =========================================================
   items.html
   ========================================================= */

function initItems() {
  var editing = null;
  var params = new URLSearchParams(location.search);
  $("i-cat").innerHTML = '<option value="">All categories</option>' + options(db.category, "category_id", function (c) { return c.name; });
  $("if-cat").innerHTML = options(db.category, "category_id", function (c) { return c.name; });
  if (params.get("low")) $("i-low").checked = true;

  function render() {
    var q = $("i-search").value.trim().toLowerCase(), cat = +$("i-cat").value || 0, type = $("i-type").value, lowOnly = $("i-low").checked;
    var rows = db.item.filter(function (it) {
      if (q && it.name.toLowerCase().indexOf(q) === -1) return false;
      if (cat && it.category_id !== cat) return false;
      if (type && it.item_type !== type) return false;
      if (lowOnly && !isLow(it)) return false;
      return true;
    }).sort(byName);
    $("i-count").textContent = rows.length + " of " + db.item.length + " items";
    $("i-body").innerHTML = rows.map(function (it) {
      var avail = available(it), status;
      if (!it.is_active) status = statusLabel("off", "Inactive");
      else if (isLow(it)) status = statusLabel("alert", "Low stock");
      else if (it.item_type === "tool" && avail === 0) status = statusLabel("wait", "All out");
      else status = statusLabel("ok", "OK");
      var stockNote = it.item_type === "consumable"
        ? it.quantity_total + " + " + restockedTotal(it) + " restocked &minus; " + (it.quantity_total + restockedTotal(it) - avail) + " issued"
        : (it.quantity_total - avail) + " out on loan";
      return '<tr' + (isLow(it) ? ' class="flag"' : "") + ">" + td("item_id", it.item_id, "id") +
        td("Name", esc(it.name) + '<span class="sub">' + esc(find("category", "category_id", it.category_id).name) + "</span>", "lead") +
        td("item_type", it.item_type) + td("quantity_total", it.quantity_total, "num") +
        td("quantity_available", avail + '<span class="sub">' + stockNote + "</span>", "num") +
        td("reorder_level", it.reorder_level === null ? '<span class="muted">NULL</span>' : it.reorder_level, "num") +
        td("Status", status) +
        '<td class="act"><button class="btn" type="button" data-edit="' + it.item_id + '">Edit</button>' +
        (it.item_type === "consumable" && it.is_active ? ' <button class="btn" type="button" data-restock="' + it.item_id + '">Restock</button>' : "") + "</td></tr>";
    }).join("") || '<tr><td class="empty" colspan="8">No items match these filters.</td></tr>';
    renderRestock();
  }
  $("i-filters").oninput = render;
  $("i-filters").onsubmit = function (e) { e.preventDefault(); };

  $("i-body").onclick = function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-edit")) openItemForm(+b.getAttribute("data-edit"));
    else { $("rs-item").value = b.getAttribute("data-restock"); $("restock").scrollIntoView({ block: "start" }); $("rs-qty").focus(); }
  };

  function openItemForm(id) {
    var it = id ? item(id) : null;
    editing = id || null;
    clearErrors($("item-form"));
    $("item-title").textContent = it ? "Edit item #" + it.item_id : "Add item";
    $("item-source").textContent = it ? "UPDATE item" : "INSERT INTO item";
    $("if-name").value = it ? it.name : "";
    $("if-cat").value = it ? it.category_id : 1;
    $("item-form").querySelector('input[name=item_type][value="' + (it ? it.item_type : "tool") + '"]').checked = true;
    $("if-total").value = it ? it.quantity_total : "";
    $("if-reorder").value = it && it.reorder_level !== null ? it.reorder_level : "";
    $("if-active").checked = it ? it.is_active : true;
    $("if-cancel").hidden = !it;
    $("if-result").innerHTML = "";
    updateTotalHint();
    if (id) { $("item-panel").scrollIntoView({ block: "start" }); $("if-name").focus(); }
  }
  function typeValue() { return $("item-form").querySelector("input[name=item_type]:checked").value; }
  function updateTotalHint() {
    $("if-total-hint").textContent = typeValue() === "tool"
      ? "Tools: how many units the org owns. Lending them out does not change this number."
      : "Consumables: the opening count. Add new stock with Restock instead, so it is logged.";
  }
  $("item-form").querySelectorAll("input[name=item_type]").forEach(function (r) { r.onchange = updateTotalHint; });
  $("if-cancel").onclick = function () { openItemForm(null); };

  $("item-form").onsubmit = function (e) {
    e.preventDefault();
    var form = this, ok = true;
    clearErrors(form);
    var name = $("if-name").value.trim(), type = typeValue();
    var totalText = $("if-total").value.trim(), reorderText = $("if-reorder").value.trim();
    var total = +totalText, reorder = reorderText === "" ? null : +reorderText;
    var it = editing ? item(editing) : null;
    if (!name) { setError($("if-name"), "Give the item a name."); ok = false; }
    else if (db.item.some(function (x) { return x.name.toLowerCase() === name.toLowerCase() && x.item_id !== editing; })) { setError($("if-name"), "Another item already has this name (uq_item_name)."); ok = false; }
    if (!/^\d+$/.test(totalText)) { setError($("if-total"), "Whole number, 0 or more."); ok = false; }
    if (reorderText !== "" && !/^\d+$/.test(reorderText)) { setError($("if-reorder"), "Whole number, or leave empty for no reorder alert."); ok = false; }
    if (ok && it) {
      var used = db.request_line.some(function (l) { return l.item_id === it.item_id; });
      if (used && type !== it.item_type) { showMsg($("if-result"), "This item already appears in requests, so its type cannot change (due dates depend on it).", "error"); return; }
      var newAvail = available(it) + (total - it.quantity_total);
      if (newAvail < 0) { var used2 = it.quantity_total - available(it);
        setError($("if-total"), "Too low: " + used2 + (it.item_type === "tool" ? " out on loan" : " already issued") + ", so the total must be at least " + (total - newAvail) + "."); ok = false; }
    }
    if (!ok) { var bad = form.querySelector("[aria-invalid=true]"); if (bad) bad.focus(); return; }
    if (!it) { it = { item_id: nextId("item", "item_id") }; db.item.push(it); }
    it.name = name; it.category_id = +$("if-cat").value; it.item_type = type;
    it.quantity_total = total; it.reorder_level = reorder; it.is_active = $("if-active").checked;
    saveDb();
    render();
    fillRestockSelect();
    var savedId = it.item_id;
    openItemForm(null);
    showMsg($("if-result"), "<strong>Saved item #" + savedId + "</strong>, " + esc(name) + ". Available now: " + available(item(savedId)) + ".");
  };

  // Restock: INSERT INTO restock (consumables only; v_item_stock ignores restocks of tools)
  function fillRestockSelect() {
    var keep = $("rs-item").value;
    $("rs-item").innerHTML = '<option value="">Choose a consumable</option>' + options(db.item.filter(function (it) { return it.item_type === "consumable" && it.is_active; }).sort(byName), "item_id", function (it) { return it.name + " (" + available(it) + " available)"; });
    $("rs-item").value = keep;
  }
  function renderRestock() {
    var rows = db.restock.slice().sort(function (a, b) { return a.restocked_on < b.restocked_on ? 1 : a.restocked_on > b.restocked_on ? -1 : b.restock_id - a.restock_id; });
    $("rs-body").innerHTML = rows.map(function (r) {
      return "<tr>" + td("restocked_on", fmtDate(r.restocked_on)) + td("Item", esc(item(r.item_id).name), "lead") + td("quantity", "+" + r.quantity, "num") + td("notes", r.notes ? esc(r.notes) : '<span class="muted">None</span>') + "</tr>";
    }).join("") || '<tr><td class="empty" colspan="4">No restocks yet.</td></tr>';
  }
  $("rs-date").value = today();
  $("rs-date").max = today();
  $("restock-form").onsubmit = function (e) {
    e.preventDefault();
    var form = this, ok = true;
    clearErrors(form);
    var id = +$("rs-item").value, qtyText = $("rs-qty").value.trim(), date = $("rs-date").value;
    if (!id) { setError($("rs-item"), "Choose what was restocked."); ok = false; }
    if (!/^\d+$/.test(qtyText) || +qtyText < 1) { setError($("rs-qty"), "At least 1 (chk_restock_qty)."); ok = false; }
    if (!date || date > today()) { setError($("rs-date"), "Pick today or an earlier date."); ok = false; }
    if (!ok) { form.querySelector("[aria-invalid=true]").focus(); return; }
    var before = available(item(id));
    db.restock.push({ restock_id: nextId("restock", "restock_id"), item_id: id, quantity: +qtyText, restocked_on: date, notes: $("rs-notes").value.trim() || null });
    saveDb();
    form.reset();
    $("rs-date").value = today();
    render();
    fillRestockSelect();
    showMsg($("rs-result"), "<strong>Restocked " + esc(item(id).name) + ":</strong> " + before + " &rarr; " + available(item(id)) + " available." + (isLow(item(id)) ? " Still at or below the reorder level." : ""));
  };

  fillRestockSelect();
  openItemForm(null);
  if (params.get("restock")) $("rs-item").value = params.get("restock");
  render();
}

/* =========================================================
   requests.html
   ========================================================= */

function initRequests() {
  function lineText(l) {
    var it = item(l.item_id);
    return esc(it.name) + " &times;" + l.quantity + '<span class="sub">' + (it.item_type === "tool" ? "Tool, due " + fmtDate(l.due_date) : "Consumable, no due date") + "</span>";
  }

  function renderPending() {
    var rows = pendingRequests();
    $("pending-count").textContent = rows.length;
    $("pending-list").innerHTML = rows.map(function (q) {
      var problems = decideProblems(q, true);
      var own = q.requested_by === ME;
      return '<article class="req' + (problems.length && !own ? " blocked" : "") + '" data-req="' + q.request_id + '">' +
        '<div class="req-head"><h3>Request <span class="mono">#' + q.request_id + "</span> &middot; " + esc(nameOf(q.requested_by)) + (own ? " (you)" : "") + "</h3>" + statusLabel("wait", "Pending") + "</div>" +
        '<p class="hint">Requested ' + fmtDT(q.requested_at) + "</p>" +
        '<ul class="lines">' + linesOf(q.request_id).map(function (l) {
          var avail = available(item(l.item_id));
          return "<li><span>" + lineText(l) + '</span><span class="stock' + (l.quantity > avail ? " short" : "") + '">' + Math.max(avail, 0) + " available" + (l.quantity > avail ? ", short " + (l.quantity - Math.max(avail, 0)) : "") + "</span></li>";
        }).join("") + "</ul>" +
        (problems.length ? '<div class="msg' + (own ? "" : " msg-error") + '"><p><strong>' + (own ? "You cannot decide this one." : "Cannot approve yet.") + "</strong></p><ul><li>" + problems.join("</li><li>") + "</li></ul>" + (own ? "" : '<p class="hint">Wait for returns or a restock, or reject it with a reason.</p>') + "</div>" : "") +
        '<div class="actions">' +
        '<button class="btn btn-primary" type="button" data-act="approve"' + (problems.length ? " disabled" : "") + ">Approve</button>" +
        '<button class="btn" type="button" data-act="reject"' + (decideProblems(q, false).length ? " disabled" : "") + ">Reject</button></div>" +
        '<div class="req-confirm" aria-live="polite"></div></article>';
    }).join("") || '<p class="empty">No pending requests.</p>';
  }

  $("pending-list").onclick = function (e) {
    var b = e.target.closest("[data-act]");
    if (!b) return;
    var card = b.closest(".req"), q = request(+card.getAttribute("data-req")), host = card.querySelector(".req-confirm");
    if (b.getAttribute("data-act") === "approve") {
      askConfirm(host, "Approve request #" + q.request_id + " for " + esc(nameOf(q.requested_by)) + "? Tools leave the HQ now and count as out.", "Yes, approve", function () {
        var problems = decideProblems(q, true); // re-check: stock may have changed
        if (problems.length) { showMsg(host, problems.join("<br>"), "error"); return; }
        decide(q, "approved");
        refresh("Approved #" + q.request_id + (q.status === "completed" ? ". Consumables only, so it is completed right away." : ". Its tools are now in Tools out."));
      });
    } else {
      askConfirm(host, "Reject request #" + q.request_id + "?", "Yes, reject", function () {
        decide(q, "rejected", host.querySelector("input").value.trim());
        refresh("Rejected #" + q.request_id + ".");
      }, '<div class="field mb"><label for="rj-' + q.request_id + '">Reason <span class="col">remarks</span></label><input type="text" id="rj-' + q.request_id + '" maxlength="255"></div>');
    }
  };

  function renderLoans() {
    var rows = openLoans();
    rows.sort(function (a, b) { return (b.is_overdue - a.is_overdue) || (a.line.due_date < b.line.due_date ? -1 : 1); });
    $("loan-count").textContent = rows.length;
    $("loan-body").innerHTML = rows.map(function (l) {
      var days = daysBetween(today(), l.line.due_date), st;
      if (l.is_overdue) st = statusLabel("alert", "Overdue " + -days + (days === -1 ? " day" : " days"));
      else if (days === 0) st = statusLabel("wait", "Due today");
      else st = statusLabel("ok", days === 1 ? "Due tomorrow" : "On time");
      return '<tr' + (l.is_overdue ? ' class="flag"' : "") + ">" + td("request_id", "#" + l.req.request_id, "id") +
        td("Tool", esc(l.it.name) + " &times;" + l.line.quantity, "lead") +
        td("Borrower", esc(fullName(l.who)) + '<span class="sub mono">' + esc(l.who.contact_number) + "</span>") +
        td("borrowed_at", fmtDate(l.req.decided_at)) + td("due_date", fmtDate(l.line.due_date)) + td("is_overdue", st) +
        '<td class="act"><button class="btn" type="button" data-line="' + l.line.line_id + '">Mark returned</button><div class="ret-confirm"></div></td></tr>';
    }).join("") || '<tr><td class="empty" colspan="7">No tools are out.</td></tr>';
  }
  $("loan-body").onclick = function (e) {
    var b = e.target.closest("[data-line]");
    if (!b) return;
    var l = find("request_line", "line_id", +b.getAttribute("data-line"));
    askConfirm(b.parentNode.querySelector(".ret-confirm"), "Got " + esc(item(l.item_id).name) + " &times;" + l.quantity + " back?", "Yes, returned", function () {
      var done = markReturned(l);
      refresh("Returned " + esc(item(l.item_id).name) + "." + (done ? " Every tool on #" + l.request_id + " is back, so the request is completed." : ""));
    });
  };

  function renderHistory() {
    var rows = db.item_request.filter(function (q) { return q.status !== "pending"; })
      .sort(function (a, b) { return a.decided_at < b.decided_at ? 1 : -1; });
    $("hist-body").innerHTML = rows.map(function (q) {
      var st = q.status === "approved" ? statusLabel("ok", "Approved, tools out") : q.status === "completed" ? statusLabel("done", "Completed") : statusLabel("off", "Rejected");
      return "<tr>" + td("request_id", "#" + q.request_id, "id") +
        td("requested_by", esc(nameOf(q.requested_by)) + '<span class="sub">' + linesOf(q.request_id).map(function (l) { return esc(item(l.item_id).name) + " &times;" + l.quantity; }).join(", ") + "</span>", "lead") +
        td("requested_at", fmtDT(q.requested_at)) +
        td("decided_by", esc(nameOf(q.decided_by)) + '<span class="sub mono">' + fmtDT(q.decided_at) + "</span>") +
        td("status", st + (q.remarks ? '<span class="sub">' + esc(q.remarks) + "</span>" : "")) + "</tr>";
    }).join("");
  }

  /* New request: INSERT INTO item_request, then one INSERT INTO request_line per item */
  var lineCount = 0;
  function itemOptions() {
    var act = db.item.filter(function (it) { return it.is_active; }).sort(byName);
    function group(type, label) {
      return '<optgroup label="' + label + '">' + act.filter(function (it) { return it.item_type === type; }).map(function (it) {
        return '<option value="' + it.item_id + '">' + esc(it.name) + " (" + Math.max(available(it), 0) + " available)</option>";
      }).join("") + "</optgroup>";
    }
    return '<option value="">Choose an item</option>' + group("tool", "Tools (returned by a due date)") + group("consumable", "Consumables (used up, not returned)");
  }
  function addLine() {
    lineCount++;
    var n = lineCount;
    var row = document.createElement("div");
    row.className = "line-row";
    row.innerHTML =
      '<div class="field"><label for="rl-item-' + n + '">Item <span class="col">item_id</span></label><select id="rl-item-' + n + '" class="rl-item">' + itemOptions() + "</select></div>" +
      '<div class="field"><label for="rl-qty-' + n + '">Quantity <span class="col">quantity</span></label><input id="rl-qty-' + n + '" class="rl-qty" type="number" min="1" step="1" value="1" inputmode="numeric"></div>' +
      '<div class="field"><label for="rl-due-' + n + '">Due date <span class="col">due_date</span></label><input id="rl-due-' + n + '" class="rl-due" type="date" min="' + today() + '" disabled></div>' +
      '<button class="btn btn-quiet" type="button" data-remove>Remove</button>' +
      '<div class="rl-msg" id="rl-item-' + n + '-msg" aria-live="polite"></div>';
    $("lines").appendChild(row);
    row.querySelector(".rl-item").onchange = function () { lineHint(row); };
    row.querySelector(".rl-qty").oninput = function () { lineHint(row); };
    row.querySelector("[data-remove]").onclick = function () {
      if ($("lines").children.length > 1) row.remove();
    };
  }
  function lineHint(row) {
    var it = item(+row.querySelector(".rl-item").value), due = row.querySelector(".rl-due"), msg = row.querySelector(".rl-msg");
    msg.innerHTML = "";
    if (!it) { due.disabled = true; return; }
    due.disabled = it.item_type !== "tool";
    if (due.disabled) due.value = "";
    var qty = +row.querySelector(".rl-qty").value, avail = available(it);
    if (qty > avail) msg.innerHTML = '<p class="hint">Only ' + Math.max(avail, 0) + " available now. The request can still be sent, but it cannot be approved until enough is back.</p>";
  }
  $("add-line").onclick = function () { addLine(); $("lines").lastChild.querySelector("select").focus(); };

  $("rq-member").innerHTML = '<option value="">Choose a member</option>' + options(
    db.member.filter(function (m) { return m.is_active; }).map(function (m) { return { id: m.person_id, label: nameOf(m.person_id) + " (" + roleOf(m.person_id).name + ")" }; })
      .sort(function (a, b) { return a.label < b.label ? -1 : 1; }), "id", function (r) { return r.label; });

  $("request-form").onsubmit = function (e) {
    e.preventDefault();
    var form = this, ok = true, seen = {}, lines = [];
    clearErrors(form);
    var by = +$("rq-member").value, m = memberOf(by);
    if (!m || !m.is_active) { setError($("rq-member"), "Choose an active member. Visitors and non-members cannot borrow (fk_request_requested_by)."); ok = false; }
    form.querySelectorAll(".line-row").forEach(function (row) {
      var sel = row.querySelector(".rl-item"), qty = row.querySelector(".rl-qty"), due = row.querySelector(".rl-due");
      var it = item(+sel.value), problem = "";
      if (!it) problem = "Choose an item.";
      else if (seen[it.item_id]) problem = "This item is already on another line. Change the quantity there (uq_line_request_item).";
      else if (!/^\d+$/.test(qty.value) || +qty.value < 1) problem = "Quantity must be at least 1 (chk_line_qty).";
      else if (it.item_type === "tool" && !due.value) problem = "Tools need a due date.";
      else if (it.item_type === "tool" && due.value < today()) problem = "The due date cannot be in the past.";
      if (problem) { setError(sel, problem); ok = false; return; }
      seen[it.item_id] = true;
      lines.push({ item_id: it.item_id, quantity: +qty.value, due_date: it.item_type === "tool" ? due.value : null });
    });
    if (!ok) { form.querySelector("[aria-invalid=true]").focus(); return; }
    var q = { request_id: nextId("item_request", "request_id"), requested_by: by, decided_by: null, requested_at: now(), decided_at: null, status: "pending", remarks: null };
    db.item_request.push(q);
    lines.forEach(function (l) {
      l.line_id = nextId("request_line", "line_id");
      l.request_id = q.request_id;
      l.returned_at = null;
      db.request_line.push(l);
    });
    saveDb();
    form.reset();
    $("lines").innerHTML = "";
    addLine();
    refresh();
    showMsg($("request-result"), "<strong>Sent request #" + q.request_id + "</strong> for " + esc(nameOf(by)) + " with " + lines.length + (lines.length === 1 ? " item" : " items") + '. It is now in <a href="#pending">Pending</a>.');
  };

  function refresh(text) {
    renderPending();
    renderLoans();
    renderHistory();
    initHeader();
    refreshItemOptions();
    if (text) toast(text);
  }
  // Keep the "(N available)" numbers in the new-request selects current after a decision.
  function refreshItemOptions() {
    document.querySelectorAll(".rl-item").forEach(function (sel) {
      var v = sel.value;
      sel.innerHTML = itemOptions();
      sel.value = v;
    });
  }
  addLine();
  refresh();
}

/* =========================================================
   reports.html: every report = its SQL + the same query run on the sample data
   ========================================================= */

var REPORTS = [
  {
    id: "stock", title: "Stock of every item", source: "v_item_stock",
    sql: "SELECT s.item_id, s.name, c.name AS category, s.item_type,\n       i.quantity_total, s.quantity_available, s.reorder_level\nFROM v_item_stock s\nJOIN item i     ON i.item_id = s.item_id\nJOIN category c ON c.category_id = i.category_id\nWHERE s.is_active = TRUE\nORDER BY c.name, s.name;",
    cols: ["item_id", "name", "category", "item_type", "quantity_total", "quantity_available", "reorder_level"],
    run: function () {
      return db.item.filter(function (it) { return it.is_active; }).map(function (it) {
        return [it.item_id, it.name, find("category", "category_id", it.category_id).name, it.item_type, it.quantity_total, available(it), it.reorder_level];
      }).sort(function (a, b) { return a[2] + a[1] < b[2] + b[1] ? -1 : 1; });
    }
  },
  {
    id: "loans", title: "Tools out right now", source: "v_open_loans",
    sql: "SELECT request_id, first_name, last_name, contact_number,\n       item_name, quantity, borrowed_at, due_date, is_overdue\nFROM v_open_loans\nORDER BY due_date;",
    cols: ["request_id", "first_name", "last_name", "contact_number", "item_name", "quantity", "borrowed_at", "due_date", "is_overdue"],
    run: function () {
      return openLoans().map(function (l) {
        return [l.req.request_id, l.who.first_name, l.who.last_name, l.who.contact_number, l.it.name, l.line.quantity, l.req.decided_at.slice(0, 16), l.line.due_date, l.is_overdue ? 1 : 0];
      });
    }
  },
  {
    id: "overdue", title: "Overdue tools", source: "v_open_loans",
    sql: "SELECT first_name, last_name, contact_number, item_name, quantity,\n       due_date, DATEDIFF(CURDATE(), due_date) AS days_late\nFROM v_open_loans\nWHERE is_overdue = 1\nORDER BY days_late DESC;",
    cols: ["first_name", "last_name", "contact_number", "item_name", "quantity", "due_date", "days_late"],
    run: function () {
      return openLoans().filter(function (l) { return l.is_overdue; }).map(function (l) {
        return [l.who.first_name, l.who.last_name, l.who.contact_number, l.it.name, l.line.quantity, l.line.due_date, daysBetween(l.line.due_date, today())];
      }).sort(function (a, b) { return b[6] - a[6]; });
    }
  },
  {
    id: "low", title: "Low stock", source: "v_low_stock",
    sql: "SELECT item_id, name, item_type, quantity_available, reorder_level\nFROM v_low_stock\nORDER BY quantity_available, name;",
    cols: ["item_id", "name", "item_type", "quantity_available", "reorder_level"],
    run: function () {
      return lowStock().map(function (it) { return [it.item_id, it.name, it.item_type, available(it), it.reorder_level]; })
        .sort(function (a, b) { return a[3] - b[3] || (a[1] < b[1] ? -1 : 1); });
    }
  },
  {
    id: "per-day", title: "Attendance per day, last 7 days", source: "attendance",
    sql: "SELECT DATE(time_in) AS day,\n       COUNT(*) AS sign_ins,\n       COUNT(DISTINCT person_id) AS people\nFROM attendance\nWHERE time_in >= CURDATE() - INTERVAL 6 DAY\nGROUP BY DATE(time_in)\nORDER BY day;",
    cols: ["day", "sign_ins", "people"],
    run: function () {
      var from = addDays(today(), -6), map = {};
      db.attendance.forEach(function (a) {
        var dd = a.time_in.slice(0, 10);
        if (dd < from) return;
        if (!map[dd]) map[dd] = { n: 0, people: {} };
        map[dd].n++;
        map[dd].people[a.person_id] = true;
      });
      return Object.keys(map).sort().map(function (dd) { return [dd, map[dd].n, Object.keys(map[dd].people).length]; });
    }
  },
  {
    id: "per-purpose", title: "Attendance per purpose", source: "attendance, purpose",
    sql: "SELECT p.name AS purpose, COUNT(a.attendance_id) AS sign_ins\nFROM purpose p\nLEFT JOIN attendance a ON a.purpose_id = p.purpose_id\nGROUP BY p.purpose_id, p.name\nORDER BY sign_ins DESC, p.name;",
    cols: ["purpose", "sign_ins"],
    run: function () {
      return db.purpose.map(function (p) {
        return [p.name, db.attendance.filter(function (a) { return a.purpose_id === p.purpose_id; }).length];
      }).sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : 1); });
    }
  },
  {
    id: "most", title: "Most borrowed or used items", source: "request_line, item_request, item",
    sql: "SELECT i.name, i.item_type,\n       COUNT(DISTINCT rl.request_id) AS times_requested,\n       SUM(rl.quantity) AS units\nFROM request_line rl\nJOIN item_request q ON q.request_id = rl.request_id\nJOIN item i         ON i.item_id = rl.item_id\nWHERE q.status IN ('approved', 'completed')\nGROUP BY i.item_id, i.name, i.item_type\nORDER BY units DESC, i.name\nLIMIT 5;",
    cols: ["name", "item_type", "times_requested", "units"],
    run: function () {
      var map = {};
      db.request_line.forEach(function (l) {
        var st = request(l.request_id).status;
        if (st !== "approved" && st !== "completed") return;
        if (!map[l.item_id]) map[l.item_id] = { reqs: {}, units: 0 };
        map[l.item_id].reqs[l.request_id] = true;
        map[l.item_id].units += l.quantity;
      });
      return Object.keys(map).map(function (id) {
        var it = item(+id);
        return [it.name, it.item_type, Object.keys(map[id].reqs).length, map[id].units];
      }).sort(function (a, b) { return b[3] - a[3] || (a[0] < b[0] ? -1 : 1); }).slice(0, 5);
    }
  },
  {
    id: "status", title: "Requests by status", source: "item_request",
    sql: "SELECT status, COUNT(*) AS requests\nFROM item_request\nGROUP BY status\nORDER BY FIELD(status, 'pending', 'approved', 'completed', 'rejected');",
    cols: ["status", "requests"],
    run: function () {
      return ["pending", "approved", "completed", "rejected"].map(function (s) {
        return [s, db.item_request.filter(function (q) { return q.status === s; }).length];
      }).filter(function (r) { return r[1] > 0; });
    }
  }
];

function initReports() {
  $("toc").innerHTML = REPORTS.map(function (r) { return '<li><a class="btn" href="#r-' + r.id + '">' + r.title + "</a></li>"; }).join("");
  $("report-list").innerHTML = REPORTS.map(function (r) {
    var rows = r.run();
    var table = '<table class="rtable"><thead><tr>' + r.cols.map(function (c) { return '<th scope="col">' + c + "</th>"; }).join("") + "</tr></thead><tbody>" +
      (rows.map(function (row) {
        return "<tr>" + row.map(function (v, i) {
          return td(r.cols[i], v === null ? '<span class="muted">NULL</span>' : esc(v), i === 0 ? "lead" : typeof v === "number" ? "num" : "");
        }).join("") + "</tr>";
      }).join("") || '<tr><td class="empty" colspan="' + r.cols.length + '">Empty set (0 rows).</td></tr>') + "</tbody></table>";
    return '<section class="panel" id="r-' + r.id + '" aria-labelledby="r-' + r.id + '-h"><div class="panel-head"><h2 id="r-' + r.id + '-h">' + r.title + '</h2><span class="source">' + r.source + "</span></div>" +
      '<div class="report"><div><p class="count-line">' + rows.length + (rows.length === 1 ? " row" : " rows") + "</p>" + table + "</div><pre><code>" + esc(r.sql) + "</code></pre></div></section>";
  }).join("");
}

/* =========================================================
   settings.html: lookup tables
   ========================================================= */

function initSettings() {
  function renderRoles() {
    $("role-body").innerHTML = db.role.map(function (r) {
      var count = db.member.filter(function (m) { return m.role_id === r.role_id; }).length;
      return "<tr>" + td("role_id", r.role_id, "id") + td("name", esc(r.name), "lead") +
        td("can_approve", r.can_approve ? statusLabel("ok", "Yes (TRUE)") : statusLabel("off", "No (FALSE)")) +
        td("Members", count, "num") +
        '<td class="act"><button class="btn" type="button" data-role="' + r.role_id + '">' + (r.can_approve ? "Turn off approving" : "Allow approving") + '</button><div class="role-confirm"></div></td></tr>';
    }).join("");
  }
  $("role-body").onclick = function (e) {
    var b = e.target.closest("[data-role]");
    if (!b) return;
    var r = find("role", "role_id", +b.getAttribute("data-role"));
    var affectsMe = roleOf(ME) && roleOf(ME).role_id === r.role_id && r.can_approve;
    askConfirm(b.parentNode.querySelector(".role-confirm"), (r.can_approve ? "Stop " : "Let ") + esc(r.name) + " members " + (r.can_approve ? "deciding" : "decide") + " requests?" + (affectsMe ? " This includes you." : ""), "Yes, change", function () {
      r.can_approve = !r.can_approve;
      saveDb();
      renderRoles();
      initHeader();
      toast("UPDATE role SET can_approve = " + (r.can_approve ? "TRUE" : "FALSE") + " WHERE role_id = " + r.role_id);
    });
  };

  // Purposes and categories: plain name lists with UNIQUE names
  function renderList(table, key, bodyId, usedFn) {
    $(bodyId).innerHTML = db[table].map(function (r) {
      return "<tr>" + td(key, r[key], "id") + td("name", esc(r.name), "lead") + td("Used by", usedFn(r), "num") + "</tr>";
    }).join("");
  }
  function renderLookups() {
    renderList("purpose", "purpose_id", "purpose-body", function (p) { return db.attendance.filter(function (a) { return a.purpose_id === p.purpose_id; }).length + " sign-ins"; });
    renderList("category", "category_id", "category-body", function (c) { return db.item.filter(function (it) { return it.category_id === c.category_id; }).length + " items"; });
  }
  function addForm(formId, inputId, table, key, label) {
    $(formId).onsubmit = function (e) {
      e.preventDefault();
      var input = $(inputId), name = input.value.trim();
      clearErrors(this);
      if (!name) { setError(input, "Type a name."); input.focus(); return; }
      if (db[table].some(function (r) { return r.name.toLowerCase() === name.toLowerCase(); })) { setError(input, "Already in the list (uq_" + table + "_name)."); input.focus(); return; }
      var row = { name: name };
      row[key] = nextId(table, key);
      db[table].push(row);
      saveDb();
      this.reset();
      renderLookups();
      toast("Added " + label + " " + esc(name) + ".");
    };
  }
  addForm("purpose-form", "pu-name", "purpose", "purpose_id", "purpose");
  addForm("category-form", "ca-name", "category", "category_id", "category");

  $("reset-btn").onclick = function () {
    askConfirm($("reset-confirm"), "Erase every change and load the sample data again?", "Yes, reset", function () {
      db = seedDb();
      saveDb();
      location.reload();
    });
  };
  renderRoles();
  renderLookups();
}

/* ---------- Start the right page ---------- */

loadDb();
initHeader();
var PAGES = { index: initKiosk, dashboard: initDashboard, attendance: initAttendance, people: initPeople, items: initItems, requests: initRequests, reports: initReports, settings: initSettings };
var page = document.body.getAttribute("data-page");
if (PAGES[page]) PAGES[page]();

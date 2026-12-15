// Builds bench/db/seed.sql: deterministic sample data for the library example.
// The data is made up. It is shaped so that the usual join mistakes give a
// different answer from the correct query (see bench/tasks.json).
// Run: node bench/generate-seed.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

// mulberry32: small seeded PRNG so the data is the same on every run.
let state = 20261215;
const rand = () => {
  state |= 0;
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (min, max) => min + Math.floor(rand() * (max - min + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const chance = (p) => rand() < p;
const sql = (v) =>
  v === null || v === undefined ? 'NULL' : typeof v === 'number' || typeof v === 'boolean' ? String(v) : `'${String(v).replace(/'/g, "''")}'`;
const day = (d) => new Date(Date.UTC(2026, 0, 1) + d * 86_400_000);
const ts = (d, h = 10) => new Date(day(d).getTime() + h * 3_600_000).toISOString();

const out = [];
const insert = (table, rows) => {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  out.push(
    `INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES\n` +
      rows.map((r) => `  (${cols.map((c) => sql(r[c])).join(', ')})`).join(',\n') +
      ';',
  );
};

// Libraries and shelves
// The postal address (an embedded with prefix "postal") names the district,
// which is not the same as the "city" column.
const libraries = [
  { id: 1, name: 'Heliopolis Library', city: 'Cairo', opened_on: '1998-03-01', postal_street: '12 Baghdad St', postal_city: 'Heliopolis', postal_postcode: '11341' },
  { id: 2, name: 'Maadi Library', city: 'Cairo', opened_on: '2004-09-15', postal_street: '5 Road 9', postal_city: 'Maadi', postal_postcode: '11431' },
  { id: 3, name: 'Zamalek Library', city: 'Cairo', opened_on: '1987-01-20', postal_street: '20 Brazil St', postal_city: 'Zamalek', postal_postcode: '11211' },
  { id: 4, name: 'Corniche Library', city: 'Alexandria', opened_on: '2011-06-30', postal_street: '3 Corniche Rd', postal_city: 'Stanley', postal_postcode: '21523' },
];
insert('libraries', libraries);
const shelves = [];
for (const l of libraries) for (const code of ['A-01', 'A-02', 'B-01', 'B-02', 'C-01']) shelves.push({ library_id: l.id, code, floor: code.startsWith('C') ? 1 : 0 });
insert('shelves', shelves);

// Publishers, authors, genres
const publishers = ['Nile House', 'Delta Press', 'Red Sea Books', 'Lotus Editions', 'Papyrus & Co', 'Citadel Publishing'].map((name, i) => ({
  id: i + 1,
  name,
  country: i === 5 ? null : pick(['EG', 'GB', 'US', 'LB']),
}));
insert('publishers', publishers);

const hex = (n) => Array.from({ length: n }, () => Math.floor(rand() * 16).toString(16)).join('');
const authorNames = ['Laila Hassan', 'Omar Fathy', 'Nour El Din Saleh', 'Mariam Adel', 'Karim Youssef', 'Hana Mostafa', 'Tarek Samir', 'Salma Ibrahim', 'Youssef Nabil', 'Dina Farouk', 'Amr Khaled Zaki', 'Rania Magdy'];
const authors = authorNames.map((full_name) => ({ id: `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`, full_name, born_year: chance(0.8) ? int(1940, 1995) : null }));
insert('authors', authors);

const genres = [
  { id: 1, name: 'Fiction', parent_id: null },
  { id: 2, name: 'Science Fiction', parent_id: 1 },
  { id: 3, name: 'Mystery', parent_id: 1 },
  { id: 4, name: 'Non-fiction', parent_id: null },
  { id: 5, name: 'History', parent_id: 4 },
  { id: 6, name: 'Science', parent_id: 4 },
  { id: 7, name: 'Children', parent_id: null },
  { id: 8, name: 'Poetry', parent_id: null },
  { id: 9, name: 'Biography', parent_id: 4 },
  { id: 10, name: 'Fantasy', parent_id: 1 },
];
insert('genres', genres);

// Subjects: a closure-table tree up to four levels deep. Sports has no books.
const subjects = [
  [1, 'Arts', null], [2, 'Music', 1], [3, 'Jazz', 2], [4, 'Painting', 1],
  [5, 'Sciences', null], [6, 'Physics', 5], [7, 'Astronomy', 6], [8, 'Quantum Mechanics', 6], [9, 'Biology', 5],
  [10, 'Humanities', null], [11, 'History', 10], [12, 'Egyptian History', 11], [13, 'Ancient Egypt', 12], [14, 'Philosophy', 10],
  [15, 'Sports', null],
].map(([id, label, parent_id]) => ({ id, label, parent_id }));
insert('subjects', subjects);
const closure = [];
for (const sub of subjects) {
  // TypeORM keeps a row for every node with itself, plus one per ancestor.
  for (let a = sub; a; a = subjects.find((x) => x.id === a.parent_id)) closure.push({ id_ancestor: a.id, id_descendant: sub.id });
}
insert('subjects_closure', closure);
const subjectOf = (bookId) => (bookId % 15 === 0 ? null : ((bookId - 1) % 14) + 1);

// Books: book 1..8 are by Laila Hassan; book 4 and book 40 are withdrawn.
const words1 = ['Silent', 'Golden', 'Last', 'Hidden', 'Northern', 'Broken', 'Distant', 'Bright', 'Quiet', 'Lost', 'Red', 'Paper'];
const words2 = ['River', 'Garden', 'Harbor', 'Desert', 'Lantern', 'City', 'Season', 'Bridge', 'Archive', 'Orchard', 'Window', 'Map'];
const titles = new Set();
const books = [];
for (let id = 1; id <= 60; id++) {
  let title;
  do title = `The ${pick(words1)} ${pick(words2)}`; while (titles.has(title));
  titles.add(title);
  books.push({
    id,
    isbn: `978${String(100000000 + id * 7919).slice(0, 9)}${id % 10}`.slice(0, 13),
    title,
    published_year: chance(0.9) ? int(1960, 2026) : null,
    publisher_id: chance(0.9) ? pick(publishers).id : null,
    withdrawn_at: id === 4 || id === 40 || id === 55 ? ts(200) : null,
    subject_ref: subjectOf(id),
  });
}
insert('books', books);

const bookAuthors = [];
for (const b of books) {
  const set = new Set(b.id <= 8 ? [0] : [int(1, 11)]);
  if (chance(0.3)) set.add(int(1, 11));
  for (const i of set) bookAuthors.push({ books_id: b.id, authors_id: authors[i].id });
}
insert('book_authors', bookAuthors);

const bookGenres = [];
for (const b of books) {
  if (b.id % 15 === 0) continue; // a few books have no genre
  const set = new Set([int(1, 10)]);
  if (chance(0.4)) set.add(int(1, 10));
  for (const g of set) bookGenres.push({ books_id: b.id, genres_id: g });
}
insert('book_genres', bookGenres);

// Copies: owned by one library, usually shelved there, sometimes in transit (no shelf).
const conditions = ['new', 'good', 'worn', 'damaged'];
const copies = [];
for (let id = 1; id <= 200; id++) {
  const owner = pick(libraries).id;
  const shelved = chance(0.85);
  copies.push({
    id,
    barcode: `LIB-${String(id).padStart(6, '0')}`,
    book_id: ((id - 1) % 60) + 1,
    owner_library_id: owner,
    shelf_library_id: shelved ? owner : null,
    shelf_code: shelved ? pick(['A-01', 'A-02', 'B-01', 'B-02', 'C-01']) : null,
    condition: pick(conditions),
    acquired_at: ts(int(-900, -10)),
  });
}
insert('copies', copies);

// Members: some have no home library, some are suspended or deleted.
// Referrals point at the referrer's card number, not its id.
const referrals = { 5: 1, 10: 2, 12: 9, 20: 4, 21: 18, 24: 9, 30: 6, 33: 27, 35: 7, 40: 8, 44: 36, 45: 9, 50: 10, 51: 18, 55: 11, 60: 12, 62: 54, 65: 13, 69: 68, 70: 14, 73: 72, 75: 15, 80: 16 };
const cardOf = (id) => `C${String(10000 + id * 37)}`;
const members = [];
for (let id = 1; id <= 80; id++) {
  members.push({
    id,
    card_number: cardOf(id),
    display_name: `Member ${id}`,
    email: `member${id}@example.org`,
    home_library_id: id % 11 === 0 ? null : pick(libraries).id,
    status: id % 9 === 0 ? 'suspended' : id % 13 === 0 ? 'expired' : 'active',
    joined_at: ts(int(-1500, -30)),
    deleted_at: id % 17 === 0 ? ts(250) : null,
    referrer_card: referrals[id] ? cardOf(referrals[id]) : null,
    contact_phone: id % 4 === 0 ? null : `+20 10 ${String(1000000 + id * 7331).slice(0, 7)}`,
    contact_city: ['Heliopolis', 'Maadi', 'Nasr City', 'Zamalek', 'Giza'][id % 5],
  });
}
insert('members', members);
insert(
  'member_preferences',
  members.filter((m) => m.id % 3 !== 0).map((m, i) => ({ id: i + 1, member_id: m.id, newsletter: chance(0.6), preferred_library_id: chance(0.5) ? pick(libraries).id : null })),
);

// Staff: three per library; the first one manages the others.
const staff = [];
for (const l of libraries) {
  const managerId = staff.length + 1;
  staff.push({ id: managerId, full_name: `Manager of ${l.name}`, role: 'manager', library_id: l.id, manager_id: null });
  staff.push({ id: managerId + 1, full_name: `Librarian ${l.id}A`, role: 'librarian', library_id: l.id, manager_id: managerId });
  staff.push({ id: managerId + 2, full_name: `Assistant ${l.id}B`, role: 'assistant', library_id: l.id, manager_id: managerId });
}
insert('staff', staff);
const staffAt = (libraryId) => staff.filter((s) => s.library_id === libraryId);

// Loans: members often borrow at their home library's desk even when the copy
// is owned by another library (inter-library loans). At most one open loan per copy.
const loans = [];
const openCopies = new Set();
for (let id = 1; id <= 520; id++) {
  const member = pick(members);
  let copy = pick(copies);
  const open = chance(0.14);
  if (open) {
    let tries = 0;
    while (openCopies.has(copy.id) && tries++ < 50) copy = pick(copies);
    if (openCopies.has(copy.id)) continue;
    openCopies.add(copy.id);
  }
  const deskLibrary = member.home_library_id && chance(0.6) ? member.home_library_id : copy.owner_library_id;
  const start = int(0, 330);
  const returnedDay = open ? null : start + int(3, 40);
  loans.push({
    id: loans.length + 1,
    copy_id: copy.id,
    member_id: member.id,
    issued_by_id: pick(staffAt(deskLibrary)).id,
    returned_to_id: open ? null : pick(staffAt(chance(0.8) ? deskLibrary : pick(libraries).id)).id,
    loaned_at: ts(start),
    due_at: ts(start + 21),
    returned_at: returnedDay === null ? null : ts(returnedDay, 16),
  });
}
insert('loans', loans);

// Fines on late or damaged returns; some are waived.
const fines = [];
for (const loan of loans) {
  if (!chance(0.25)) continue;
  fines.push({
    id: fines.length + 1,
    loan_id: loan.id,
    amount: (int(10, 400) / 2).toFixed(2),
    reason: pick(['overdue', 'overdue', 'damage', 'lost']),
    issued_at: ts(int(30, 340)),
    waived: chance(0.12),
  });
}
insert('fines', fines);

// Payments: fines are often paid in instalments (several rows per fine);
// payments with no fine are membership fees.
const payments = [];
for (const fine of fines) {
  if (fine.waived || !chance(0.65)) continue;
  const memberId = loans[fine.loan_id - 1].member_id;
  const total = Number(fine.amount);
  const fullyPaid = chance(0.5);
  const parts = int(1, 3);
  let paid = 0;
  for (let i = 0; i < parts; i++) {
    const remaining = total - paid;
    let amount = i === parts - 1 && fullyPaid ? remaining : Math.floor((remaining / (parts - i + 1)) * 100) / 100;
    amount = Math.round(amount * 100) / 100;
    if (amount <= 0) break;
    paid += amount;
    payments.push({ id: payments.length + 1, member_id: memberId, fine_id: fine.id, amount: amount.toFixed(2), method: pick(['cash', 'card', 'online']), paid_at: ts(int(60, 345)) });
  }
}
for (const m of members) {
  if (!chance(0.5)) continue;
  payments.push({ id: payments.length + 1, member_id: m.id, fine_id: null, amount: '150.00', method: pick(['card', 'online']), paid_at: ts(int(0, 340)) });
}
insert('payments', payments);

// Reservations, including a hand-made set on Laila Hassan's books at Heliopolis.
const reservations = [];
const addReservation = (member_id, book_id, pickup_library_id, status) =>
  reservations.push({ id: reservations.length + 1, member_id, book_id, pickup_library_id, status, created_at: ts(int(200, 345)) });
addReservation(3, 1, 1, 'waiting');
addReservation(5, 2, 1, 'ready');
addReservation(7, 2, 1, 'waiting'); // same title twice: answer must not repeat it
addReservation(8, 3, null, 'waiting'); // any library: not a Heliopolis pickup
addReservation(10, 4, 1, 'waiting'); // withdrawn book
addReservation(12, 5, 1, 'cancelled');
addReservation(14, 6, 2, 'waiting'); // another library
addReservation(15, 7, 1, 'collected');
addReservation(16, 8, 1, 'ready');
for (let i = 0; i < 100; i++) {
  addReservation(pick(members).id, int(9, 60), chance(0.7) ? pick(libraries).id : null, pick(['waiting', 'ready', 'collected', 'cancelled']));
}
insert('reservations', reservations);

// Reviews: one per member and book; some hidden by moderators.
const reviews = [];
const seen = new Set();
while (reviews.length < 260) {
  const member_id = pick(members).id;
  const book_id = int(1, 60);
  const key = `${member_id}:${book_id}`;
  if (seen.has(key)) continue;
  seen.add(key);
  reviews.push({ id: reviews.length + 1, member_id, book_id, rating: int(1, 5), body: chance(0.5) ? 'Enjoyed it.' : null, created_at: ts(int(0, 345)), deleted_at: chance(0.12) ? ts(346) : null });
}
insert('reviews', reviews);

// Programs: one table for all kinds (single-table inheritance on "kind").
// Workshops and AuthorTalk keep the class name as their kind; reading clubs
// use 'club'; plain programs use 'Program'. A few hand-made rows cover edge cases.
const programs = [];
const addProgram = (kind, host_id, status, extra = {}) =>
  programs.push({
    id: programs.length + 1,
    kind,
    title: `${kind === 'club' ? 'Reading club' : kind === 'AuthorTalk' ? 'Talk' : kind === 'Workshop' ? 'Workshop' : 'Open day'} ${programs.length + 1}`,
    host_id,
    partner_id: extra.partner_id ?? null,
    starts_at: ts(extra.day ?? int(20, 360), 18),
    room: pick(['Hall A', 'Hall B', 'Studio', 'Garden', 'Room 3']),
    seats: int(10, 60),
    status,
    materials_fee: kind === 'Workshop' ? (int(0, 30) * 5).toFixed(2) : null,
    current_book_id: kind === 'club' ? int(1, 60) : null,
    speaker_id: extra.speaker_id ?? null,
    created_by_id: pick(staff).id,
    created_at: ts(int(0, 20)),
  });
const kinds = ['Workshop', 'Workshop', 'club', 'AuthorTalk', 'Program'];
for (let i = 0; i < 36; i++) {
  const kind = pick(kinds);
  addProgram(kind, pick([1, 2, 3]), pick(['scheduled', 'done', 'done', 'cancelled']), {
    partner_id: chance(0.4) ? 4 : null,
    speaker_id: kind === 'AuthorTalk' ? authors[int(0, 7)].id : null,
  });
}
// Zamalek's only workshops are cancelled; Corniche hosts one live workshop
// that nobody is booked on (and is a partner on many others).
for (const p of programs) if (p.kind === 'Workshop' && p.host_id === 3) p.status = 'cancelled';
addProgram('Workshop', 3, 'cancelled');
const cornicheWorkshop = programs.length + 1;
addProgram('Workshop', 4, 'scheduled');
// An author whose only talk had no attendees, and one whose only talk is still scheduled.
const emptyTalk = programs.length + 1;
addProgram('AuthorTalk', 2, 'done', { speaker_id: authors[9].id });
addProgram('AuthorTalk', 1, 'scheduled', { speaker_id: authors[10].id });
insert('programs', programs);

const registrations = [];
const regStatuses = ['booked', 'booked', 'attended', 'attended', 'waitlisted', 'no_show', 'cancelled'];
for (const p of programs) {
  if (p.id === emptyTalk) {
    registrations.push({ id: registrations.length + 1, program_id: p.id, member_id: 3, status: 'no_show', registered_at: ts(5) });
    continue;
  }
  const n = p.id === cornicheWorkshop ? 3 : int(2, 9);
  const used = new Set();
  for (let i = 0; i < n; i++) {
    const m = pick(members).id;
    if (used.has(m)) continue;
    used.add(m);
    const status = p.id === cornicheWorkshop ? pick(['waitlisted', 'cancelled']) : pick(regStatuses);
    registrations.push({ id: registrations.length + 1, program_id: p.id, member_id: m, status, registered_at: ts(int(0, 300)) });
  }
}
insert('program_registrations', registrations);

// Keep SERIAL sequences ahead of the explicit ids.
for (const t of ['libraries', 'publishers', 'genres', 'books', 'copies', 'members', 'member_preferences', 'staff', 'loans', 'fines', 'payments', 'reservations', 'reviews', 'subjects', 'programs', 'program_registrations']) {
  out.push(`SELECT setval(pg_get_serial_sequence('"${t}"', 'id'), (SELECT MAX(id) FROM "${t}"));`);
}

writeFileSync(path.join(here, 'db', 'seed.sql'), '-- Generated by bench/generate-seed.mjs. Made-up data.\n' + out.join('\n\n') + '\n');
console.log(`wrote bench/db/seed.sql (${loans.length} loans, ${fines.length} fines, ${payments.length} payments, ${reviews.length} reviews)`);

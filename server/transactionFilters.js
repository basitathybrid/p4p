// Which transactions the pages show, and the search and filters of the supervisor's All Transactions page.

// The types people see. Old uploaded files also hold purchases and sales of Bitcoin, which are not
// part of Play4Perks: they stay stored, but no page shows them.
const TYPES = ['send', 'receive'];
const STATUS_GROUPS = {
  completed: ['completed'],
  pending: ['pending'],
  failed: ['failed', 'reject', 'rejected', 'expired', 'cancelled', 'canceled'],
  refunded: ['refunded'],
};

// A completed payment from a player into the game room: the same rule that sets tiers.
const COMPLETED_DEPOSIT_SQL = "t.transaction_type = 'send' AND LOWER(TRIM(t.transaction_status)) = 'completed' AND NULLIF(TRIM(t.gr_name), '') IS NOT NULL";

const SHOWN_TRANSACTIONS_SQL = "transaction_type IN ('send', 'receive')";

function isDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// % and _ typed in the search box are looked for as written.
const like = (value) => `%${value.replace(/[\\%_]/g, '\\$&')}%`;

// Turns the page's query into WHERE conditions on t (transactions) and a (applications).
// Always limited to one game room. Returns { error } when a filter makes no sense.
function transactionWhere(query, gameRoomId) {
  const where = ['t.game_room_id = ?', `t.${SHOWN_TRANSACTIONS_SQL}`];
  const params = [gameRoomId];
  const text = (key) => String(query[key] ?? '').trim();

  const search = text('search').slice(0, 100);
  if (search) {
    const matches = ['a.name LIKE ?', 't.transaction_id LIKE ?'];
    params.push(like(search), like(search));
    // Only something typed like a phone number is compared with phones, so searching for
    // "ABC-1" does not bring up every phone number with a 1 in it.
    const digits = search.replace(/\D/g, '');
    if (digits.length >= 3 && /^[\d\s()+.-]+$/.test(search)) {
      matches.push('t.phone LIKE ?');
      params.push(like(digits));
    }
    where.push(`(${matches.join(' OR ')})`);
  }

  const type = text('type');
  if (type) {
    if (!TYPES.includes(type)) return { error: 'Select a valid transaction type.' };
    where.push('t.transaction_type = ?');
    params.push(type);
  }

  const status = text('status');
  if (status) {
    if (!Object.hasOwn(STATUS_GROUPS, status)) return { error: 'Select a valid status.' };
    where.push('LOWER(TRIM(t.transaction_status)) IN (?)');
    params.push(STATUS_GROUPS[status]);
  }

  // Transaction times are stored as US Eastern clock time, so these are Eastern dates.
  const from = text('dateFrom');
  const to = text('dateTo');
  if ((from && !isDate(from)) || (to && !isDate(to))) return { error: 'Enter valid dates.' };
  if (from && to && from > to) return { error: 'The first date must be before the last date.' };
  if (from) {
    where.push('t.transaction_datetime >= ?');
    params.push(`${from} 00:00:00`);
  }
  if (to) {
    where.push('t.transaction_datetime < ? + INTERVAL 1 DAY');
    params.push(`${to} 00:00:00`);
  }
  return { sql: where.join(' AND '), params };
}

// The days the deposit total on that page is for: the dates chosen in the filter, or today.
function depositDays(query, today) {
  const from = String(query.dateFrom ?? '').trim() || null;
  const to = String(query.dateTo ?? '').trim() || null;
  return from || to ? { from, to } : { from: today, to: today };
}

module.exports = { depositDays, transactionWhere, COMPLETED_DEPOSIT_SQL, SHOWN_TRANSACTIONS_SQL, TYPES };

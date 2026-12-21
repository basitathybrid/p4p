// Turns rows from PayFe's Transaction Report API into the transactions P4P cares about.
// Pure functions: no database and no network, so every rule here is covered by tests.
//
// What PayFe confirmed (Hariom, 20–21 December 2026):
// - A game room's transactions have transactionSystem "BCS" and grName = the room's code
//   (6326749 for Freeplay Kingz). grName null means it is not a game room transaction.
// - amountUsd on a Send is BEFORE fees. The fees are separate rows (isFee = true) with the same
//   transactionId. Fee rows charged to the player count; the matching "Receive" fee row is the
//   other side of a fee (the fee account getting it) and must not be counted again.
// - Every Send and Receive has its own unique referenceId; fee rows can share one.
// - A refund or reversal is a new row with the same transactionId as the original payment.
// - A Pending payment changes in place to Completed or Failed within 24 hours.
// - Phone numbers ending in "_OLD" are PayFe test data and are ignored.

const { toEasternWallTime } = require('./easternTime');

const GAME_ROOM_SYSTEM = 'BCS';
const TEST_PHONE_SUFFIX = /_old$/i;
const REFUND_TYPE = /refund|revers/i;

const clean = (value) => (value === null || value === undefined ? '' : String(value).trim());

function normalizePhone(phone) {
  const digits = clean(phone).replace(/\D/g, '');
  return digits.length === 10 ? `1${digits}` : digits;
}

// Money as whole cents, so adding and subtracting fees never drifts.
function toCents(amount) {
  if (amount === null || amount === undefined || amount === '') return null;
  const number = Number(amount);
  if (!Number.isFinite(number) || number < 0) return null;
  return Math.round(number * 100);
}

const fromCents = (cents) => (cents === null ? null : cents / 100);

// PayFe times are UTC "yyyy-MM-dd HH:mm:ss". P4P stores transaction times as US Eastern wall
// time (same as the CSV upload), so both are kept.
function parsePayfeTime(value) {
  const text = clean(value);
  const match = text.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/);
  if (!match) return null;
  const instant = new Date(`${match[1]}T${match[2]}Z`);
  if (Number.isNaN(instant.getTime()) || instant.toISOString().slice(0, 19) !== `${match[1]}T${match[2]}`) return null;
  return { utc: text, eastern: toEasternWallTime(instant.toISOString()) };
}

// One PayFe row in a tidy shape, or { error } when a field we rely on is missing or broken.
function readRow(row) {
  if (!row || typeof row !== 'object') return { error: 'Row is not an object.' };
  const time = parsePayfeTime(row.transactionDateTime);
  const amountCents = toCents(row.amountUsd);
  const tidy = {
    phoneRaw: clean(row.phoneNumber),
    phone: normalizePhone(row.phoneNumber),
    transactionId: clean(row.transactionId), // a string, so leading zeroes stay
    referenceId: clean(row.referenceId),
    type: clean(row.transactionType),
    isFee: row.isFee === true,
    time,
    amountCents,
    amountSats: row.amountSats === null || row.amountSats === undefined ? null : clean(row.amountSats),
    status: clean(row.transactionStatus),
    system: clean(row.transactionSystem),
    grName: clean(row.grName),
  };
  if (!tidy.transactionId) return { error: 'Missing transactionId.' };
  if (!tidy.referenceId) return { error: 'Missing referenceId.' };
  if (!tidy.type) return { error: 'Missing transactionType.' };
  if (!time) return { error: 'Missing or invalid transactionDateTime.' };
  if (!tidy.status) return { error: 'Missing transactionStatus.' };
  return tidy;
}

const isRoomRow = (row, roomCode) => !row.isFee
  && row.system.toUpperCase() === GAME_ROOM_SYSTEM
  && row.grName === String(roomCode);

const isSend = (row) => row.type.toLowerCase() === 'send';
const isCompleted = (status) => status.toLowerCase() === 'completed';

// Keeps one game room's transactions from a PayFe report and works out the fees.
//
// Returns:
//   transactions: one entry per room transaction (referenceId is the key), each with
//     amountUsd (before fees), feeUsd, netAmountUsd (after fees; sends only) and, for a refund,
//     refundOfReferenceId.
//   counts: how many rows were kept, ignored and why (no personal data), for the sync page.
//   invalid: rows we could not read, with the reason (no phone numbers).
//
// storedSends (optional): Map of transactionId -> { referenceId, phone } for the room's payments
// kept from earlier checks. A later row on one of those IDs, on the same phone, is kept even if
// PayFe does not tag it with the room (a refund can come back as "Receive" or without the room
// code), so the refund is linked to the payment instead of being dropped.
function processReport(rows, { roomCode, storedSends = null }) {
  if (!clean(roomCode)) throw new Error('processReport needs the game room code.');
  const counts = {
    received: Array.isArray(rows) ? rows.length : 0,
    roomTransactions: 0,
    refunds: 0,
    feeRowsCounted: 0,
    feeRowsMirror: 0,
    testRowsIgnored: 0,
    otherRowsIgnored: 0,
    invalid: 0,
    repeatedInReport: 0,
  };
  const invalid = [];
  const readable = [];

  (Array.isArray(rows) ? rows : []).forEach((raw, index) => {
    const row = readRow(raw);
    if (row.error) {
      counts.invalid += 1;
      invalid.push({ index, reason: row.error });
      return;
    }
    if (TEST_PHONE_SUFFIX.test(row.phoneRaw)) {
      counts.testRowsIgnored += 1;
      return;
    }
    readable.push(row);
  });

  // The room's own rows, one per referenceId (a repeat inside one report keeps the last copy,
  // which is the newest status PayFe gave).
  const laterRowOfStoredSend = (row) => {
    const stored = storedSends && !row.isFee ? storedSends.get(row.transactionId) : null;
    return Boolean(stored && stored.referenceId !== row.referenceId && stored.phone === row.phone);
  };
  const kept = (row) => isRoomRow(row, roomCode) || laterRowOfStoredSend(row);
  const byReference = new Map();
  for (const row of readable) {
    if (!kept(row)) continue;
    if (!row.phone || row.amountCents === null) {
      counts.invalid += 1;
      invalid.push({ referenceId: row.referenceId, reason: row.phone ? 'Missing or invalid amountUsd.' : 'Missing phoneNumber.' });
      continue;
    }
    if (byReference.has(row.referenceId)) counts.repeatedInReport += 1;
    byReference.set(row.referenceId, row);
  }

  // The send each transactionId belongs to (the earliest one, if PayFe ever repeats it).
  const sendByTransaction = new Map();
  for (const row of [...byReference.values()].sort((a, b) => a.time.utc.localeCompare(b.time.utc))) {
    if (isSend(row) && !sendByTransaction.has(row.transactionId)) sendByTransaction.set(row.transactionId, row);
  }

  // Fees: rows with isFee on a room send's transactionId. Only the ones charged to the same
  // phone as the send count; a fee row on another phone, or a "Receive" fee row, is the fee
  // account's side of the same charge.
  const feeCents = new Map();
  const feeRows = new Map();
  const seenFeeReferences = new Set();
  for (const row of readable) {
    if (!row.isFee) {
      if (!kept(row)) counts.otherRowsIgnored += 1;
      continue;
    }
    const send = sendByTransaction.get(row.transactionId);
    if (!send) {
      counts.otherRowsIgnored += 1;
      continue;
    }
    const chargedToPlayer = row.phone === send.phone && row.type.toLowerCase() !== 'receive';
    if (!chargedToPlayer) {
      counts.feeRowsMirror += 1;
      continue;
    }
    const feeKey = `${row.referenceId}|${row.type}|${row.time.utc}|${row.amountCents}`;
    if (seenFeeReferences.has(feeKey)) {
      counts.repeatedInReport += 1;
      continue;
    }
    seenFeeReferences.add(feeKey);
    // A failed fee was not taken from the player.
    if (row.amountCents === null || row.status.toLowerCase() === 'failed') continue;
    counts.feeRowsCounted += 1;
    feeCents.set(row.transactionId, (feeCents.get(row.transactionId) || 0) + row.amountCents);
    if (!feeRows.has(row.transactionId)) feeRows.set(row.transactionId, []);
    feeRows.get(row.transactionId).push({ referenceId: row.referenceId, type: row.type, amountUsd: fromCents(row.amountCents), status: row.status });
  }

  const transactions = [];
  for (const row of byReference.values()) {
    const send = sendByTransaction.get(row.transactionId);
    const isOriginalSend = send && send.referenceId === row.referenceId;
    // A refund or reversal: a named refund type, or another row on a send's transactionId.
    const isRefund = REFUND_TYPE.test(row.type) || Boolean(send && !isOriginalSend);
    const fee = isOriginalSend ? (feeCents.get(row.transactionId) || 0) : 0;
    const net = isOriginalSend ? Math.max(0, row.amountCents - fee) : null;
    if (isRefund) counts.refunds += 1;
    else counts.roomTransactions += 1;

    transactions.push({
      referenceId: row.referenceId,
      transactionId: row.transactionId,
      phone: row.phone,
      type: row.type.toLowerCase(),
      kind: isRefund ? 'refund' : 'payment',
      refundOfReferenceId: isRefund && send && !isOriginalSend ? send.referenceId : null,
      status: row.status,
      completed: isCompleted(row.status),
      transactionSystem: row.system,
      grName: row.grName,
      occurredAtUtc: row.time.utc,
      occurredAtEastern: row.time.eastern,
      amountUsd: fromCents(row.amountCents),
      amountSats: row.amountSats,
      feeUsd: isOriginalSend ? fromCents(fee) : null,
      netAmountUsd: isOriginalSend ? fromCents(net) : null,
      fees: isOriginalSend ? (feeRows.get(row.transactionId) || []) : [],
    });
  }

  transactions.sort((a, b) => a.occurredAtUtc.localeCompare(b.occurredAtUtc) || a.referenceId.localeCompare(b.referenceId));
  return { transactions, counts, invalid };
}

// What to do with each processed transaction, given what is already stored (a Map of
// referenceId -> stored transaction). Re-fetching the last 24 hours brings the same rows back:
// unchanged ones are skipped, and a Pending that became Completed or Failed, or a fee that
// arrived later, becomes an update.
const TRACKED_FIELDS = ['status', 'amountUsd', 'feeUsd', 'netAmountUsd', 'kind', 'refundOfReferenceId'];

function planChanges(transactions, storedByReference) {
  const plan = { inserts: [], updates: [], unchanged: 0 };
  for (const transaction of transactions) {
    const stored = storedByReference.get(transaction.referenceId);
    if (!stored) {
      plan.inserts.push(transaction);
      continue;
    }
    const changed = TRACKED_FIELDS.filter((field) => (stored[field] ?? null) !== (transaction[field] ?? null));
    if (changed.length) {
      plan.updates.push({
        transaction,
        changed,
        statusChange: changed.includes('status') ? { from: stored.status, to: transaction.status } : null,
      });
    } else {
      plan.unchanged += 1;
    }
  }
  return plan;
}

module.exports = { normalizePhone, parsePayfeTime, planChanges, processReport, readRow };

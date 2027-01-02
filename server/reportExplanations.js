// A call for a manager that took long: a grandmaster asks the supervisor who finished it to explain why, from
// the Incident Reports page (Damian, 2027-01-02). The supervisor gets an alert and writes the answer, once.
// Only grandmasters can ask, and only they and the supervisor who was asked see any of it.
const express = require('express');
const db = require('./db');
const { requirePlatformOwner } = require('./roomFeatures');

const LONG_MINUTES = 15; // from this long on, a grandmaster can ask
const NOTE_MAX = 300;
const ANSWER_MIN = 10;
const ANSWER_MAX = 1000;

const problem = (res, status, code, message) => res.status(status).json({ success: false, code, message });
const clean = (value) => (typeof value === 'string' ? value.trim().replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n') : '');
const nameOf = (user) => String(user.name || user.username || 'Staff').slice(0, 255);
const ms = (seconds) => (seconds == null ? null : Number(seconds) * 1000);

// Pure: may this grandmaster ask about this report? `row` is a finished or open call with its two times in seconds.
function mayAsk(row, askerId) {
  return row.status === 'done' && !row.explainAskedAt && Boolean(Number(row.finisherActive))
    && Number(row.finishedById) !== Number(askerId) && Number(row.finishedAt) - Number(row.askedAt) >= LONG_MINUTES * 60;
}

// What a grandmaster reads of it in the list of reports.
const forOwner = (row, askerId) => ({
  canAsk: mayAsk(row, askerId),
  explain: row.explainAskedAt ? { askedBy: row.explainAskedBy, askedAt: ms(row.explainAskedAt), note: row.explainNote, answer: row.explanation, answeredAt: ms(row.explainedAt) } : null,
});

const COLUMNS = `h.finished_by_id AS finishedById, UNIX_TIMESTAMP(h.explain_asked_at) AS explainAskedAt, h.explain_asked_by_name AS explainAskedBy, h.explain_note AS explainNote,
  h.explanation, UNIX_TIMESTAMP(h.explained_at) AS explainedAt, EXISTS (SELECT 1 FROM supervisors person WHERE person.id = h.finished_by_id AND person.is_active = 1) AS finisherActive`;

// The alert is kept in the person's own game room, where their bell looks for it.
const tell = (connection, { id, title, message, eventKey, url, metadata, roomId = null }) => connection.query(
  `INSERT INTO notifications (recipient_role, recipient_id, title, message, notification_type, event_key, action_url, metadata, game_room_id)
   SELECT 'supervisor', CAST(id AS CHAR), ?, ?, 'info', ?, ?, ?, COALESCE(?, game_room_id) FROM supervisors WHERE id = ? AND is_active = 1`,
  [title, message, eventKey, url, JSON.stringify(metadata), roomId, id],
);

// Inside the chat's own router, after its sign-in checks.
function addExplanations(router) {
  const json = express.json({ limit: '12kb' });
  const inOneGo = (work, failed) => async (req, res) => {
    let connection;
    try {
      connection = await db.getConnection();
      await connection.beginTransaction();
      const refused = await work(req, connection);
      if (refused) { await connection.rollback(); return problem(res, ...refused); }
      await connection.commit();
      return res.json({ success: true });
    } catch (error) {
      await connection?.rollback().catch(() => {});
      console.error(`${failed}:`, error);
      return problem(res, 500, 'SERVER_ERROR', 'Something went wrong. Please try again.');
    } finally {
      connection?.release();
    }
  };

  router.post('/help/:id/explain', requirePlatformOwner, json, inOneGo(async (req, connection) => {
    const note = clean(req.body?.note);
    if (note.length > NOTE_MAX) return [400, 'VALIDATION_ERROR', `Your message can have up to ${NOTE_MAX} characters.`];
    const id = Number(req.params.id) || 0;
    const [[row]] = await connection.query(
      `SELECT h.status, h.finished_by_name AS finishedBy, h.asked_by_name AS askedBy, UNIX_TIMESTAMP(h.created_at) AS askedAt, UNIX_TIMESTAMP(h.finished_at) AS finishedAt, ${COLUMNS}
       FROM chat_help_requests h WHERE h.id = ? FOR UPDATE`,
      [id],
    );
    if (!row) return [404, 'NOT_FOUND', 'This report was not found.'];
    if (row.explainAskedAt) return [409, 'ALREADY_ASKED', `${row.explainAskedBy} already asked for an explanation.`];
    if (!mayAsk(row, req.user.id)) return [409, 'CANNOT_ASK', `You can ask about a case another supervisor solved in ${LONG_MINUTES} minutes or more.`];
    await connection.query('UPDATE chat_help_requests SET explain_asked_at = NOW(), explain_asked_by_id = ?, explain_asked_by_name = ?, explain_note = ? WHERE id = ?', [Number(req.user.id), nameOf(req.user), note || null, id]);
    await tell(connection, {
      id: row.finishedById, title: 'Please explain a long case',
      message: `${nameOf(req.user)} asks why helping ${row.askedBy} took so long.${note ? ` “${note}”` : ''}`,
      eventKey: `chat-help:explain:${id}`, url: `/supervisor/incident-reports?explain=${id}`, metadata: { kind: 'explain_report', helpId: id, actionLabel: 'Write your explanation' },
    });
    return null;
  }, 'ask for an explanation failed'));

  // What this supervisor was asked and has not answered yet, from every game room they helped in.
  router.get('/explanations', async (req, res) => {
    if (req.user.role !== 'supervisor') return problem(res, 403, 'FORBIDDEN', 'Access denied.');
    try {
      const [rows] = await db.query(
        `SELECT h.id, h.player_name AS player, h.asked_by_name AS askedBy, h.issue, h.actions, UNIX_TIMESTAMP(h.created_at) AS askedAt, UNIX_TIMESTAMP(h.finished_at) AS finishedAt,
           room.name AS room, h.explain_asked_by_name AS explainAskedBy, h.explain_note AS note
         FROM chat_help_requests h JOIN game_rooms room ON room.id = h.game_room_id
         WHERE h.finished_by_id = ? AND h.explain_asked_at IS NOT NULL AND h.explained_at IS NULL ORDER BY h.explain_asked_at, h.id LIMIT 50`,
        [Number(req.user.id)],
      );
      return res.json({ success: true, explanations: rows.map((row) => ({ ...row, id: Number(row.id), askedAt: ms(row.askedAt), finishedAt: ms(row.finishedAt) })) });
    } catch (error) {
      console.error('list explanations failed:', error);
      return problem(res, 500, 'SERVER_ERROR', 'Unable to load what you were asked.');
    }
  });

  router.post('/help/:id/explanation', json, inOneGo(async (req, connection) => {
    if (req.user.role !== 'supervisor') return [403, 'FORBIDDEN', 'Access denied.'];
    const answer = clean(req.body?.answer);
    if (answer.length < ANSWER_MIN) return [400, 'VALIDATION_ERROR', 'Write a few words about why it took long.'];
    if (answer.length > ANSWER_MAX) return [400, 'VALIDATION_ERROR', `Your explanation can have up to ${ANSWER_MAX} characters.`];
    const id = Number(req.params.id) || 0;
    const [[row]] = await connection.query(
      `SELECT game_room_id AS roomId, explain_asked_by_id AS askerId, explained_at AS explainedAt, asked_by_name AS askedBy
       FROM chat_help_requests WHERE id = ? AND finished_by_id = ? AND explain_asked_at IS NOT NULL FOR UPDATE`,
      [id, Number(req.user.id)],
    );
    if (!row) return [404, 'NOT_FOUND', 'This request was not found.'];
    if (row.explainedAt) return [409, 'ALREADY_ANSWERED', 'You already sent this explanation.'];
    await connection.query('UPDATE chat_help_requests SET explanation = ?, explained_at = NOW() WHERE id = ?', [answer, id]);
    await tell(connection, {
      id: row.askerId, roomId: row.roomId, title: 'Explanation received',
      message: `${nameOf(req.user)} explained why helping ${row.askedBy} took long.`,
      eventKey: `chat-help:explained:${id}`, url: `/supervisor/incident-reports?report=${id}`, metadata: { kind: 'report_explained', helpId: id, actionLabel: 'Read the explanation' },
    });
    return null;
  }, 'save explanation failed'));
}

module.exports = { addExplanations, forOwner, mayAsk, COLUMNS };

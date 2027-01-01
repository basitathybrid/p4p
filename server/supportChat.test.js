const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'support-chat-test-secret';
const os = require('os');
const fsSync = require('fs');
const path = require('path');
// Chat files go to a throwaway folder in tests (no S3 bucket is set).
process.env.AWS_S3_BUCKET = ''; // dotenv never overrides a variable that is already set
process.env.CHAT_ATTACHMENT_STORAGE_DIR = fsSync.mkdtempSync(path.join(os.tmpdir(), 'p4p-chat-files-'));
const db = require('./db');
require('./gameRooms').isActiveStaff = async () => true; // staff accounts here are all switched on
// Every game room has every feature switched on in these tests.
require('./roomFeatures').readFeatureRows = async () => [];
Object.assign(require('./disableRule'), { accountOf: async () => ({ disabled: false }), accountsOf: async () => new Map() }); // the 30-day rule has its own tests
const { app } = require('./index');
const { signCustomerToken, signSupervisorToken, signBasicUserToken, signAnonymousSupportToken } = require('./auth');
const { validateFile, chatFileType, deleteExpiredMessages } = require('./supportChat');

const prechatDetails = { facebookName: 'Player Name', currentIssue: 'Need help', groupName: 'My Group' };
const startChatOptions = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(prechatDetails) };

test('a chat file is what it holds, whatever its name says', () => {
  const jpeg = Buffer.from([255, 216, 255, 224]);
  const mp4 = Buffer.from('0000ftypisom');
  const mov = Buffer.from('0000ftypqt  ');
  assert.equal(chatFileType('image/png', jpeg), 'image/jpeg');
  assert.equal(chatFileType('application/octet-stream', jpeg), 'image/jpeg');
  assert.equal(chatFileType('image/jpeg', jpeg), 'image/jpeg');
  assert.equal(chatFileType('application/octet-stream', mp4), 'video/mp4');
  assert.equal(chatFileType('video/mp4', mov), 'video/quicktime');
  assert.equal(chatFileType('video/quicktime', mov), 'video/quicktime');
  assert.equal(chatFileType('application/octet-stream', Buffer.from('0000ftyp3gp4')), 'video/3gpp');
  // An iPhone photo with a .jpg name still gets the iPhone photo message.
  assert.equal(chatFileType('image/jpeg', Buffer.from('0000ftypheic')), 'image/heic');
  assert.match(validateFile(chatFileType('image/png', Buffer.from('hello')), Buffer.from('hello')), /does not match/);
  assert.match(validateFile(chatFileType('text/html', Buffer.from('<html>')), Buffer.from('<html>')), /Only/);
});

test('unread counts and read receipts are scoped to each recipient and shared by staff', async () => {
  const originalQuery = db.query;
  const sessionId = '00000000-0000-4000-8000-000000000001';
  const rows = [
    { id: 1, phone: 'customer-one', role: 'customer', read: false },
    { id: 2, phone: 'customer-one', role: 'customer', read: false },
    { id: 3, phone: 'customer-one', role: 'supervisor', read: false },
    { id: 4, phone: 'customer-two', role: 'basic', read: false },
    { id: 5, sessionId, role: 'anonymous', read: false },
    { id: 6, sessionId, role: 'basic', read: false },
    { id: 7, phone: 'customer-one', role: 'customer', read: false, expired: true },
  ];
  db.query = async (sql, params = []) => {
    if (sql.startsWith('SELECT is_active FROM game_rooms')) return [[{ is_active: 1 }]];
    if (sql.includes('FROM applications WHERE')) return [[{ status: 'approved', phone: params[0], name: 'Player' }]];
    if (sql.includes('FROM chat_help_requests')) return [[]];
    if (sql.includes('is_active = 1')) return [[{ id: params[0] }]];
    if (sql.includes('SELECT id FROM support_messages')) return [[{ id: 1 }]];
    if (sql.includes('COUNT(*) AS unreadCount')) {
      assert.match(sql, /INTERVAL 30 DAY/);
      const staff = sql.includes("m.sender_role IN ('customer', 'anonymous')");
      const selected = rows.filter((row) => !row.read && !row.expired && (
        staff ? ['customer', 'anonymous'].includes(row.role)
          : (row.phone === params[0] || row.sessionId === params[0]) && ['supervisor', 'basic'].includes(row.role)
      ));
      return [[{ unreadCount: selected.length }]];
    }
    if (sql.includes('UPDATE support_messages SET read_at')) {
      assert.match(sql, /id <= \?/);
      assert.match(sql, /INTERVAL 30 DAY/);
      // The conversation key, then its game room (Freeplay Kingz, room 1).
      const [key, gameRoomId, throughId, ...roles] = params;
      assert.equal(gameRoomId, 1);
      const selected = rows.filter((row) => !row.read && !row.expired && row.id <= throughId
        && (row.phone === key || row.sessionId === key) && roles.includes(row.role));
      selected.forEach((row) => { row.read = true; });
      return [{ affectedRows: selected.length }];
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  };
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/support`;
  const supervisor = signSupervisorToken({ id: 1 });
  const basic = signBasicUserToken({ id: 2 });
  const customer = signCustomerToken('customer-one');
  const other = signCustomerToken('customer-two');
  const anonymous = signAnonymousSupportToken(sessionId);
  const headers = (token) => ({ Authorization: `Bearer ${token}` });
  const count = async (token) => (await (await fetch(`${base}/unread`, { headers: headers(token) })).json()).unreadCount;
  const mark = async (token, conversation, throughId) => fetch(`${base}/conversations/${encodeURIComponent(conversation)}/read`, {
    method: 'POST',
    headers: { ...headers(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ throughId }),
  });
  try {
    assert.equal((await fetch(`${base}/unread`)).status, 401);
    assert.equal(await count(supervisor), 3);
    assert.equal(await count(basic), 3);
    assert.equal(await count(customer), 1);
    assert.equal(await count(other), 1);
    assert.equal(await count(anonymous), 1);
    assert.equal((await mark(supervisor, 'customer-one', 1)).status, 200);
    assert.equal(await count(basic), 2);
    assert.equal(await count(customer), 1);
    assert.equal((await mark(basic, 'customer-one', 2)).status, 200);
    assert.equal(await count(supervisor), 1);
    assert.equal((await mark(customer, 'customer-two', 6)).status, 200);
    assert.equal(await count(customer), 0);
    assert.equal(await count(other), 1);
    assert.equal((await mark(anonymous, `anon:${sessionId}`, 6)).status, 200);
    assert.equal(await count(anonymous), 0);
    assert.equal(await count(supervisor), 1);
    assert.equal((await mark(anonymous, 'anon:00000000-0000-4000-8000-000000000002', 6)).status, 403);
    assert.equal((await mark(supervisor, `anon:${sessionId}`, -1)).status, 400);
    assert.equal((await mark(supervisor, `anon:${sessionId}`, 5)).status, 200);
    assert.equal(await count(basic), 0);
  } finally {
    db.query = originalQuery;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('support chat isolates customers, prevents staff initiation and streams updates', async () => {
  const query = db.query;
  const execute = db.execute;
  const calls = [];
  db.query = async (sql, params = []) => {
    if (sql.startsWith('SELECT is_active FROM game_rooms')) return [[{ is_active: 1 }]];
    calls.push({ sql, params });
    if (sql.includes('FROM applications WHERE')) return [[{ status: 'approved', phone: params[0], name: 'Registered Player' }]];
    if (sql.includes('FROM chat_help_requests')) return [[]];
    if (sql.includes('is_active = 1')) return [params[0] === 99 ? [] : [{ id: params[0] }]];
    if (sql.includes('SELECT id FROM support_messages')) return [params[0] === 'new-customer' ? [] : [{ id: 1 }]];
    if (sql.includes('attachment_data FROM support_messages')) return [[]];
    if (sql.includes('FROM support_messages WHERE customer_phone')) return [[{
      id: 1, senderRole: 'customer', senderName: 'Customer', body: 'Hello', createdAt: new Date(),
    }]];
    if (sql.includes('JOIN applications')) return [[]];
    throw new Error(`Unexpected SQL: ${sql}`);
  };
  db.execute = async (sql, params) => { calls.push({ sql, params }); return [{ insertId: 2 }]; };
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/support`;
  const customer = signCustomerToken('customer-one');
  const other = signCustomerToken('customer-two');
  const supervisor = signSupervisorToken({ id: 1, name: 'Supervisor' });
  const basic = signBasicUserToken({ id: 2, name: 'Basic' });
  const headers = (token) => ({ Authorization: `Bearer ${token}` });
  const controllers = [];
  try {
    assert.equal((await fetch(`${base}/conversations`)).status, 401);
    const unauthenticatedStream = await fetch(`${base}/events`);
    assert.equal(unauthenticatedStream.status, 401);
    assert.match(unauthenticatedStream.headers.get('cache-control'), /no-store/);
    assert.equal((await fetch(`${base}/conversations`, { headers: headers(customer) })).status, 403);
    assert.equal((await fetch(`${base}/conversations`, { headers: headers(signBasicUserToken({ id: 99 })) })).status, 403);
    for (const token of [supervisor, basic]) {
      assert.equal((await fetch(`${base}/conversations`, { headers: headers(token) })).status, 200);
      assert.equal((await fetch(`${base}/conversations/new-customer/messages`, {
        method: 'POST', headers: { ...headers(token), 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Hello' }),
      })).status, 404);
    }
    assert.equal((await fetch(`${base}/conversations/customer-two/messages`, { headers: headers(customer) })).status, 200);
    const uncachedHistory = await fetch(`${base}/conversations/customer-two/messages`, { headers: headers(customer) });
    assert.equal(uncachedHistory.headers.get('cache-control'), 'private, no-store');
    assert.equal((await uncachedHistory.json()).messages[0].senderName, 'Registered Player');
    for (const token of [supervisor, basic]) {
      const history = await fetch(`${base}/conversations/customer-one/messages`, { headers: headers(token) });
      assert.equal((await history.json()).messages[0].senderName, 'Registered Player');
    }
    const uncachedInbox = await fetch(`${base}/conversations`, { headers: headers(basic) });
    assert.equal(uncachedInbox.headers.get('cache-control'), 'private, no-store');
    const historyQuery = calls.find((call) => call.sql.includes('sender_role AS senderRole'));
    assert.equal(historyQuery.params[0], 'customer-one');
    assert.match(historyQuery.sql, /INTERVAL 30 DAY/);
    assert.equal((await fetch(`${base}/conversations/customer-two/attachments/1`, { headers: headers(customer) })).status, 404);
    assert.equal(calls.find((call) => call.sql.includes('attachment_data FROM support_messages')).params[1], 'customer-one');

    const streams = [];
    for (const token of [customer, other, basic]) {
      const controller = new AbortController();
      controllers.push(controller);
      const response = await fetch(`${base}/events`, { headers: headers(token), signal: controller.signal });
      assert.match(response.headers.get('cache-control'), /no-store/);
      const reader = response.body.getReader();
      await reader.read();
      streams.push(reader);
    }
    const send = await fetch(`${base}/conversations/me/messages`, {
      method: 'POST', headers: { ...headers(customer), 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Hello' }),
    });
    assert.equal(send.status, 201);
    assert.equal(calls.find((call) => call.sql.includes('INSERT INTO support_messages')).params[0], 'customer-one');
    for (const reader of [streams[0], streams[2]]) {
      const result = await reader.read();
      assert.match(Buffer.from(result.value).toString(), /event: change/);
    }
    const otherResult = await Promise.race([streams[1].read().then(() => 'received'), new Promise((resolve) => setTimeout(() => resolve('no event'), 100))]);
    assert.equal(otherResult, 'no event');
    assert.equal((await fetch(`${base}/conversations/me/attachments`, {
      method: 'POST', headers: { ...headers(customer), 'Content-Type': 'application/pdf', 'X-File-Name': 'test.pdf' }, body: 'not a pdf',
    })).status, 400);
    assert.equal((await fetch(`${base}/conversations/me/attachments`, {
      method: 'POST', headers: { ...headers(customer), 'Content-Type': 'application/pdf', 'X-File-Name': 'test.pdf' }, body: '%PDF-1.7\n',
    })).status, 201);
    assert.equal((await fetch(`${base}/conversations/me/messages`, {
      method: 'POST', headers: { ...headers(customer), 'Content-Type': 'application/json' }, body: JSON.stringify({ message: ' '.repeat(5) }),
    })).status, 400);
  } finally {
    controllers.forEach((controller) => controller.abort());
    db.query = query;
    db.execute = execute;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('anonymous support sessions can message staff and are available in the shared inbox', async () => {
  const query = db.query;
  const execute = db.execute;
  const savedMessages = [];
  const savedAttachments = [];
  let savedDetails;
  let sessionId;
  db.query = async (sql, params = []) => {
    if (sql.startsWith('SELECT is_active FROM game_rooms')) return [[{ is_active: 1 }]];
    if (sql.includes('FROM chat_help_requests')) return [[]];
    if (sql.includes('is_active = 1')) return [[{ id: params[0] }]];
    if (sql.includes('SELECT id FROM support_messages WHERE anonymous_session_id')) return [[{ id: 1 }]];
    if (sql.includes('JSON_EXTRACT(prechat_details')) {
      assert.equal(params[0], sessionId);
      assert.match(sql, /INTERVAL 30 DAY/);
      return [[savedDetails]];
    }
    if (sql.includes('attachment_data FROM support_messages')) {
      const attachment = savedAttachments.find((item) => item.id === params[0] && item.sessionId === params[1]);
      return [attachment ? [{
        attachment_name: attachment.name,
        attachment_type: attachment.type,
        attachment_key: attachment.key,
        attachment_data: null,
      }] : []];
    }
    if (sql.includes('sender_role AS senderRole')) {
      return [[...savedMessages].reverse().map((message, index) => ({
        id: index + 1,
        senderRole: message[2],
        senderName: message[3],
        body: message[4],
        createdAt: new Date(),
      }))];
    }
    if (sql.includes('JOIN applications')) {
      assert.match(sql, /JSON_EXTRACT\(details\.prechat_details, '\$\.facebookName'\)/);
      assert.match(sql, /details\.anonymous_session_id = m\.anonymous_session_id/);
      assert.match(sql, /details\.created_at >= DATE_SUB\(NOW\(\), INTERVAL 30 DAY\)/);
      return [[{
        phone: `anon:${sessionId}`,
        name: savedDetails.facebookName,
        isAnonymous: 1,
        lastMessageId: 1,
        lastMessageAt: new Date(),
      }]];
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  };
  db.execute = async (sql, params) => {
    assert.match(sql, /anonymous_session_id/);
    if (sql.includes('attachment_key') && params[6]) {
      assert.match(params[8], /^\d{4}-\d{2}\/[0-9a-f-]{36}$/, 'the file is saved outside the database and only its key is stored');
      const id = 100 + savedAttachments.length;
      savedAttachments.push({
        id,
        sessionId: params[1],
        senderRole: params[2],
        name: params[6],
        type: params[7],
        key: params[8],
      });
      return [{ insertId: id }];
    }
    if (sql.includes('prechat_details')) {
      savedDetails = JSON.parse(params[2]);
      savedMessages.push([null, params[0], 'anonymous', 'Anonymous visitor', params[1]]);
    } else {
      // Kept as phone, session, role, name, body...: the staff account ID (params[4]) is left out.
      savedMessages.push([...params.slice(0, 4), ...params.slice(5)]);
    }
    return [{ insertId: savedMessages.length }];
  };

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/support`;
  const supervisor = signSupervisorToken({ id: 1, name: 'Supervisor' });
  const basic = signBasicUserToken({ id: 2, name: 'Basic' });
  const headers = (token) => ({ Authorization: `Bearer ${token}` });
  const controllers = [];
  try {
    for (const invalid of [
      {},
      { ...prechatDetails, facebookName: '   ' },
      { ...prechatDetails, groupName: 'x'.repeat(256) },
      { ...prechatDetails, currentIssue: 'x'.repeat(4001) },
      { ...prechatDetails, facebookName: 123 },
    ]) {
      assert.equal((await fetch(`${base}/anonymous/session`, {
        ...startChatOptions, body: JSON.stringify(invalid),
      })).status, 400);
    }
    assert.equal(savedMessages.length, 0);
    const createResponse = await fetch(`${base}/anonymous/session`, startChatOptions);
    assert.equal(createResponse.status, 201);
    const session = await createResponse.json();
    assert.deepEqual(savedDetails, prechatDetails);
    sessionId = session.sessionId;
    assert.match(sessionId, /^[0-9a-f-]{36}$/i);
    const thread = `${base}/conversations/${encodeURIComponent(`anon:${sessionId}`)}`;
    assert.equal((await fetch(`${base}/conversations/${encodeURIComponent('anon:00000000-0000-4000-8000-000000000001')}/messages`, {
      headers: headers(session.token),
    })).status, 403);
    const streamController = new AbortController();
    controllers.push(streamController);
    const stream = await fetch(`${base}/events`, {
      headers: headers(session.token),
      signal: streamController.signal,
    });
    const reader = stream.body.getReader();
    await reader.read();

    const sendResponse = await fetch(`${thread}/messages`, {
      method: 'POST',
      headers: { ...headers(session.token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hello support' }),
    });
    assert.equal(sendResponse.status, 201);
    assert.equal(savedMessages[1][0], null);
    assert.equal(savedMessages[1][1], sessionId);
    assert.equal(savedMessages[1][2], 'anonymous');
    assert.equal(savedMessages[1][3], 'Anonymous visitor');
    assert.match(Buffer.from((await reader.read()).value).toString(), /event: change/);

    const anonymousAttachment = await fetch(`${thread}/attachments`, {
      method: 'POST',
      headers: { ...headers(session.token), 'Content-Type': 'application/pdf', 'X-File-Name': 'visitor.pdf' },
      body: '%PDF-1.7\nvisitor file',
    });
    assert.equal(anonymousAttachment.status, 201);
    const staffDownload = await fetch(`${thread}/attachments/100`, { headers: headers(supervisor) });
    assert.equal(staffDownload.status, 200);
    assert.equal(await staffDownload.text(), '%PDF-1.7\nvisitor file');

    const inboxResponse = await fetch(`${base}/conversations`, { headers: headers(supervisor) });
    assert.equal(inboxResponse.status, 200);
    const inbox = await inboxResponse.json();
    assert.equal(inbox.conversations[0].phone, `anon:${sessionId}`);
    assert.equal(inbox.conversations[0].name, prechatDetails.facebookName);
    assert.equal(inbox.conversations[0].isAnonymous, 1);
    assert.equal(inbox.conversations[0].isActive, true);

    const replyResponse = await fetch(`${thread}/messages`, {
      method: 'POST',
      headers: { ...headers(supervisor), 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'We can help' }),
    });
    assert.equal(replyResponse.status, 201);
    assert.match(Buffer.from((await reader.read()).value).toString(), /event: change/);
    const basicAttachment = await fetch(`${thread}/attachments`, {
      method: 'POST',
      headers: { ...headers(basic), 'Content-Type': 'application/pdf', 'X-File-Name': 'basic.pdf' },
      body: '%PDF-1.7\nbasic file',
    });
    assert.equal(basicAttachment.status, 201);
    const anonymousDownload = await fetch(`${thread}/attachments/101`, { headers: headers(session.token) });
    assert.equal(anonymousDownload.status, 200);
    assert.equal(await anonymousDownload.text(), '%PDF-1.7\nbasic file');
    const supervisorAttachment = await fetch(`${thread}/attachments`, {
      method: 'POST',
      headers: { ...headers(supervisor), 'Content-Type': 'application/pdf', 'X-File-Name': 'supervisor.pdf' },
      body: '%PDF-1.7\nsupervisor file',
    });
    assert.equal(supervisorAttachment.status, 201);
    const secondAnonymousDownload = await fetch(`${thread}/attachments/102`, { headers: headers(session.token) });
    assert.equal(secondAnonymousDownload.status, 200);
    assert.equal(await secondAnonymousDownload.text(), '%PDF-1.7\nsupervisor file');
    const historyResponse = await fetch(`${thread}/messages`, { headers: headers(session.token) });
    const history = await historyResponse.json();
    assert.equal(history.messages[2].senderRole, 'supervisor');
    assert.equal(history.messages[2].body, 'We can help');
    assert.equal(history.prechatDetails, undefined);
    for (const token of [supervisor, basic]) {
      const staffHistory = await (await fetch(`${thread}/messages?before=2`, { headers: headers(token) })).json();
      assert.deepEqual(staffHistory.prechatDetails, prechatDetails);
    }

    assert.equal((await fetch(`${base}/anonymous/session/end`, {
      method: 'POST', headers: headers(session.token),
    })).status, 200);
    const restoredDetails = await fetch(`${base}/anonymous/session/details`, { headers: headers(session.token) });
    assert.equal(restoredDetails.status, 200);
    assert.equal(restoredDetails.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual((await restoredDetails.json()).details, prechatDetails);
    assert.equal((await fetch(`${base}/anonymous/session/details`, { headers: headers(supervisor) })).status, 403);
    assert.equal((await fetch(`${base}/anonymous/session/details`)).status, 401);
    const inactiveHistory = await (await fetch(`${thread}/messages`, { headers: headers(basic) })).json();
    assert.equal(inactiveHistory.isActive, false);
    assert.equal(inactiveHistory.messages.length, 3);
    assert.deepEqual(inactiveHistory.prechatDetails, prechatDetails);
    const inactiveInbox = await (await fetch(`${base}/conversations`, { headers: headers(basic) })).json();
    assert.equal(inactiveInbox.conversations[0].isActive, false);
    for (const token of [supervisor, basic]) {
      const response = await fetch(`${thread}/messages`, {
        method: 'POST',
        headers: { ...headers(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Too late' }),
      });
      assert.equal(response.status, 409);
      assert.equal((await response.json()).code, 'CHAT_SESSION_INACTIVE');
      assert.equal((await fetch(`${thread}/attachments`, {
        method: 'POST',
        headers: { ...headers(token), 'Content-Type': 'application/pdf', 'X-File-Name': 'test.pdf' },
        body: '%PDF-1.7\n',
      })).status, 409);
    }
    assert.equal(savedMessages.length, 3);
    const endedStream = await fetch(`${base}/events`, { headers: headers(session.token) });
    assert.equal(endedStream.status, 410);
    assert.match(endedStream.headers.get('cache-control'), /no-store/);
  } finally {
    controllers.forEach((controller) => controller.abort());
    db.query = query;
    db.execute = execute;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('disconnected anonymous sessions are inactive and may reconnect only during the grace period', async () => {
  const query = db.query;
  const execute = db.execute;
  db.query = async (sql, params = []) => {
    if (sql.startsWith('SELECT is_active FROM game_rooms')) return [[{ is_active: 1 }]];
    if (sql.includes('FROM chat_help_requests')) return [[]];
    if (sql.includes('is_active = 1')) return [[{ id: params[0] }]];
    if (sql.includes('SELECT id FROM support_messages WHERE anonymous_session_id')) return [[{ id: 1 }]];
    if (sql.includes('JSON_EXTRACT(prechat_details')) return [[prechatDetails]];
    if (sql.includes('sender_role AS senderRole')) return [[]];
    throw new Error(`Unexpected SQL: ${sql}`);
  };
  db.execute = async () => [{ insertId: 1 }];
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/support`;
  const headers = (token) => ({ Authorization: `Bearer ${token}` });
  const controllers = [];
  try {
    const session = await (await fetch(`${base}/anonymous/session`, startChatOptions)).json();
    const staff = signSupervisorToken({ id: 1 });
    const staffController = new AbortController();
    controllers.push(staffController);
    const staffReader = (await fetch(`${base}/events`, { headers: headers(staff), signal: staffController.signal })).body.getReader();
    await staffReader.read();
    const firstController = new AbortController();
    controllers.push(firstController);
    const stream = await fetch(`${base}/events`, { headers: headers(session.token), signal: firstController.signal });
    await stream.body.getReader().read();
    await staffReader.read();
    const thread = `${base}/conversations/${encodeURIComponent(`anon:${session.sessionId}`)}`;
    firstController.abort();
    await staffReader.read();
    const history = await (await fetch(`${thread}/messages`, { headers: headers(staff) })).json();
    assert.equal(history.isActive, false);
    const inactiveReply = await fetch(`${thread}/messages`, {
      method: 'POST', headers: { ...headers(staff), 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Reply' }),
    });
    assert.equal(inactiveReply.status, 409);

    const secondController = new AbortController();
    controllers.push(secondController);
    const secondStream = await fetch(`${base}/events`, { headers: headers(session.token), signal: secondController.signal });
    await secondStream.body.getReader().read();
    assert.equal((await (await fetch(`${thread}/messages`, { headers: headers(staff) })).json()).isActive, true);
    secondController.abort();
    await new Promise((resolve) => setTimeout(resolve, 10200));
    assert.equal((await fetch(`${base}/events`, { headers: headers(session.token) })).status, 410);
    assert.equal((await (await fetch(`${thread}/messages`, { headers: headers(staff) })).json()).isActive, false);
  } finally {
    controllers.forEach((controller) => controller.abort());
    db.query = query;
    db.execute = execute;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('after a server restart, visitors with messages get their chat back; others and ended chats do not', async () => {
  const query = db.query;
  const { randomUUID } = require('crypto');
  const known = randomUUID();
  const unknown = randomUUID();
  db.query = async (sql, params = []) => {
    if (sql.startsWith('SELECT is_active FROM game_rooms')) return [[{ is_active: 1 }]];
    if (sql.includes('FROM chat_help_requests')) return [[]];
    if (sql.includes('is_active = 1')) return [[{ id: params[0] }]];
    if (sql.includes('SELECT id FROM support_messages WHERE anonymous_session_id')) return [params[0] === known ? [{ id: 1 }] : []];
    if (sql.includes('JSON_EXTRACT(prechat_details')) return [[prechatDetails]];
    if (sql.includes('sender_role AS senderRole')) return [[]];
    throw new Error(`Unexpected SQL: ${sql}`);
  };
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/support`;
  const headers = (token) => ({ Authorization: `Bearer ${token}` });
  const controller = new AbortController();
  try {
    // A visitor whose chat started before the restart: this server has never seen it.
    const knownToken = signAnonymousSupportToken(known);
    const stream = await fetch(`${base}/events`, { headers: headers(knownToken), signal: controller.signal });
    assert.equal(stream.status, 200);
    await stream.body.getReader().read();
    const staff = signSupervisorToken({ id: 1 });
    const thread = `${base}/conversations/${encodeURIComponent(`anon:${known}`)}`;
    assert.equal((await (await fetch(`${thread}/messages`, { headers: headers(staff) })).json()).isActive, true);

    // A chat with no messages is not brought back.
    assert.equal((await fetch(`${base}/events`, { headers: headers(signAnonymousSupportToken(unknown)) })).status, 410);

    // Once the visitor ends the chat, it stays ended.
    controller.abort();
    assert.equal((await fetch(`${base}/anonymous/session/end`, { method: 'POST', headers: headers(knownToken) })).status, 200);
    assert.equal((await fetch(`${base}/events`, { headers: headers(knownToken) })).status, 410);
  } finally {
    controller.abort();
    db.query = query;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('support attachment limits and signatures are enforced', () => {
  assert.equal(validateFile('application/pdf', Buffer.from('%PDF-1.7')), null);
  assert.match(validateFile('image/heic', Buffer.from('0000ftypheic')), /HEIC photos are not supported/);
  assert.equal(validateFile('image/png', Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), null);
  assert.equal(validateFile('video/mp4', Buffer.from('0000ftypisom')), null);
  assert.equal(validateFile('video/quicktime', Buffer.from('0000ftypqt  ')), null);
  assert.equal(validateFile('video/3gpp', Buffer.from('0000ftyp3gp4')), null);
  assert.equal(validateFile('video/3gpp2', Buffer.from('0000ftyp3g2a')), null);
  assert.equal(validateFile('video/webm', Buffer.from([0x1a, 0x45, 0xdf, 0xa3])), null);
  assert.match(validateFile('image/png', Buffer.from('fake')), /does not match/);
  assert.match(validateFile('video/mp4', Buffer.from('not a video')), /does not match/);
  assert.match(validateFile('text/html', Buffer.from('hello')), /Only/);
  assert.match(validateFile('application/pdf', Buffer.alloc(50 * 1024 * 1024 + 1)), /50 MB/);
  assert.equal(validateFile('application/pdf', Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(50 * 1024 * 1024 - 5)])), null);
});

test('retention keeps messages 90 days, then deletes rows and their files in batches', async () => {
  const query = db.query;
  const { storeChatAttachment, readChatAttachment } = require('./services/chatAttachmentStorage');
  const oldKey = await storeChatAttachment('application/pdf', Buffer.from('%PDF-old'));
  const recentKey = await storeChatAttachment('application/pdf', Buffer.from('%PDF-recent'));
  const rows = [
    { id: 1, ageDays: 91, attachmentKey: null },
    { id: 2, ageDays: 91, attachmentKey: oldKey },
    { id: 3, ageDays: 45, attachmentKey: null },
    { id: 4, ageDays: 45, attachmentKey: recentKey },
  ];
  const sqls = [];
  db.query = async (sql, params) => {
    if (sql.startsWith('SELECT is_active FROM game_rooms')) return [[{ is_active: 1 }]];
    sqls.push(sql);
    if (sql.startsWith('SELECT')) {
      assert.match(sql, /INTERVAL 90 DAY/);
      return [rows.filter((row) => row.ageDays > 90).slice(0, 500).map(({ id, attachmentKey }) => ({ id, attachmentKey }))];
    }
    assert.equal(sql, 'DELETE FROM support_messages WHERE id IN (?)');
    for (const id of params[0]) rows.splice(rows.findIndex((row) => row.id === id), 1);
    return [{ affectedRows: params[0].length }];
  };
  try {
    await deleteExpiredMessages();
    assert.deepEqual(rows.map((row) => row.id), [3, 4], 'messages between 30 and 90 days old are kept');
    assert.equal(await readChatAttachment(oldKey), null, 'the old file is deleted with its message');
    assert.equal((await readChatAttachment(recentKey)).toString(), '%PDF-recent');
    assert.equal(sqls.length, 2);

    let batches = 0;
    db.query = async (sql) => {
      if (sql.startsWith('SELECT is_active FROM game_rooms')) return [[{ is_active: 1 }]];
      if (sql.startsWith('SELECT')) {
        batches += 1;
        const size = batches === 1 ? 500 : 1;
        return [Array.from({ length: size }, (_, index) => ({ id: batches * 1000 + index, attachmentKey: null }))];
      }
      return [{ affectedRows: 1 }];
    };
    await deleteExpiredMessages();
    assert.equal(batches, 2);
    db.query = async () => { throw new Error('database unavailable'); };
    await assert.rejects(deleteExpiredMessages(), /database unavailable/);
  } finally { db.query = query; }
});

test('staff see who answered each reply and which replies are theirs; players get no staff IDs', async () => {
  const query = db.query;
  const execute = db.execute;
  const inserts = [];
  db.query = async (sql, params = []) => {
    if (sql.startsWith('SELECT is_active FROM game_rooms')) return [[{ is_active: 1 }]];
    if (sql.includes('FROM applications WHERE')) return [[{ status: 'approved', phone: params[0], name: 'Player One' }]];
    if (sql.includes('FROM chat_help_requests')) return [[]];
    if (sql.includes('is_active = 1')) return [[{ id: params[0] }]];
    if (sql.includes('SELECT id FROM support_messages')) return [[{ id: 1 }]];
    if (sql.includes('FROM support_messages WHERE customer_phone')) return [[
      { id: 4, senderRole: 'basic', senderName: 'Tahir', senderStaffId: 7, body: 'Basic reply', roomName: 'Tap Kingz', createdAt: new Date(), secondsAgo: 1 },
      { id: 3, senderRole: 'supervisor', senderName: 'Old Name Match', senderStaffId: null, body: 'Old reply', roomName: 'Tap Kingz', createdAt: new Date(), secondsAgo: 2 },
      { id: 2, senderRole: 'supervisor', senderName: 'Maria', senderStaffId: 1, body: 'Maria reply', roomName: 'Tap Kingz', createdAt: new Date(), secondsAgo: 3 },
      { id: 1, senderRole: 'customer', senderName: 'Customer', senderStaffId: null, body: 'Help', roomName: 'Tap Kingz', createdAt: new Date(), secondsAgo: 4 },
    ]];
    throw new Error(`Unexpected SQL: ${sql}`);
  };
  db.execute = async (sql, params) => { inserts.push({ sql, params }); return [{ insertId: 5 }]; };
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/support`;
  const get = async (token) => (await (await fetch(`${base}/conversations/player-one/messages`, { headers: { Authorization: `Bearer ${token}` } })).json()).messages;
  try {
    const maria = await get(signSupervisorToken({ id: 1, name: 'Maria' }));
    assert.deepEqual(maria.map((m) => [m.senderName, m.answeredByYou]), [
      ['Player One', undefined], ['Maria', true], ['Old Name Match', false], ['Tahir', false],
    ]);
    const other = await get(signSupervisorToken({ id: 2, name: 'Old Name Match' }));
    assert.deepEqual(other.map((m) => m.answeredByYou), [undefined, false, true, false], 'an older reply with no account matches by name');
    const tahir = await get(signBasicUserToken({ id: 7, name: 'Tahir' }));
    assert.deepEqual(tahir.map((m) => m.answeredByYou), [undefined, false, false, true], 'a basic user with the same ID as a supervisor is a different person');
    const player = await get(signCustomerToken('player-one'));
    assert.ok(player.every((m) => !('answeredByYou' in m) && !('senderStaffId' in m)), 'players never get staff account details');
    assert.deepEqual(player.map((m) => m.senderName), ['Player One', 'Tap Kingz', 'Tap Kingz', 'Tap Kingz'], 'players read the game room, whoever answered');
    assert.ok(!/Maria"|Tahir|Old Name Match/.test(JSON.stringify(player)) && player.every((m) => !('roomName' in m)), 'and never a staff name');
    assert.deepEqual(maria.map((m) => m.roomName), [undefined, 'Tap Kingz', 'Tap Kingz', 'Tap Kingz']);

    await fetch(`${base}/conversations/player-one/messages`, {
      method: 'POST', headers: { Authorization: `Bearer ${signBasicUserToken({ id: 7, name: 'Tahir' })}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'On it' }),
    });
    await fetch(`${base}/conversations/me/messages`, {
      method: 'POST', headers: { Authorization: `Bearer ${signCustomerToken('player-one')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Thanks' }),
    });
    assert.deepEqual(inserts.map((call) => [call.params[2], call.params[3], call.params[4]]), [
      ['basic', 'Tahir', 7],
      ['customer', 'Customer', null],
    ], 'a staff reply saves who sent it; a player message saves no staff account');
  } finally {
    db.query = query;
    db.execute = execute;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('a chat video plays in parts from a link made only for who may open the chat', async () => {
  const { byteRange } = require('./services/objectStorage');
  const { storeChatAttachment } = require('./services/chatAttachmentStorage');
  assert.deepEqual(byteRange(undefined, 10), { start: 0, end: 9 });
  assert.deepEqual(byteRange('bytes=0-', 10), { start: 0, end: 9 });
  assert.deepEqual(byteRange('bytes=2-4', 10), { start: 2, end: 4 });
  assert.deepEqual(byteRange('bytes=8-99', 10), { start: 8, end: 9 });
  assert.deepEqual(byteRange('bytes=-3', 10), { start: 7, end: 9 });
  for (const wrong of ['bytes=10-', 'bytes=5-2', 'bytes=-', 'lines=1-2', 'bytes=0-1,4-5']) assert.equal(byteRange(wrong, 10), null, wrong);

  const key = await storeChatAttachment('video/quicktime', Buffer.from('0123456789'));
  const originalQuery = db.query;
  db.query = async (sql, params = []) => {
    if (sql.startsWith('SELECT is_active FROM game_rooms')) return [[{ is_active: 1 }]];
    if (sql.includes('FROM applications WHERE')) return [[{ status: 'approved', phone: params[0], name: 'Player' }]];
    if (sql.includes('attachment_type, attachment_key')) return [params[0] === 7 ? [{ attachment_type: 'video/quicktime', attachment_key: key }] : []];
    if (sql.startsWith('SELECT id FROM support_messages')) {
      assert.match(sql, /customer_phone = \? AND game_room_id = \?/);
      return [params[0] === 7 && params[1] === 'customer-one' ? [{ id: 7 }] : []];
    }
    return [[]];
  };
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const root = `http://127.0.0.1:${server.address().port}/api`;
  const as = (token) => ({ headers: { Authorization: `Bearer ${token}` } });
  const [owner, other] = ['customer-one', 'customer-two'].map((phone) => signCustomerToken(phone, 1));
  const link = (id, who) => fetch(`${root}/support/conversations/me/attachments/${id}/link`, who);
  try {
    assert.equal((await link(7)).status, 401);
    assert.equal((await link(7, as(other))).status, 404);
    assert.equal((await link(8, as(owner))).status, 404);
    const { token } = await (await link(7, as(owner))).json();
    const part = await fetch(`${root}/support-video/${token}`, { headers: { Range: 'bytes=2-4' } });
    assert.deepEqual([part.status, part.headers.get('content-range'), part.headers.get('content-type'), await part.text()], [206, 'bytes 2-4/10', 'video/mp4', '234']);
    const whole = await fetch(`${root}/support-video/${token}`);
    assert.deepEqual([whole.status, whole.headers.get('accept-ranges'), await whole.text()], [200, 'bytes', '0123456789']);
    assert.equal((await fetch(`${root}/support-video/${token}`, { headers: { Range: 'bytes=50-' } })).status, 416);
    // A sign-in opens no video, and a video link signs nobody in.
    assert.equal((await fetch(`${root}/support-video/${owner}`)).status, 403);
    assert.equal((await fetch(`${root}/support/unread`, as(token))).status, 401);
  } finally {
    db.query = originalQuery;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

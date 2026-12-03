const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'support-chat-test-secret';
const db = require('./db');
const { app } = require('./index');
const { signCustomerToken, signSupervisorToken, signBasicUserToken } = require('./auth');
const { validateFile, deleteExpiredMessages } = require('./supportChat');

const prechatDetails = { facebookName: 'Player Name', currentIssue: 'Need help', groupName: 'My Group' };
const startChatOptions = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(prechatDetails) };

test('support chat isolates customers, prevents staff initiation and streams updates', async () => {
  const query = db.query;
  const execute = db.execute;
  const calls = [];
  db.query = async (sql, params = []) => {
    calls.push({ sql, params });
    if (sql.includes('is_active = 1')) return [params[0] === 99 ? [] : [{ id: params[0] }]];
    if (sql.includes('FROM applications WHERE')) return [[{ phone: params[0] }]];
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
  let savedDetails;
  let sessionId;
  db.query = async (sql, params = []) => {
    if (sql.includes('is_active = 1')) return [[{ id: params[0] }]];
    if (sql.includes('SELECT id FROM support_messages WHERE anonymous_session_id')) return [[{ id: 1 }]];
    if (sql.includes('JSON_EXTRACT(prechat_details')) {
      assert.equal(params[0], sessionId);
      assert.match(sql, /INTERVAL 30 DAY/);
      return [[savedDetails]];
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
    if (sql.includes('prechat_details')) {
      savedDetails = JSON.parse(params[2]);
      savedMessages.push([null, params[0], 'anonymous', 'Anonymous visitor', params[1]]);
    } else {
      savedMessages.push(params);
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

test('support attachment limits and signatures are enforced', () => {
  assert.equal(validateFile('application/pdf', Buffer.from('%PDF-1.7')), null);
  assert.equal(validateFile('image/png', Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), null);
  assert.match(validateFile('image/png', Buffer.from('fake')), /does not match/);
  assert.match(validateFile('text/html', Buffer.from('hello')), /Only/);
  assert.match(validateFile('application/pdf', Buffer.alloc(50 * 1024 * 1024 + 1)), /50 MB/);
  assert.equal(validateFile('application/pdf', Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(50 * 1024 * 1024 - 5)])), null);
});

test('retention deletes old messages in batches and propagates errors', async () => {
  const query = db.query;
  let count = 0;
  db.query = async (sql) => {
    assert.match(sql, /created_at < DATE_SUB\(NOW\(\), INTERVAL 30 DAY\) LIMIT 500/);
    return [{ affectedRows: count++ === 0 ? 500 : 1 }];
  };
  try {
    await deleteExpiredMessages();
    assert.equal(count, 2);
    db.query = async () => { throw new Error('database unavailable'); };
    await assert.rejects(deleteExpiredMessages(), /database unavailable/);
  } finally { db.query = query; }
});

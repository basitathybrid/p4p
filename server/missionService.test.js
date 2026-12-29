const test = require('node:test');
const assert = require('node:assert/strict');

const {
  calculateLoginStreak,
  getCustomerMissionActivity,
  getMissionProgress,
  awardCompletedMissions,
} = require('./missionService');

// Not about the $25 rules (bonusRules.test.js): every player may have everything.
require('./bonusRules').readPlayer = async () => ({ loaded: 25, byHand: false, tier: 'Gold', usedPoints: 0, birthdayDollars: 0, pointsPerDollar: 1000 });

test('login streak counts consecutive days through today or yesterday', () => {
  assert.equal(calculateLoginStreak(['2026-11-12', '2026-11-11', '2026-11-10'], '2026-11-12'), 3);
  assert.equal(calculateLoginStreak(['2026-11-11', '2026-11-10'], '2026-11-12'), 2);
  assert.equal(calculateLoginStreak(['2026-11-09'], '2026-11-12'), 0);
});

test('mission awards are only inserted when the corresponding target is reached', async () => {
  const awards = [];
  const conn = {
    async query(sql, params) {
      if (sql.startsWith('SELECT mission_id FROM customer_points_ledger')) return [awards.filter((award) => award[3] === params[2]).map((award) => ({ mission_id: award[1] }))];
      if (sql.includes('FROM daily_missions')) {
        return [[
          { id: 1, title: 'Transactions', mission_type: 'Transaction Count', target: 3, reward_points: 250 },
          { id: 2, title: 'Streak', mission_type: 'Login Streak', target: 2, reward_points: 100 },
          { id: 3, title: 'More transactions', mission_type: 'Transaction Count', target: 10, reward_points: 500 },
        ]];
      }
      if (sql.includes('INSERT INTO customer_points_ledger')) {
        awards.push(params);
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };

  await awardCompletedMissions(conn, '19195550147', 1, {
    today: '2026-11-12',
    transactionCount: 3,
    loginDates: ['2026-11-12', '2026-11-11'],
    lastMissionAwards: new Map(),
  });

  assert.deepEqual(awards, [
    ['19195550147', 1, 250, '2026-11-12', 'Transactions', 1],
    ['19195550147', 2, 100, '2026-11-12', 'Streak', 1],
  ]);
});

test('streak cycles award once on the final login day and restart independently', async () => {
  const missions = [
    { id: 1, mission_type: 'Login Streak', target: 3, reward_points: 50 },
    { id: 2, mission_type: 'Login Streak', target: 2, reward_points: 20 },
  ];
  const loginDates = [];
  const awards = [];
  let today;
  const conn = {
    async query(sql, params) {
      if (sql.startsWith('SELECT mission_id FROM customer_points_ledger')) return [awards.filter((award) => award.date === params[2]).map((award) => ({ mission_id: award.missionId }))];
      if (sql.includes('SELECT COUNT(*) AS transaction_count')) return [[{ transaction_count: 0 }]];
      if (sql.includes('FROM customer_login_days')) return [loginDates.map((date) => ({ activity_date: date }))];
      if (sql.includes('FROM customer_points_ledger')) {
        return [missions.flatMap((mission) => {
          const previousDates = awards
            .filter((award) => award.missionId === mission.id && award.date < today)
            .map((award) => award.date).sort();
          return previousDates.length ? [{ mission_id: mission.id, last_award_date: previousDates.at(-1) }] : [];
        })];
      }
      if (sql.includes('FROM daily_missions')) return [missions];
      if (sql.includes('INSERT INTO customer_points_ledger')) {
        const [, missionId, points, date] = params;
        if (!awards.some((award) => award.missionId === missionId && award.date === date)) {
          awards.push({ missionId, points, date });
        }
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  async function check(date, login, expected) {
    today = date;
    if (login && !loginDates.includes(date)) loginDates.push(date);
    const activity = await getCustomerMissionActivity(conn, 'customer', 1, today);
    assert.deepEqual(missions.map((mission) => getMissionProgress(mission, activity)), expected);
    await awardCompletedMissions(conn, 'customer', 1, activity);
  }

  await check('2026-11-01', true, [1, 1]);
  await check('2026-11-01', true, [1, 1]);
  await check('2026-11-02', true, [2, 2]);
  await check('2026-11-03', true, [3, 1]);
  await check('2026-11-03', true, [3, 1]);
  await check('2026-11-04', false, [0, 1]);
  await check('2026-11-04', true, [1, 2]);
  await check('2026-11-05', true, [2, 1]);
  await check('2026-11-06', true, [3, 2]);

  assert.deepEqual(awards, [
    { missionId: 2, points: 20, date: '2026-11-02' },
    { missionId: 1, points: 50, date: '2026-11-03' },
    { missionId: 2, points: 20, date: '2026-11-04' },
    { missionId: 1, points: 50, date: '2026-11-06' },
    { missionId: 2, points: 20, date: '2026-11-06' },
  ]);
  assert.equal(awards.reduce((sum, award) => sum + award.points, 0), 160);
});

test('a missed day breaks mission progress and yesterday alone cannot trigger an award', async () => {
  const mission = { id: 1, mission_type: 'Login Streak', target: 2, reward_points: 50 };
  const awards = [];
  const conn = {
    async query(sql, params) {
      if (sql.startsWith('SELECT mission_id FROM customer_points_ledger')) return [awards.filter((award) => award[3] === params[2]).map((award) => ({ mission_id: award[1] }))];
      if (sql.includes('FROM daily_missions')) return [[mission]];
      if (sql.includes('INSERT INTO customer_points_ledger')) {
        awards.push(params);
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  const activity = {
    today: '2026-11-03',
    transactionCount: 0,
    loginDates: ['2026-11-01', '2026-11-02'],
    lastMissionAwards: new Map(),
  };
  assert.equal(getMissionProgress(mission, activity), 2);
  await awardCompletedMissions(conn, 'customer', 1, activity);
  assert.deepEqual(awards, []);

  activity.today = '2026-11-04';
  assert.equal(getMissionProgress(mission, activity), 0);
  activity.loginDates.push('2026-11-04');
  assert.equal(getMissionProgress(mission, activity), 1);
});

test('a one-day mission starts a new cycle only after its award date', () => {
  const mission = { id: 1, mission_type: 'Login Streak', target: 1 };
  const activity = {
    today: '2026-11-02',
    loginDates: ['2026-11-01'],
    lastMissionAwards: new Map([['1', '2026-11-01']]),
  };
  assert.equal(getMissionProgress(mission, activity), 0);
  activity.loginDates.push('2026-11-02');
  assert.equal(getMissionProgress(mission, activity), 1);
});

const { creditTransactionMissions } = require('./missionService');

test('the 5 AM upload credits transaction missions for the mission days in the file', async () => {
  const missions = [
    { id: 1, title: 'Complete 3 transactions', mission_type: 'Transaction Count', target: 3, reward_points: 250 },
    { id: 2, title: 'Keep Your Streak', mission_type: 'Login Streak', target: 1, reward_points: 100 },
    { id: 4, title: 'Complete 5 transactions', mission_type: 'Transaction Count', target: 5, reward_points: 600 },
  ];
  // Completed sends with a GR Name, by mission day.
  const sendsPerDay = { '2026-12-01': 4, '2026-11-25': 9 };
  const countQueries = [];
  const ledger = [];
  const notifications = [];
  const conn = {
    async query(sql, params) {
      if (sql.startsWith('SELECT mission_id FROM customer_points_ledger')) return [ledger.filter((row) => row.day === params[2]).map((row) => ({ mission_id: row.missionId }))];
      if (sql.includes('SELECT COUNT(*) AS transaction_count')) {
        countQueries.push({ sql, params });
        return [[{ transaction_count: sendsPerDay[params[2].slice(0, 10)] || 0 }]];
      }
      if (sql.includes('FROM customer_login_days')) return [[{ activity_date: '2026-12-01' }]];
      if (sql.includes('GROUP BY mission_id')) return [[]];
      if (sql.includes('FROM daily_missions')) return [missions];
      if (sql.includes('INSERT INTO customer_points_ledger')) {
        const [, missionId, , day] = params;
        if (ledger.some((row) => row.missionId === missionId && row.day === day)) return [{ affectedRows: 0 }];
        ledger.push({ missionId, day });
        return [{ affectedRows: 1 }];
      }
      if (sql.startsWith('SELECT * FROM notifications')) return [[{ id: params[0], metadata: null }]];
      if (sql.includes('notifications')) {
        if (/INSERT/i.test(sql)) notifications.push(params);
        return [{ insertId: notifications.length, affectedRows: 1 }];
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  const uploadedAt = new Date('2026-12-02T10:00:00Z'); // Dec 2, 5:00 AM Eastern
  const file = ['2026-12-01 18:20:11', '2026-12-01 23:10:40', '2026-12-02 01:30:00', '2026-11-25 20:00:00'];

  const credited = await creditTransactionMissions(conn, '15550000002', 1, file, uploadedAt);

  // Dec 1 evening and Dec 2 1:30 AM are both the Dec 1 mission day; Nov 25 is too old to credit.
  assert.deepEqual(credited, [{ day: '2026-12-01', missionId: 1 }]);
  assert.deepEqual(countQueries[0].params, ['15550000002', 1, '2026-12-01 05:00:00', '2026-12-02 05:00:00']);
  assert.equal(countQueries.length, 1);
  assert.match(countQueries[0].sql, /transaction_type\)\) = 'send'/);
  assert.match(countQueries[0].sql, /NULLIF\(TRIM\(gr_name\), ''\) IS NOT NULL/);
  // The login streak is never credited by an upload.
  assert.ok(!ledger.some((row) => row.missionId === 2));
  assert.equal(notifications.length, 1);

  // Uploading the same file again credits nothing more.
  assert.deepEqual(await creditTransactionMissions(conn, '15550000002', 1, file, uploadedAt), []);
  assert.equal(ledger.length, 1);
});

test('opening the app while signed in records the streak day, once per 5 AM to 5 AM day', async () => {
  const db = require('./db');
  const { refreshCustomerMissionAwards } = require('./missionService');
  const { missionDayString } = require('./easternTime');
  const loginDays = new Set();
  const inserts = [];
  const conn = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    async query(sql, params) {
      if (sql.includes('INSERT IGNORE INTO customer_login_days')) {
        inserts.push(params);
        loginDays.add(params[1]);
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('SELECT COUNT(*) AS transaction_count')) return [[{ transaction_count: 0 }]];
      if (sql.includes('FROM customer_login_days')) return [[...loginDays].map((day) => ({ activity_date: day }))];
      if (sql.includes('GROUP BY mission_id')) return [[]];
      if (sql.includes('FROM daily_missions')) return [[]];
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  const originalConnection = db.getConnection;
  db.getConnection = async () => conn;
  try {
    const activity = await refreshCustomerMissionAwards('15550000002', 1);
    await refreshCustomerMissionAwards('15550000002', 1);
    assert.deepEqual(inserts.map((params) => params[1]), [missionDayString(), missionDayString()]);
    assert.equal(loginDays.size, 1);
    assert.equal(activity.loginStreak, 1);
  } finally {
    db.getConnection = originalConnection;
  }
});

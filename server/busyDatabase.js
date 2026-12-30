// Many people at the same moment. By default MySQL also locks the empty place around a row that is
// not there yet, so two new players each hold what the other needs and one of them is dropped.
//   beginCalmly  starts a transaction that locks only the rows it really touches;
//   tryAgain     runs the whole work once more when the database still dropped it. The work must be
//                one transaction: when it is dropped, nothing of it was saved.
const DROPPED = ['ER_LOCK_DEADLOCK', 'ER_DUP_ENTRY'];
const TRIES = 6;

async function beginCalmly(conn) {
  await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED'); // the next transaction only
  await conn.beginTransaction();
}

const tryAgain = (work) => async (...args) => {
  for (let time = 1; ; time += 1) {
    try {
      return await work(...args);
    } catch (error) {
      if (time >= TRIES || !DROPPED.includes(error.code)) throw error;
      await new Promise((resolve) => { setTimeout(resolve, 20 * time + Math.random() * 60 * time); });
    }
  }
};

module.exports = { beginCalmly, tryAgain };

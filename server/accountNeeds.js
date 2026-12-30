// What a player can tick on the form that the staff send in the chat (Damian, 2026-12-30), and the
// words the staff read for it. The app keeps the same list in client/src/accountNeeds.js.
const NEEDS = {
  lost_id: 'lost Mobile ID',
  password: 'forgot password',
  new_account: 'needs a new account',
  other: 'something else',
};
// The two forms the staff can send. The text is what an app that does not know the form yet shows.
const CARDS = {
  lost: 'Lost game ID: please fill in the short form in this chat.',
  new: 'New game account: please fill in the short form in this chat.',
};
const NOTE_MAX = 200;

const readNeeds = (saved) => String(saved || '').split(',').filter((need) => Object.hasOwn(NEEDS, need));

module.exports = { NEEDS, CARDS, NOTE_MAX, readNeeds };

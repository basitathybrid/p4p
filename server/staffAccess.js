// What each basic user may open. The game room's master chooses it on the Staff page
// (Damian, 2026-12-30: "allow game room owner master acct to edit access for basic users").
// Nothing chosen (NULL) is everything, as before. Only the chat is the messenger-only account.
const AREAS = ['players', 'edit_players', 'tiers', 'game_credit', 'missions', 'birthday', 'ids', 'chat'];

// Open to every basic user: their own sign-in, name, picture and password, and the counts on Home.
const ALWAYS = /^\/api\/(features|updates|notifications|auth\/session|auth\/change-password|basic\/profile|basic\/profile-picture|basic\/summary)(\/|$)/;
const PATHS = {
  players: /^\/api\/(basic\/customers|supervisor\/customers|bonus\/players|internal\/customers\/[^/]+\/profile)(\/|$)/,
  edit_players: /^\/api\/(review\/applications|internal\/customers\/[^/]+\/status)(\/|$)/,
  tiers: /^\/api\/tier-thresholds(\/|$)/,
  game_credit: /^\/api\/game-credit(\/|$)/,
  missions: /^\/api\/supervisor\/missions(\/|$)/,
  birthday: /^\/api\/birthday\/(freeplay|birthdays)(\/|$)/,
  ids: /^\/api\/birthday\/verifications(\/|$)/,
  chat: /^\/api\/(support|basic\/push)(\/|$)/,
};

// Pure: anything not named above is refused, so a new address is closed until it is added here.
function mayOpen(areas, url) {
  const path = String(url || '').split('?')[0].toLowerCase();
  return ALWAYS.test(path) || areas.some((area) => PATHS[area]?.test(path));
}

// From the database: null for everything, else the list.
function storedAreas(row) {
  if (row?.access_areas == null) return null;
  const chosen = String(row.access_areas).split(',');
  return AREAS.filter((area) => chosen.includes(area));
}

const effectiveAreas = (row) => (Number(row.messenger_only) ? ['chat'] : storedAreas(row) || AREAS);

// From the page: the list in our own order, or null when it is not usable. Changing players'
// details is no use without seeing them.
function readAreas(value) {
  if (!Array.isArray(value) || !value.length || value.some((area) => !AREAS.includes(area))) return null;
  const areas = AREAS.filter((area) => value.includes(area));
  return areas.includes('edit_players') && !areas.includes('players') ? null : areas;
}

// How a list is kept: the two columns of basic_users.
const toColumns = (areas) => ({
  messengerOnly: areas.length === 1 && areas[0] === 'chat' ? 1 : 0,
  accessAreas: areas.length === AREAS.length || (areas.length === 1 && areas[0] === 'chat') ? null : areas.join(','),
});

module.exports = { AREAS, mayOpen, storedAreas, effectiveAreas, readAreas, toColumns };

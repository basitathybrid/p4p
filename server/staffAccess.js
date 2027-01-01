// What each basic user may open. The game room's master chooses it on the Staff page
// (Damian, 2026-12-30: "allow game room owner master acct to edit access for basic users").
// Nothing chosen (NULL) is everything as before, but never approving new players: that is only for whom the
// game room's master ticked it (the owner, 2026-12-30). Only the chat is the messenger-only account.
const USUAL = ['players', 'edit_players', 'tiers', 'game_credit', 'missions', 'birthday', 'ids', 'chat'];

// Supervisors' and masters' work a master may hand to a basic user ("give master acct to give any permission to
// basic user its on them", the owner, 2026-12-30), and the addresses each one opens. Managing staff is left out on
// purpose: who has it could give themselves everything. What belongs to the grandmaster is never here.
const MANAGE = {
  phone_changes: [/^\/api\/phone-changes(\/|$)/],
  signup_problems: [/^\/api\/signup-problems(\/|$)/],
  scanner: [/^\/api\/supervisor\/scan(\/|$)/],
  manage_players: [/^\/api\/supervisor\/players(\/|$)/, /^\/api\/bonus\/players(\/|$)/, /^\/api\/review\/customers(\/|$)/, /^\/api\/supervisor\/customers\/[^/]+\/mission-rewards(\/|$)/],
  transactions: [/^\/api\/supervisor\/transactions(\/|$)/],
  credit_requests: [/^\/api\/game-credit\/(summary|requests)(\/|$)/],
  change_credit: [/^\/api\/game-credit\/config(\/|$)/],
  game_accounts: [/^\/api\/game-accounts\/(summary|requests)(\/|$)/],
  change_tiers: [/^\/api\/(tier-thresholds|tier-period|supervisor\/tier-configuration|supervisor\/tier-welcome)(\/|$)/, /^\/api\/(review\/customers(\/|$)|supervisor\/customers\/?$)/],
  change_missions: [/^\/api\/supervisor\/missions(\/|$)/],
  give_birthday: [/^\/api\/birthday\/(freeplay|birthdays)(\/|$)/],
  check_ids: [/^\/api\/birthday\/verifications(\/|$)/],
  cashback: [/^\/api\/cashback\/(manage|settings|payments)(\/|$)/],
  promos: [/^\/api\/(promos|championship|promo-picture)(\/|$)/, /^\/api\/feed\/(manage\/rewards(\/|$)|posts\/?$)/],
  daily_spin: [/^\/api\/spin\/(manage|settings)(\/|$)/],
  referrals: [/^\/api\/referrals(\/|$)/],
  community: [/^\/api\/feed(?!\/manage\/rewards)(\/|$)/],
  lounge: [/^\/api\/lounge\/(reports|bans|nicknames)(\/|$)/],
  banners: [/^\/api\/(banners|room-logo)\/manage(\/|$)/],
  games: [/^\/api\/games\/manage(\/|$)/, /^\/api\/mini-games\/(manage|settings)(\/|$)/],
  messages: [/^\/api\/supervisor\/messages(\/|$)/],
  analytics: [/^\/api\/supervisor\/room-numbers(\/|$)/],
  audit: [/^\/api\/supervisor\/audit-logs(\/|$)/],
  incidents: [/^\/api\/support\/incident-reports(\/|$)/],
  feature_requests: [/^\/api\/supervisor\/feature-requests(\/|$)/],
};
const AREAS = ['players', 'edit_players', 'approve_players', 'tiers', 'game_credit', 'missions', 'birthday', 'ids', 'chat', ...Object.keys(MANAGE)];
// Changing something is no use without seeing it.
const NEEDS = { edit_players: 'players', manage_players: 'edit_players', change_tiers: 'tiers', change_credit: 'game_credit', change_missions: 'missions', give_birthday: 'birthday', check_ids: 'ids' };

// Open to every basic user: their own sign-in, name, picture and password, and the counts on Home.
const ALWAYS = /^\/api\/(features|updates|notifications|auth\/session|auth\/change-password|basic\/profile|basic\/profile-picture|basic\/summary)(\/|$)/;
const PATHS = {
  players: /^\/api\/(basic\/customers|supervisor\/customers|bonus\/players|internal\/customers\/[^/]+\/profile)(\/|$)/,
  edit_players: /^\/api\/(review\/applications|internal\/customers\/[^/]+\/status)(\/|$)/,
  approve_players: /^\/api\/(basic\/approvals|member-approvals)(\/|$)/,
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
  return ALWAYS.test(path) || areas.some((area) => PATHS[area]?.test(path)) || mayManage(areas, url);
}

// Pure: may a basic user do a supervisor's or master's work at this address? `areas` null: never.
function mayManage(areas, url) {
  const path = String(url || '').split('?')[0].toLowerCase();
  return Array.isArray(areas) && areas.some((area) => MANAGE[area]?.some((pages) => pages.test(path)));
}

// From the database: null for the usual pages, else the list.
function storedAreas(row) {
  if (row?.access_areas == null) return null;
  const chosen = String(row.access_areas).split(',');
  return AREAS.filter((area) => chosen.includes(area));
}

const effectiveAreas = (row) => (Number(row.messenger_only) ? ['chat'] : storedAreas(row) || USUAL);
const isUsual = (areas) => areas.length === USUAL.length && USUAL.every((area) => areas.includes(area));

// From the page: the list in our own order, or null when it is not usable.
function readAreas(value) {
  if (!Array.isArray(value) || !value.length || value.some((area) => !AREAS.includes(area))) return null;
  const areas = AREAS.filter((area) => value.includes(area));
  return areas.some((area) => NEEDS[area] && !areas.includes(NEEDS[area])) ? null : areas;
}

// How a list is kept: the two columns of basic_users.
const toColumns = (areas) => ({
  messengerOnly: areas.length === 1 && areas[0] === 'chat' ? 1 : 0,
  accessAreas: isUsual(areas) || (areas.length === 1 && areas[0] === 'chat') ? null : areas.join(','),
});

module.exports = { AREAS, USUAL, MANAGE, NEEDS, mayOpen, mayManage, storedAreas, effectiveAreas, readAreas, toColumns };

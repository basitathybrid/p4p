// Ready-made numbers for a room's settings (Damian, 2026-12-28): Careful, Recommended and
// Generous. Choosing one only fills in the form; nothing changes until it is saved.
// 100 points are worth $1 in a new game room.

const spinPrizes = (points) => [28, 4, 24, 8, 16, 2, 12, 6].map((chance, index) => ({ points: String(points[index]), chance: String(chance) }))
const rates = (Bronze, Silver, Gold, Diamond) => ({ Bronze, Silver, Gold, Diamond })
const mission = (title, target, reward, missionType = 'Transaction Count') => ({ title, missionType, target: String(target), reward: String(reward) })

export const SUGGESTIONS = {
  spin: [
    { name: 'Careful', note: '500 points a day for all players', values: { dailyPoints: '500', prizes: spinPrizes([5, 25, 5, 15, 10, 50, 10, 20]) } },
    { name: 'Recommended', note: '1,000 points a day for all players', values: { dailyPoints: '1000', prizes: spinPrizes([5, 50, 10, 25, 15, 100, 20, 30]) } },
    { name: 'Generous', note: '3,000 points a day for all players', values: { dailyPoints: '3000', prizes: spinPrizes([10, 100, 20, 50, 30, 250, 40, 60]) } },
  ],
  cashback: [
    { name: 'Careful', note: '0.5% to 2%, at most $50 a player', values: { rates: rates('0.5', '1', '1.5', '2'), monthlyLimit: '50' } },
    { name: 'Recommended', note: '1% to 5%, no limit', values: { rates: rates('1', '2', '3', '5'), monthlyLimit: '' } },
    { name: 'Generous', note: '2% to 8%, no limit', values: { rates: rates('2', '3', '5', '8'), monthlyLimit: '' } },
  ],
  referrals: [
    { name: 'Careful', note: '$5 after a $100 deposit, 2 friends a month', values: { minDeposit: '100', inviterReward: '5', friendReward: '0', monthlyLimit: '2', regularDeposits: '3' } },
    { name: 'Recommended', note: '$5 after a $50 deposit, 3 friends a month', values: { minDeposit: '50', inviterReward: '5', friendReward: '0', monthlyLimit: '3', regularDeposits: '3' } },
    { name: 'Generous', note: '$10 and $5 for the friend, 5 friends a month', values: { minDeposit: '50', inviterReward: '10', friendReward: '5', monthlyLimit: '5', regularDeposits: '1' } },
  ],
  first_players: [
    { name: 'Careful', note: '100 points for the first 50 players', values: { players: '50', minDeposit: '100', points: '100', times: 1, approval: true } },
    { name: 'Recommended', note: '300 points for the first 100 players', values: { players: '100', minDeposit: '100', points: '300', times: 1, approval: false } },
    { name: 'Generous', note: '1,000 points for the first 300 players', values: { players: '300', minDeposit: '100', points: '1000', times: 1, approval: false } },
  ],
  login_bonus: [
    { name: 'Careful', note: '200 points for the first 25 players', values: { players: '25', points: '200' } },
    { name: 'Recommended', note: '500 points for the first 50 players', values: { players: '50', points: '500' } },
    { name: 'Generous', note: '1,000 points for the first 100 players', values: { players: '100', points: '1000' } },
  ],
  happy_hour: [
    { name: 'Careful', note: '100 points, at most 20 players a day', values: { players: '20', minDeposit: '100', points: '100', times: 1, approval: true } },
    { name: 'Recommended', note: '200 points, at most 50 players a day', values: { players: '50', minDeposit: '50', points: '200', times: 1, approval: false } },
    { name: 'Generous', note: '500 points, every player', values: { players: '', minDeposit: '50', points: '500', times: 1, approval: false } },
  ],
  missions: [
    { name: 'Careful', note: '1 deposit for 50 points', values: mission('Active Player', 1, 50) },
    { name: 'Recommended', note: '3 deposits for 200 points', values: mission('Power Player', 3, 200) },
    { name: 'Generous', note: '5 deposits for 600 points', values: mission('Legendary Player', 5, 600) },
    { name: 'Come back', note: 'sign in 7 days in a row for 100 points', values: mission('Login Streak', 7, 100, 'Login Streak') },
  ],
}

// The suggestion the form holds right now, or '' when the numbers are the person's own.
export function matchingSuggestion(kind, draft) {
  const same = (value, chosen) => JSON.stringify(value) === JSON.stringify(chosen)
  const index = SUGGESTIONS[kind].findIndex(({ values }) => Object.entries(values).every(([key, chosen]) => same(draft[key], chosen)))
  return index < 0 ? '' : String(index)
}

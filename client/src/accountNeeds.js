// The form the staff send in the chat: what a player can tick on it. The server keeps the same
// list in server/accountNeeds.js.
export const ACCOUNT_NEEDS = [
  { id: 'lost_id', label: 'I lost my Mobile ID', staff: 'Lost Mobile ID' },
  { id: 'password', label: 'I forgot my password', staff: 'Forgot password' },
  { id: 'new_account', label: 'I need a new account', staff: 'New account' },
  { id: 'other', label: 'Something else', staff: 'Something else' },
]

// The two forms. `ticked` is what is ticked already when the player opens it.
export const REQUEST_CARDS = {
  lost: { title: 'Lost game ID', note: 'Player ticks what is lost', ticked: 'lost_id' },
  new: { title: 'New game account', note: 'Player picks a game', ticked: 'new_account' },
}

export const needLabels = (needs = []) => ACCOUNT_NEEDS.filter((need) => needs.includes(need.id)).map((need) => need.staff)

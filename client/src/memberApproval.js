// What a player needs before staff can approve them (MembersApproval.jsx).
export const isPlayerId = (value) => /^\d{7}$/.test(String(value ?? '').trim()) && Number(value) > 0

export function missingIds({ playerMobileId, playerId }) {
  return [...(String(playerMobileId ?? '').trim() ? [] : ['playerMobileId']), ...(isPlayerId(playerId) ? [] : ['playerId'])]
}

// 12125550161 as (212) 555-0161; any other number with a plus.
export function shownPhone(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '')
  const us = /^1?(\d{3})(\d{3})(\d{4})$/.exec(digits)
  return us ? `(${us[1]}) ${us[2]}-${us[3]}` : digits && `+${digits}`
}

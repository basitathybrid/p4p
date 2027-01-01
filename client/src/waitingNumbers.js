import { staffToken } from './staffRole'
import { useEffect, useState } from 'react'
import config from './config'
import { CUSTOMER_STATUS_UPDATED_EVENT } from './auditEvents'
import { GAME_CREDIT_CHANGED_EVENT } from './gameCreditEvents'

// Sent when a supervisor finishes a game account request.
export const ACCOUNTS_CHANGED_EVENT = 'p4p:game-accounts-changed'
// Sent when a supervisor marks someone on Sign Up Problems.
export const PROBLEMS_CHANGED_EVENT = 'p4p:signup-problems-changed'

// A number on the supervisor's menu and tiles: how many players wait for something.
function useWaiting(url, changedEvent, enabled, refreshKey) {
  const [waiting, setWaiting] = useState(0)
  useEffect(() => {
    const token = staffToken()
    if (!enabled || !token) return undefined
    const controller = new AbortController()
    const load = () => {
      fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: controller.signal })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => { if (data) setWaiting(Number(data.waiting ?? data.pending) || 0) })
        .catch(() => {})
    }
    load()
    const interval = window.setInterval(load, 60000)
    window.addEventListener(changedEvent, load)
    return () => {
      controller.abort()
      window.clearInterval(interval)
      window.removeEventListener(changedEvent, load)
    }
  }, [url, changedEvent, enabled, refreshKey])
  return enabled ? waiting : 0
}

// Game account requests, in every game room the person works in.
export const useAccountsWaiting = (enabled, refreshKey) => useWaiting(`${config.REST_API.GameAccounts.Summary}?room=all`, ACCOUNTS_CHANGED_EVENT, enabled, refreshKey)
export const useProblemsWaiting = (enabled, refreshKey) => useWaiting(config.REST_API.SignupProblems.Summary, PROBLEMS_CHANGED_EVENT, enabled, refreshKey)
// Claims of game credit, for a basic user the master lets answer them.
export const useClaimsWaiting = (enabled, refreshKey) => useWaiting(`${config.REST_API.GameCredit.Summary}?room=all`, GAME_CREDIT_CHANGED_EVENT, enabled, refreshKey)
// Players who wait for approval, in every game room the person works in.
export const useApprovalsWaiting = (enabled, refreshKey) => useWaiting(`${config.REST_API.MemberApprovals.Summary}?room=all`, CUSTOMER_STATUS_UPDATED_EVENT, enabled, refreshKey)

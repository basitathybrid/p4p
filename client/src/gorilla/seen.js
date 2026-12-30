// Whether the gorilla already came: after every sign-in, and once a day for a player who stays signed in.

import { seenMark } from './rules.js'

const SEEN_KEY = 'p4p_gorilla_seen'
const mark = () => seenMark(window.localStorage.getItem('p4p_customer_token'))

export const isDue = () => { try { return window.localStorage.getItem(SEEN_KEY) !== mark() } catch { return false } }
// After a sign-in he comes again, also when he already came today.
export const comeAgain = () => { try { window.localStorage.removeItem(SEEN_KEY) } catch { /* nothing is remembered */ } }
export const setSeen = () => { try { window.localStorage.setItem(SEEN_KEY, mark()) } catch { /* he may come again today */ } }

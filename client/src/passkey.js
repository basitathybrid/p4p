// Sign in with face or fingerprint (passkeys). The device asks its owner; we only get a signed yes.
import config from './config.js'
import { deviceOf } from './installApp.js'

const HERE_KEY = 'p4p_passkey' // { row, id } of the passkey this device made
const OTHER_KEY = 'p4p_passkey_other' // the player signed in here is, as far as we know, not the passkey's
const LATER_KEY = 'p4p_passkey_later'
const OUT_KEY = 'p4p_signed_out' // for this tab: the player has just pressed Log out
const LATER_DAYS = 30
const FRESH_MS = 4 * 60 * 1000 // a question works for 5 minutes

const toBytes = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (letter) => letter.charCodeAt(0))
const toText = (buffer) => btoa(Array.from(new Uint8Array(buffer), (byte) => String.fromCharCode(byte)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

const read = (key) => { try { return window.localStorage.getItem(key) } catch { return null } }
const write = (key, value) => { try { if (value === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, value) } catch { /* private window */ } }

export const passkeyHere = () => { try { return JSON.parse(read(HERE_KEY)) } catch { return null } }
export const isPasskeyMine = () => Boolean(passkeyHere()) && !read(OTHER_KEY)
// After a password we do not know whose passkey this device has, until shouldOfferPasskey asks.
export const signedInWithPassword = () => write(OTHER_KEY, passkeyHere() ? '1' : null)
export const askLater = () => write(LATER_KEY, String(Date.now()))
export function isLater(value, now = Date.now()) {
  const at = Number(value)
  return at > 0 && now - at < LATER_DAYS * 24 * 60 * 60 * 1000
}

// Face ID opens by itself on the sign-in page of a device where it is on, but not right after the
// player pressed Log out (it would sign them straight in again) and not over a message to read.
export const signedOutByHand = () => { try { window.sessionStorage.setItem(OUT_KEY, '1') } catch { /* private window */ } }
export const forgetSignedOut = () => { try { window.sessionStorage.removeItem(OUT_KEY) } catch { /* private window */ } }
export function opensByItself(message) {
  if (message || !passkeyHere()) return false
  try { return !window.sessionStorage.getItem(OUT_KEY) } catch { return true }
}
// Only our own server's answer is worth a message then; closing the question is not a problem.
export const quietProblem = (error) => typeof error?.code !== 'string' || error.code === 'SERVER_ERROR'

// Does this device have a face, fingerprint or screen code check that websites may use?
let support = null
export function canUsePasskeys() {
  support ||= (async () => {
    // iPhones before iOS 16 cannot hand over the public key.
    if (!window.PublicKeyCredential || !window.AuthenticatorAttestationResponse?.prototype.getPublicKey) return false
    return Boolean(await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
  })().catch(() => false)
  return support
}

export function deviceName({ userAgent = '', touchPoints = 0 }) {
  const device = deviceOf({ userAgent, touchPoints })
  if (device) return { iphone: 'iPhone', ipad: 'iPad', android: 'Android' }[device]
  return /Macintosh/.test(userAgent) ? 'Mac' : /Windows/.test(userAgent) ? 'Windows' : 'Computer'
}

async function request(url, { method = 'POST', body, signedIn = true } = {}) {
  const response = await fetch(url, {
    method, cache: 'no-store', body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(signedIn && { Authorization: `Bearer ${read('p4p_customer_token')}` }) },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw Object.assign(new Error(data?.message || 'Something went wrong. Please try again.'), { code: data?.code || 'SERVER_ERROR' })
  return data
}

// The question is fetched before the tap: an iPhone shows its Face ID only right after a tap.
const URLS = { add: `${config.REST_API.Customer.Passkeys}/question`, 'sign-in': `${config.REST_API.Auth.Passkey}/question` }
const questions = {}
export function prepareQuestion(purpose) {
  const load = request(URLS[purpose], { signedIn: purpose === 'add' })
  load.catch(() => { if (questions[purpose]?.load === load) delete questions[purpose] })
  questions[purpose] = { load, at: Date.now() }
  return load
}
async function takeQuestion(purpose) {
  const waiting = questions[purpose]
  delete questions[purpose]
  if (waiting && Date.now() - waiting.at < FRESH_MS) return waiting.load
  const load = prepareQuestion(purpose)
  delete questions[purpose]
  return load
}

// In plain words, or '' when the player closed the question themselves while adding.
export function passkeyProblem(error, purpose) {
  if (error?.name === 'NotAllowedError' || error?.name === 'AbortError') {
    return purpose === 'add' ? 'It was not turned on. You can try again.' : 'Not signed in. If this is not set up on this device yet, log in with your password first.'
  }
  if (error?.name === 'SecurityError' || error?.name === 'NotSupportedError') return 'This browser does not allow it here. Your password still works.'
  if (error?.name === 'TypeError') return 'No connection. Please try again.'
  return error?.code && error.message ? error.message : 'This did not work on this device. Your password still works.'
}

// Returns the player's passkeys. A device that has one already counts as done.
export async function turnOnPasskey() {
  try {
    const { challenge, user, algorithms, have } = await takeQuestion('add')
    const made = await navigator.credentials.create({
      publicKey: {
        challenge: toBytes(challenge), rp: { name: 'Play4Perks', id: window.location.hostname },
        user: { ...user, id: toBytes(user.id) },
        pubKeyCredParams: algorithms.sort((a, b) => b - a).map((alg) => ({ type: 'public-key', alg })),
        authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
        excludeCredentials: have.map((id) => ({ type: 'public-key', id: toBytes(id) })),
        attestation: 'none', timeout: 120000,
      },
    })
    const answer = made.response
    const data = await request(config.REST_API.Customer.Passkeys, {
      body: {
        id: toText(made.rawId), clientData: toText(answer.clientDataJSON), deviceData: toText(answer.getAuthenticatorData()),
        publicKey: toText(answer.getPublicKey()), algorithm: answer.getPublicKeyAlgorithm(),
        device: deviceName({ userAgent: navigator.userAgent, touchPoints: navigator.maxTouchPoints }),
      },
    })
    write(HERE_KEY, JSON.stringify({ row: data.id, id: toText(made.rawId) }))
    write(OTHER_KEY, null)
    return data.passkeys
  } catch (error) {
    if (error?.name !== 'InvalidStateError' && error?.code !== 'ALREADY_ON') throw error
    // The device says it has one of this player's passkeys, for example from their other phone.
    const { passkeys } = await listPasskeys()
    write(HERE_KEY, JSON.stringify({ row: null, id: null }))
    write(OTHER_KEY, null)
    return passkeys
  }
}

export const listPasskeys = () => request(config.REST_API.Customer.Passkeys, { method: 'GET' })

// Asks the device to forget a passkey that we no longer know (new browsers only).
const forget = (id) => { try { window.PublicKeyCredential.signalUnknownCredential?.({ rpId: window.location.hostname, credentialId: id })?.catch(() => {}) } catch { /* it stays in the list */ } }

export async function removePasskey(row) {
  const data = await request(`${config.REST_API.Customer.Passkeys}/${row}`, { method: 'DELETE' })
  const here = passkeyHere()
  if (here?.row === row) { write(HERE_KEY, null); if (here.id) forget(here.id) }
  if (!data.passkeys.length) write(HERE_KEY, null)
  return data.passkeys
}

// The same answer as signing in with a password. `byItself`: ask for this device's own passkey, with
// no list to choose from.
export async function signInWithPasskey({ byItself = false, signal } = {}) {
  const { challenge } = await takeQuestion('sign-in')
  signal?.throwIfAborted()
  const own = byItself && passkeyHere()?.id
  const chosen = await navigator.credentials.get({
    signal,
    publicKey: {
      challenge: toBytes(challenge), rpId: window.location.hostname, userVerification: 'required', timeout: 120000,
      ...(own && { allowCredentials: [{ type: 'public-key', id: toBytes(own), transports: ['internal'] }] }),
    },
  })
  const id = toText(chosen.rawId)
  try {
    const data = await request(config.REST_API.Auth.Passkey, {
      signedIn: false,
      body: { id, clientData: toText(chosen.response.clientDataJSON), deviceData: toText(chosen.response.authenticatorData), signature: toText(chosen.response.signature) },
    })
    write(OTHER_KEY, null)
    // The last one used on this device opens next time. One on another phone (by QR code) is not here.
    if (passkeyHere()?.id !== id && chosen.authenticatorAttachment !== 'cross-platform') write(HERE_KEY, JSON.stringify({ row: null, id }))
    return data
  } catch (error) {
    if (error.code === 'UNKNOWN_PASSKEY') { write(HERE_KEY, null); forget(id) }
    throw error
  }
}

// After a password sign-in: is there something to offer on this device?
export async function shouldOfferPasskey() {
  const later = isLater(read(LATER_KEY))
  const here = passkeyHere()
  if ((later && !here) || !await canUsePasskeys()) return false
  if (!here) return true
  // Set up here once, but maybe removed since, or it was another player's.
  const { passkeys } = await listPasskeys()
  const mine = here.row ? passkeys.some(({ id }) => id === here.row) : passkeys.length > 0
  if (mine) write(OTHER_KEY, null)
  return !mine && !later
}

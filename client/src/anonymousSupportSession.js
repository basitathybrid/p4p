import config from './config'

export const SESSION_TOKEN_KEY = 'p4p_anonymous_support_token'
export const SESSION_ID_KEY = 'p4p_anonymous_support_id'
export const SESSION_DETAILS_KEY = 'p4p_anonymous_support_details'

export function clearAnonymousSupportSession() {
  sessionStorage.removeItem(SESSION_TOKEN_KEY)
  sessionStorage.removeItem(SESSION_ID_KEY)
}

export function endAnonymousSupportSession() {
  const token = sessionStorage.getItem(SESSION_TOKEN_KEY)
  sessionStorage.removeItem(SESSION_DETAILS_KEY)
  if (!token) return
  clearAnonymousSupportSession()
  fetch(`${config.REST_API.Support.Base}/anonymous/session/end`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    keepalive: true,
  }).then((response) => {
    if (!response.ok) console.error(`Unable to end support session (${response.status}).`)
  }).catch((error) => console.error('Unable to end support session:', error))
}

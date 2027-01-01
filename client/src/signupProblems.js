// What happened to someone on the Sign Up Problems page, in staff's words, and the message to send.
const times = (count) => (count > 1 ? ` (${count} times)` : '')

const WORDS = {
  unfinished: {
    no_code: () => 'Started signing up, but never entered the text code',
    locked: () => 'Typed a wrong sign-up code 3 times. They can try again after 30 minutes',
  },
  refused: {
    has_account: (count) => `Tried to sign up, but already has an account here${times(count)}`,
    has_account_elsewhere: (count) => `Tried to sign up, but this number already has an account in another game room${times(count)}. One number can be in one game room only`,
    too_many_texts: () => 'Asked for too many codes. They can try again after 30 minutes',
    internet_number: (count) => `Tried to sign up with an internet number, such as Google Voice or TextNow${times(count)}. They need a mobile number`,
    text_failed: (count) => `The code could not be texted to this number${times(count)}. Check the number with them`,
  },
  reset: {
    wrong_code: (count) => `Forgot password: entered a wrong or old code${times(count)}`,
    too_many_tries: () => 'Forgot password: too many wrong codes. They can try again after 30 minutes',
    no_email: () => 'Forgot password: asked for a code by email, but the account has no usable email. The text code works',
    email_failed: () => 'Forgot password: the email with the code could not be sent. The text code works',
    text_failed: () => 'Forgot password: the text with the code could not be sent. The email code may work',
  },
}

export const describeEvent = ({ kind, reason, times: count }) => WORDS[kind]?.[reason]?.(count) || 'Had a problem signing up or logging in'

// Forgotten passwords and people who already have an account need the login page, not sign-up.
export const needsLogin = (person) => {
  const last = person.events[0] || {}
  return last.kind === 'reset' || ['has_account', 'has_account_elsewhere'].includes(last.reason)
}

export function messageFor(person, room, origin) {
  const first = String(person.name || '').trim().split(/\s+/)[0]
  const hello = `Hi${first ? ` ${first}` : ''}, this is ${room.name || 'your game room'} on Play4Perks. `
  if (person.events[0]?.reason === 'has_account_elsewhere') {
    return `${hello}Your phone number already has an account in another game room, and one number can be in one game room only. You can log in here: ${origin}/login. If you want to change your game room, please reply to this message.`
  }
  if (person.events[0]?.reason === 'internet_number') {
    return `${hello}We can't accept internet phone numbers, such as Google Voice or TextNow. Please sign up with the number of your mobile phone: ${origin}/signup?room=${room.roomCode}`
  }
  if (needsLogin(person)) {
    return `${hello}You already have an account. Log in here: ${origin}/login. If you don't know your password, tap "Forgot password?" and enter the newest code we send you.`
  }
  return `${hello}Your sign-up wasn't finished. Please sign up again with the same phone number: ${origin}/signup?room=${room.roomCode}. You'll get a code by text. Enter it and you're done.`
}

// Opens the phone's own text messages with the message filled in; works on iPhone and Android.
export const textLink = (phone, message) => `sms:+${phone}?&body=${encodeURIComponent(message)}`

export const showPhone = (phone) => String(phone).replace(/^1(\d{3})(\d{3})(\d{4})$/, '+1 ($1) $2-$3')

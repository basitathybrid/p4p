// What a manager has written of an incident report and not sent yet, per chat. It outlives the
// window, another chat and a reload, until this tab is closed. Only the person who wrote it gets it back.
const KEY = 'p4p_report_drafts'

export function writerOf(token) {
  try {
    const { sub, id, role, gameRoomId } = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    const person = sub ?? id
    return person == null ? '' : `${role}:${person}:${gameRoomId}`
  } catch {
    return ''
  }
}

function all(store) {
  try { return JSON.parse(store.getItem(KEY) || '{}') || {} } catch { return {} }
}

export function readDraft(writer, chat, store = window.sessionStorage) {
  const draft = writer ? all(store)[`${writer}|${chat}`] : null
  return draft?.call ? draft : null
}

export function saveDraft(writer, chat, { call, issue, actions }, store = window.sessionStorage) {
  if (!writer) return
  const drafts = all(store)
  if (call && (issue.trim() || actions.trim())) drafts[`${writer}|${chat}`] = { call, issue, actions }
  else delete drafts[`${writer}|${chat}`]
  try { store.setItem(KEY, JSON.stringify(drafts)) } catch { /* Private window: it lives as long as the chat is open. */ }
}

// Staff finished something (approved a player, answered a claim): the bell looks again at once,
// so the alert about it does not stay for up to half a minute.
export const TASK_DONE_EVENT = 'p4p:task-done'

export function taskDone(role, method = 'GET') {
  if (role === 'supervisor' && method !== 'GET' && typeof window !== 'undefined') window.dispatchEvent(new Event(TASK_DONE_EVENT))
}

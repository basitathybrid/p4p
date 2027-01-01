// The place for the Daily Spin inside the mini games banner. DailySpinHome keeps the wheel and its
// pop-ups, and draws its line there while the banner is on the page; without it, its own card.
let place = null
const listeners = new Set()
export const setSpinSlot = (element) => { place = element; listeners.forEach((listener) => listener()) }
export const spinSlot = { subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener) }, get: () => place }

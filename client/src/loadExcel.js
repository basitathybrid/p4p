// The Excel code is big, so it is fetched only when staff use a file, not by every player.
export const loadExcel = () => import('xlsx').catch(() => { throw new Error('The Excel part of the app could not be loaded. Refresh the page and try again.') })

import { createContext, useContext } from 'react'

// True inside a page that the signed-in supervisor may only look at (the Promos page).
export const ViewOnlyContext = createContext(false)
export const useViewOnly = () => useContext(ViewOnlyContext)

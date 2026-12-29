import { useMasterAccess } from '../../bannerAccess'
import { Icon } from './Icon'

// Promos, bonuses and reward settings: only the master account changes them (server/masterOnly.js).
// Every other supervisor sees the same page, view only.
export function ViewOnlyNote() {
  return <p className="staff-view-only-note"><Icon name="lock" /> View only. Only the master account can change this.</p>
}

// Around a settings form: without master access its boxes are locked and its buttons are gone.
export function MasterOnly({ children }) {
  const isMaster = useMasterAccess()
  return (
    <>
      {isMaster === false && <ViewOnlyNote />}
      <fieldset className={`master-only${isMaster ? '' : ' is-view-only'}`} disabled={!isMaster}>{children}</fieldset>
    </>
  )
}

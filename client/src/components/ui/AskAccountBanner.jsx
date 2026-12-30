import { Link } from 'react-router-dom'
import dragon from '../../assets/dragon/ask.png'
import { isPathOn, useRoomFeatures } from '../../roomFeatures'
import { Icon } from './Icon'
import './AskAccountBanner.css'

// Home page, under the Daily Spin: the way to the Request a Game Account form. The logins the staff
// send are on the profile.
export function AskAccountBanner() {
  const { features } = useRoomFeatures('customer')
  const on = isPathOn(features, '/customer/request-account')
  if (!on) return null
  return (
    <div className="ask-account-home">
      <Link to="/customer/request-account" className="ask-account">
        <img src={dragon} alt="" width="640" height="440" className="ask-account-dragon" />
        <span className="ask-account-copy">
          <span className="ask-account-words">
            <b>Need an account</b> <small>for your</small> <strong>favorite game?</strong>
          </span>
          <span className="ask-account-go">Ask here <Icon name="chevron" /></span>
        </span>
      </Link>
    </div>
  )
}

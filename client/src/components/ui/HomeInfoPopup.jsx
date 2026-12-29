import { Popup } from './Popup'

// Explains one of the home page's options.
export function HomeInfoPopup({ info, onClose, children }) {
  return (
    <Popup className="home-info" labelledBy="home-info-title" describedBy="home-info-text" onClose={onClose}>
      <span className="home-info-icon" aria-hidden="true">{info.icon}</span>
      <h2 id="home-info-title">{info.title}</h2>
      <p id="home-info-text">{info.text}</p>
      {children}
    </Popup>
  )
}

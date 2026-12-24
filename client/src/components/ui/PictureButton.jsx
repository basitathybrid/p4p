import { useRef } from 'react'
import { Icon } from './Icon'
import { useProfilePicture } from '../../useProfilePicture'
import './PictureButton.css'

// The photo in the player's "Hi" card (the welcome banner on desktop): a tap opens the photo
// picker and saves the chosen picture. The other avatars only show it.
export function PictureButton({ role = 'customer', hasPicture, className, children }) {
  const input = useRef(null)
  const { uploadProfilePicture, uploading, error } = useProfilePicture(role)
  const choose = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) await uploadProfilePicture(file)
  }
  const label = hasPicture ? 'Change your picture' : 'Upload your picture'
  return (
    <span className="picture-button">
      <button type="button" className="picture-button-tap" aria-label={label} title={label} disabled={uploading} aria-busy={uploading} onClick={() => input.current?.click()}>
        <span className={className}>{children}</span>
        <span className="picture-button-badge" aria-hidden="true"><Icon name="camera" /></span>
      </button>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={choose} />
      {error && <span className="picture-button-error" role="alert">{error}</span>}
    </span>
  )
}

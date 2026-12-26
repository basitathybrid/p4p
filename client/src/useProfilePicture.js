import { useEffect, useState } from 'react'
import config from './config'
import { shrinkProfilePhoto } from './profilePhoto'

const profiles = {
  customer: { url: config.REST_API.Customer.ProfilePicture, tokenKey: 'p4p_customer_token' },
  supervisor: { url: config.REST_API.Supervisor.ProfilePicture, tokenKey: 'p4p_supervisor_token' },
  basic: { url: config.REST_API.Basic.ProfilePicture, tokenKey: 'p4p_basic_token' },
}

// The picture loaded last for each dashboard, so it does not blink on every page:
// role -> { token, blob, url }. Kept while the same person is signed in.
const loaded = new Map()

function rememberedPicture(role) {
  const last = loaded.get(role)
  return last && last.token === localStorage.getItem(profiles[role].tokenKey) ? last : null
}

async function sameBytes(one, two) {
  if (one.size !== two.size || one.type !== two.type) return false
  const [a, b] = await Promise.all([one.arrayBuffer(), two.arrayBuffer()])
  const right = new Uint8Array(b)
  return new Uint8Array(a).every((byte, index) => byte === right[index])
}

// Forgets the old picture; its address keeps working for a moment, for places still showing it.
function forgetPicture(role) {
  const old = loaded.get(role)
  loaded.delete(role)
  if (old) window.setTimeout(() => URL.revokeObjectURL(old.url), 30000)
}

export function useProfilePicture(role, legacyKey) {
  const [profileImage, setProfileImage] = useState(() => rememberedPicture(role)?.url || '')
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    let requestId = 0
    const { url, tokenKey } = profiles[role]
    setProfileImage(rememberedPicture(role)?.url || '')
    setError('')

    const load = async () => {
      const token = localStorage.getItem(tokenKey)
      const currentRequest = ++requestId
      if (!token) return

      try {
        let response = await fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        })

        const savedImage = legacyKey && response.status === 404 && localStorage.getItem(legacyKey)
        if (savedImage) {
          const image = await fetch(savedImage).then((result) => result.blob())
          const upload = await fetch(url, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': image.type },
            body: image,
          })
          if (upload.ok) {
            localStorage.removeItem(legacyKey)
            response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
          } else {
            setError('Unable to sync the existing profile picture. Please upload it again.')
          }
        }

        if (!active || currentRequest !== requestId) return
        if (response.status === 404) {
          forgetPicture(role)
          setProfileImage('')
          return
        }
        if (!response.ok) throw new Error('Unable to load profile picture.')
        const blob = await response.blob()
        const last = rememberedPicture(role)
        const same = last ? await sameBytes(last.blob, blob) : false
        if (!active || currentRequest !== requestId) return
        if (!same && rememberedPicture(role) === last) {
          forgetPicture(role)
          loaded.set(role, { token, blob, url: URL.createObjectURL(blob) })
        }
        setProfileImage(rememberedPicture(role)?.url || '')
        setError('')
      } catch {
        if (active && currentRequest === requestId) setError('Unable to load profile picture.')
      }
    }

    const onUpdate = (event) => {
      if (event.detail.role === role) load()
    }
    window.addEventListener('p4p:profile-picture-updated', onUpdate)
    load()
    return () => {
      active = false
      requestId++
      window.removeEventListener('p4p:profile-picture-updated', onUpdate)
    }
  }, [role, legacyKey])

  const uploadProfilePicture = async (file) => {
    if (!file) return false
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError('Choose a JPEG, PNG, or WebP image under 5 MB.')
      return false
    }
    const { url, tokenKey } = profiles[role]
    const token = localStorage.getItem(tokenKey)
    if (!token) {
      setError('Please log in to save your profile picture.')
      return false
    }
    setUploading(true)
    setError('')
    try {
      const photo = await shrinkProfilePhoto(file)
      const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': photo.type },
        body: photo,
      })
      if (!response.ok) {
        const result = await response.json().catch(() => ({}))
        throw new Error(result.message || 'Unable to save profile picture.')
      }
      window.dispatchEvent(new CustomEvent('p4p:profile-picture-updated', { detail: { role } }))
      return true
    } catch (uploadError) {
      setError(uploadError.message)
      return false
    } finally {
      setUploading(false)
    }
  }

  return { profileImage, uploadProfilePicture, uploading, error }
}
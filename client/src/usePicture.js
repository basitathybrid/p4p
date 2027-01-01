import { useEffect, useState } from 'react'

// Pictures come with the sign-in, so they are fetched here and kept while the app is open.
const pictures = new Map()
function loadPicture(key, url) {
  if (!pictures.has(key)) {
    const loading = fetch(url, { headers: { Authorization: `Bearer ${localStorage.getItem('p4p_customer_token')}` } })
      .then((response) => { if (!response.ok) throw new Error('No picture'); return response.blob() })
      .then((blob) => URL.createObjectURL(blob))
    loading.catch(() => pictures.delete(key))
    pictures.set(key, loading)
  }
  return pictures.get(key)
}
export function usePicture(key, url) {
  const [picture, setPicture] = useState('')
  useEffect(() => {
    if (!key) return undefined
    let here = true
    loadPicture(key, url).then((src) => { if (here) setPicture(src) }).catch(() => {})
    return () => { here = false }
  }, [key, url])
  return key ? picture : ''
}

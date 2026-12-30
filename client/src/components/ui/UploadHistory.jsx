import { staffToken } from '../../staffRole'
import { useEffect, useState } from 'react'
import config from '../../config'

const count = (value) => Number(value || 0).toLocaleString('en-US')

// Past P3M uploads for this game room, newest first. `version` changes after each upload.
export function UploadHistory({ version }) {
  const [page, setPage] = useState(1)
  const [state, setState] = useState({ uploads: [], pagination: { page: 1, pageCount: 1, total: 0 }, loading: true, error: '' })

  useEffect(() => { setPage(1) }, [version])

  useEffect(() => {
    const controller = new AbortController()
    const token = staffToken()
    setState((current) => ({ ...current, loading: true, error: '' }))
    fetch(`${config.REST_API.Uploads.History}?page=${page}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.message || 'Unable to load upload history.')
        setState({ uploads: data.uploads, pagination: data.pagination, loading: false, error: '' })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState((current) => ({ ...current, loading: false, error: error.message || 'Unable to load upload history.' }))
      })
    return () => controller.abort()
  }, [page, version])

  const { uploads, pagination, loading, error } = state
  return (
    <section id="upload-history" className="upload-history" aria-label="Upload history">
      {error && <div className="status-banner error" role="alert">{error}</div>}
      {loading && !uploads.length && <p className="upload-history-empty">Loading...</p>}
      {!loading && !error && !uploads.length && <p className="upload-history-empty">No files have been uploaded yet.</p>}
      <ul>
        {uploads.map((upload) => (
          <li key={upload.id}>
            <strong>{upload.fileName || 'File name not recorded'}</strong>
            <small>{new Date(upload.uploadedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })} · {upload.uploadedBy}</small>
            <div className="upload-history-counts">
              <span><b>{count(upload.imported)}</b> added</span>
              <span><b>{count(upload.duplicates)}</b> duplicates</span>
              <span><b>{count(upload.unmatched)}</b> unmatched</span>
              {upload.leftOut > 0 && <span><b>{count(upload.leftOut)}</b> left out</span>}
              {upload.invalid > 0 && <span className="is-problem"><b>{count(upload.invalid)}</b> invalid</span>}
            </div>
          </li>
        ))}
      </ul>
      {pagination.pageCount > 1 && (
        <div className="supervisor-audit-pagination">
          <button type="button" onClick={() => setPage(pagination.page - 1)} disabled={loading || pagination.page <= 1}>Previous</button>
          <span>Page {pagination.page} of {pagination.pageCount}</span>
          <button type="button" onClick={() => setPage(pagination.page + 1)} disabled={loading || pagination.page >= pagination.pageCount}>Next</button>
        </div>
      )}
    </section>
  )
}

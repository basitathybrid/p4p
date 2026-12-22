// Checks for a file chosen or dropped on P3M Manual Upload.
const UPLOAD_TYPES = /\.(csv|xlsx|xls)$/i
export const MAX_UPLOAD_MB = 10

// Returns what is wrong with the files, or '' when there is exactly one usable file.
export function uploadProblem(files) {
  if (!files.length) return 'That was not a file. Drop a CSV or Excel file.'
  if (files.length > 1) return 'Upload one file at a time.'
  if (!UPLOAD_TYPES.test(files[0].name)) return 'Only CSV and Excel files (.csv, .xlsx, .xls) can be uploaded.'
  if (files[0].size > MAX_UPLOAD_MB * 1024 * 1024) return `That file is too big. The limit is ${MAX_UPLOAD_MB} MB.`
  return ''
}

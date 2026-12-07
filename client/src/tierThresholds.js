// Tier threshold boxes keep what the supervisor types as text while they edit, so an
// empty box stays empty (instead of snapping back to "0" and giving "07800") and
// "500.00" from the server shows as "500". Amounts become numbers only when saved.

export function thresholdText(minimum) {
  if (minimum === '' || minimum === null || minimum === undefined) return ''
  const value = Number(minimum)
  return Number.isFinite(value) ? String(Math.round(value * 100) / 100) : ''
}

// Digits and one decimal point with up to 2 decimals; no leading zeros ("0780" -> "780").
export function cleanThresholdInput(text) {
  let cleaned = String(text || '').replace(/[^\d.]/g, '')
  const dot = cleaned.indexOf('.')
  if (dot !== -1) cleaned = cleaned.slice(0, dot + 1) + cleaned.slice(dot + 1).replace(/\./g, '').slice(0, 2)
  cleaned = cleaned.replace(/^0+(?=\d)/, '')
  return cleaned.startsWith('.') ? `0${cleaned}` : cleaned
}

export function thresholdsForSave(thresholds) {
  const result = []
  for (const tier of thresholds) {
    const text = String(tier.minimum ?? '').trim()
    if (text === '' || text === '.') return { error: `Enter a minimum amount for ${tier.name}.` }
    const minimum = Number(text)
    if (!Number.isFinite(minimum) || minimum < 0) return { error: `Enter a valid amount for ${tier.name}.` }
    const previous = result[result.length - 1]
    if (previous && minimum <= previous.minimum) {
      return { error: `${tier.name} must be more than ${previous.name} (${previous.minimum.toLocaleString('en-US')}).` }
    }
    result.push({ name: tier.name, minimum })
  }
  return { thresholds: result }
}

export function thresholdsForEditing(thresholds) {
  return (thresholds || []).map((tier) => ({ ...tier, minimum: thresholdText(tier.minimum) }))
}

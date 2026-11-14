export interface PasswordValidationResult {
  minLength: boolean
  hasUppercase: boolean
  hasLowercase: boolean
  hasNumber: boolean
  hasSpecial: boolean
  isValid: boolean
  score: number
  strengthLabel: 'Weak' | 'Fair' | 'Good' | 'Strong'
  errorMessage: string | null
}

const HASH_PREFIX = 'sha256$trufocus_v1$'
const HASH_SALT = 'trufocus_crm_auth_salt_2026:'

export function validatePasswordRequirements(password: string): PasswordValidationResult {
  const minLength = password.length >= 8
  const hasUppercase = /[A-Z]/.test(password)
  const hasLowercase = /[a-z]/.test(password)
  const hasNumber = /\d/.test(password)
  const hasSpecial = /[^A-Za-z0-9]/.test(password)

  const checks = [minLength, hasUppercase, hasLowercase, hasNumber, hasSpecial]
  const score = checks.filter(Boolean).length
  const isValid = checks.every(Boolean)

  let strengthLabel: PasswordValidationResult['strengthLabel'] = 'Weak'
  if (score === 5 && password.length >= 10) strengthLabel = 'Strong'
  else if (score >= 4) strengthLabel = 'Good'
  else if (score === 3) strengthLabel = 'Fair'

  const missing: string[] = []
  if (!minLength) missing.push('at least 8 characters')
  if (!hasUppercase) missing.push('an uppercase letter (A-Z)')
  if (!hasLowercase) missing.push('a lowercase letter (a-z)')
  if (!hasNumber) missing.push('a number (0-9)')
  if (!hasSpecial) missing.push('a special character (!@#$%^&*)')

  const errorMessage = isValid
    ? null
    : `Password must contain ${missing.join(', ')}.`

  return {
    minLength,
    hasUppercase,
    hasLowercase,
    hasNumber,
    hasSpecial,
    isValid,
    score,
    strengthLabel,
    errorMessage,
  }
}

function fallbackDeterministicDigest(input: string): string {
  let h1 = 0xdeadbeef ^ input.length
  let h2 = 0x41c6ce57 ^ input.length
  for (let i = 0, ch; i < input.length; i++) {
    ch = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(16, '0')
}

export async function hashPasswordSecurely(plainPassword: string): Promise<string> {
  const trimmed = plainPassword.trim()
  if (!trimmed) return ''
  if (trimmed.startsWith(HASH_PREFIX)) return trimmed

  const salted = `${HASH_SALT}${trimmed}`
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoder = new TextEncoder()
      const data = encoder.encode(salted)
      const hashBuffer = await crypto.subtle.digest('SHA-256', data)
      const hashArray = Array.from(new Uint8Array(hashBuffer))
      const hex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('')
      return `${HASH_PREFIX}${hex}`
    }
  } catch {}

  return `${HASH_PREFIX}${fallbackDeterministicDigest(salted)}`
}

export async function verifyPasswordSecurely(
  plainPassword: string,
  storedHash?: string | null
): Promise<boolean> {
  if (!plainPassword || !storedHash) return false
  if (storedHash.startsWith(HASH_PREFIX)) {
    const computed = await hashPasswordSecurely(plainPassword)
    return computed === storedHash
  }
  // Legacy compatibility for pre-existing owner/demo accounts
  return plainPassword === storedHash
}

export function generateCryptographicPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  const lower = 'abcdefghijkmnopqrstuvwxyz'
  const digits = '23456789'
  const specials = '!@#$%&*'
  const all = upper + lower + digits + specials

  const randomValues = new Uint32Array(Math.max(length, 12))
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(randomValues)
  } else {
    for (let i = 0; i < randomValues.length; i++) {
      randomValues[i] = Math.floor(Math.random() * 0xffffffff)
    }
  }

  const chars: string[] = [
    upper[randomValues[0] % upper.length],
    lower[randomValues[1] % lower.length],
    digits[randomValues[2] % digits.length],
    specials[randomValues[3] % specials.length],
  ]

  for (let i = 4; i < randomValues.length; i++) {
    chars.push(all[randomValues[i] % all.length])
  }

  // Shuffle deterministically with randomValues
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomValues[i] % (i + 1)
    const tmp = chars[i]
    chars[i] = chars[j]
    chars[j] = tmp
  }

  return chars.join('')
}


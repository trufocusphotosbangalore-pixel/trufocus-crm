/**
 * Backend Input Security & Validation Utilities
 */

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function validateEmail(email) {
  if (!email || typeof email !== 'string') return false;
  const clean = email.trim();
  return clean.length >= 5 && clean.length <= 254 && EMAIL_REGEX.test(clean);
}

export function validatePasswordStrength(password) {
  if (!password || typeof password !== 'string') return false;
  return password.length >= 8 && password.length <= 128;
}

export function validateIdentifier(id) {
  if (!id || typeof id !== 'string') return false;
  return SAFE_ID_REGEX.test(id.trim());
}

export function sanitizeText(str) {
  if (!str || typeof str !== 'string') return '';
  return str
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, 1000);
}

export function validateAmount(amount) {
  const num = Number(amount);
  return !isNaN(num) && isFinite(num) && num >= 0 && num <= 1000000000;
}

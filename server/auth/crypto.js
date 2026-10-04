import crypto from 'crypto';

let argon2Module = null;
try {
  argon2Module = await import('argon2');
} catch {
  // Graceful fallback if argon2 cannot be loaded in a particular environment
  argon2Module = null;
}

// Server-side JWT secret: Loaded from environment or generated securely once at server start
export const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');

/**
 * Returns whether Argon2id is natively supported in the current environment
 */
export function isArgon2Supported() {
  return !!argon2Module && !!argon2Module.argon2id;
}

/**
 * Hash a password using Argon2id (Preferred Production Standard)
 */
export async function hashPasswordArgon2(password) {
  if (!password || typeof password !== 'string') {
    throw new Error('Password must be a non-empty string');
  }
  if (!argon2Module) {
    throw new Error('Argon2 module is not available in current runtime');
  }
  return await argon2Module.hash(password, {
    type: argon2Module.argon2id,
    memoryCost: 65536, // 64 MB
    timeCost: 3,
    parallelism: 4,
  });
}

/**
 * Verify a password using Argon2id
 */
export async function verifyPasswordArgon2(storedHash, password) {
  if (!password || !storedHash || typeof storedHash !== 'string') {
    return false;
  }
  if (!argon2Module) {
    return false;
  }
  try {
    return await argon2Module.verify(storedHash, password);
  } catch {
    return false;
  }
}

/**
 * Hash a password using scrypt with cryptographically secure random salt
 * Format: scrypt:N=16384:r=8:p=1:<salt>:<derivedKey>
 */
export function hashPasswordScrypt(password) {
  if (!password || typeof password !== 'string') {
    throw new Error('Password must be a non-empty string');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt:N=16384:r=8:p=1:${salt}:${derivedKey}`;
}

/**
 * Verify a password against a stored scrypt hash using timing-safe comparison
 * Supports both (storedHash, password) and (password, storedHash) argument order
 */
export function verifyPasswordScrypt(param1, param2) {
  if (!param1 || !param2 || typeof param1 !== 'string' || typeof param2 !== 'string') {
    return false;
  }
  const storedHash = (param1.startsWith('scrypt:') || param1.startsWith('$argon2id$')) ? param1 : param2;
  const password = (storedHash === param1) ? param2 : param1;
  try {
    const parts = storedHash.split(':');
    if (parts.length !== 6 || parts[0] !== 'scrypt') {
      return false;
    }
    const salt = parts[4];
    const originalHash = parts[5];
    const derivedKey = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');

    const originalBuf = Buffer.from(originalHash, 'hex');
    const derivedBuf = Buffer.from(derivedKey, 'hex');

    if (originalBuf.length !== derivedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(originalBuf, derivedBuf);
  } catch {
    return false;
  }
}

// Backward-compatibility export
export const verifyPassword = verifyPasswordScrypt;

/**
 * Default hash function: Produces scrypt synchronously for legacy callers
 */
export function hashPassword(password) {
  return hashPasswordScrypt(password);
}

/**
 * Unified password verification and transparent rehashing evaluation
 * @param {Object} credential - { algorithm, password_hash, salt }
 * @param {string} inputPassword - User supplied plaintext password
 * @returns {Promise<{ valid: boolean, needsRehash: boolean, newHash?: string, newAlgorithm?: string }>}
 */
export async function verifyAndRehash(credential, inputPassword) {
  if (!credential || !inputPassword) {
    return { valid: false, needsRehash: false };
  }

  const storedHash = credential.password_hash || credential.hash;
  const algorithm = (credential.algorithm || '').toLowerCase();

  let isValid = false;

  if (algorithm === 'argon2id' || (storedHash && storedHash.startsWith('$argon2id$'))) {
    isValid = await verifyPasswordArgon2(storedHash, inputPassword);
    return { valid: isValid, needsRehash: false };
  }

  if (algorithm === 'scrypt' || (storedHash && storedHash.startsWith('scrypt:'))) {
    isValid = verifyPasswordScrypt(storedHash, inputPassword);
    // If scrypt is valid and Argon2id is supported, trigger transparent rehash!
    if (isValid && isArgon2Supported()) {
      const newHash = await hashPasswordArgon2(inputPassword);
      return {
        valid: true,
        needsRehash: true,
        newHash,
        newAlgorithm: 'argon2id',
      };
    }
    return { valid: isValid, needsRehash: false };
  }

  // Fallback check
  if (verifyPasswordScrypt(storedHash, inputPassword)) {
    return { valid: true, needsRehash: isArgon2Supported() };
  }

  return { valid: false, needsRehash: false };
}

/**
 * Sign a standard JWT on the server side using HMAC-SHA256
 */
export function signJwt(payload, secret = JWT_SECRET, expiresInSec = 900) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const fullPayload = {
    ...payload,
    iat: now,
    exp: now + expiresInSec,
    jti: crypto.randomBytes(16).toString('hex'),
  };

  const b64Url = (obj) =>
    Buffer.from(JSON.stringify(obj))
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

  const encHeader = b64Url(header);
  const encPayload = b64Url(fullPayload);
  const signatureInput = `${encHeader}.${encPayload}`;

  const signature = crypto
    .createHmac('sha256', secret)
    .update(signatureInput)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  return `${signatureInput}.${signature}`;
}

/**
 * Verify a JWT signature and check expiration on the server
 */
export function verifyJwt(token, secret = JWT_SECRET) {
  if (!token || typeof token !== 'string') {
    return { valid: false, expired: false, payload: null, error: 'Token missing' };
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    return { valid: false, expired: false, payload: null, error: 'Malformed token' };
  }

  const [encHeader, encPayload, signature] = parts;
  const signatureInput = `${encHeader}.${encPayload}`;

  const expectedSignature = crypto
    .createHmac('sha256', secret)
    .update(signatureInput)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const expectedBuf = Buffer.from(expectedSignature);
  const actualBuf = Buffer.from(signature);

  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    return { valid: false, expired: false, payload: null, error: 'Invalid signature' };
  }

  try {
    const payloadJson = Buffer.from(encPayload, 'base64').toString('utf-8');
    const payload = JSON.parse(payloadJson);
    const now = Math.floor(Date.now() / 1000);

    if (payload.exp && payload.exp < now) {
      return { valid: false, expired: true, payload, error: 'Token expired' };
    }

    return { valid: true, expired: false, payload, error: null };
  } catch {
    return { valid: false, expired: false, payload: null, error: 'Corrupted payload' };
  }
}

/**
 * Generate a cryptographically secure 256-bit random refresh token and its SHA-256 hash
 */
export function generateRefreshToken() {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  return {
    rawToken,
    tokenHash,
    [Symbol.toPrimitive]() {
      return rawToken;
    },
    toString() {
      return rawToken;
    },
  };
}

/**
 * Compute SHA-256 hash of a raw token
 */
export function hashToken(token) {
  if (!token) return '';
  const val = typeof token === 'object' && token.rawToken ? token.rawToken : String(token);
  return crypto.createHash('sha256').update(val).digest('hex');
}

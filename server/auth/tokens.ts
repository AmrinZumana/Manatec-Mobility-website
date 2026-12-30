import crypto from 'crypto';

/** Generate a cryptographically random hex token of `bytes` length. */
export function generateToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

/** SHA-256 hash of a raw token. This is what gets stored in the database. */
export function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

/** Generate a URL-safe token and its hash in one step. */
export function generateTokenPair(bytes = 32): { raw: string; hash: string } {
  const raw = generateToken(bytes);
  return { raw, hash: hashToken(raw) };
}

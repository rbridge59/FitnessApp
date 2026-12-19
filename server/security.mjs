// Two-step sign-in (authenticator-app codes, RFC 6238) with recovery codes, and passkeys (WebAuthn,
// via @simplewebauthn/server, MIT licence).
import { createHmac, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const b of buf) { value = (value << 8) | b; bits += 8; while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s) {
  const clean = String(s).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0; const out = [];
  for (const c of clean) { value = (value << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}

export const newTotpSecret = () => base32Encode(randomBytes(20));
export function totpAt(secret, step) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
/** Check a 6-digit code (one step either side for clock drift). Returns the step it matched, or null. Rejects a step already used. */
export function checkTotp(secret, code, { now = Date.now(), lastStep = -1 } = {}) {
  const c = String(code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c) || !secret) return null;
  const step = Math.floor(now / 30000);
  for (const s of [step, step - 1, step + 1]) {
    if (s <= lastStep) continue;
    const want = Buffer.from(totpAt(secret, s)), got = Buffer.from(c);
    if (timingSafeEqual(want, got)) return s;
  }
  return null;
}
export const otpauthUrl = (secret, account, issuer = 'Pulse Fitness') => `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

const sha = (t) => createHash('sha256').update(String(t)).digest('hex');
/** Ten one-time recovery codes like "k4m2-9qzt"; only their hashes are kept. */
export function newRecoveryCodes() {
  const alpha = 'abcdefghjkmnpqrstuvwxyz23456789';
  const codes = Array.from({ length: 10 }, () => { const b = randomBytes(8); let s = ''; for (let i = 0; i < 8; i++) s += alpha[b[i] % alpha.length]; return `${s.slice(0, 4)}-${s.slice(4)}`; });
  return { codes, hashes: codes.map((c) => sha(c)) };
}
/** Use a recovery code: returns the remaining hashes, or null if it doesn't match. */
export function useRecoveryCode(hashes = [], code) {
  const h = sha(String(code ?? '').trim().toLowerCase());
  return hashes.includes(h) ? hashes.filter((x) => x !== h) : null;
}

// ---------- Passkeys ----------
export function rpFrom(publicUrl) {
  const u = new URL(publicUrl);
  return { rpID: u.hostname, origin: u.origin, rpName: 'Pulse Fitness' };
}
const b64u = (buf) => Buffer.from(buf).toString('base64url');

export async function passkeyRegisterOptions(rp, user) {
  return generateRegistrationOptions({
    rpName: rp.rpName, rpID: rp.rpID, userName: user.email, userDisplayName: user.name, userID: new TextEncoder().encode(user.id),
    attestationType: 'none', excludeCredentials: (user.passkeys ?? []).map((p) => ({ id: p.id, transports: p.transports })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
  });
}
export async function passkeyRegisterVerify(rp, response, challenge) {
  const v = await verifyRegistrationResponse({ response, expectedChallenge: challenge, expectedOrigin: rp.origin, expectedRPID: rp.rpID, requireUserVerification: false });
  if (!v.verified) throw Object.assign(new Error('The passkey could not be checked'), { status: 400 });
  const c = v.registrationInfo.credential;
  return { id: c.id, publicKey: b64u(c.publicKey), counter: c.counter, transports: c.transports ?? response.response?.transports ?? [], backedUp: v.registrationInfo.credentialBackedUp };
}
export const passkeyLoginOptions = (rp) => generateAuthenticationOptions({ rpID: rp.rpID, userVerification: 'preferred' });
export async function passkeyLoginVerify(rp, response, challenge, stored) {
  const v = await verifyAuthenticationResponse({ response, expectedChallenge: challenge, expectedOrigin: rp.origin, expectedRPID: rp.rpID, requireUserVerification: false,
    credential: { id: stored.id, publicKey: new Uint8Array(Buffer.from(stored.publicKey, 'base64url')), counter: stored.counter, transports: stored.transports } });
  if (!v.verified) throw Object.assign(new Error('That passkey didn’t work'), { status: 401 });
  return v.authenticationInfo.newCounter;
}

/** Short-lived single-use tickets: between password and code, and WebAuthn challenges. */
export function makeTickets(ttlMs = 5 * 60_000) {
  const map = new Map();
  return {
    put(value) { const id = randomBytes(18).toString('base64url'); map.set(id, { value, exp: Date.now() + ttlMs }); for (const [k, v] of map) if (v.exp < Date.now()) map.delete(k); return id; },
    take(id) { const t = map.get(String(id ?? '')); map.delete(String(id ?? '')); return t && t.exp > Date.now() ? t.value : null; },
    peek(id) { const t = map.get(String(id ?? '')); return t && t.exp > Date.now() ? t.value : null; },
  };
}

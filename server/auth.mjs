// Accounts and sign-in sessions. Passwords are hashed with scrypt; sessions are random tokens in an
// HttpOnly cookie, stored server-side only as a SHA-256 hash.
import { scrypt as scryptCb, randomBytes, timingSafeEqual, createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { AsyncLocalStorage } from 'node:async_hooks';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);
export const als = new AsyncLocalStorage();
export const ROLES = ['admin', 'coach', 'member'];
const SESSION_DAYS = 90;

export async function hashPassword(pw) {
  const salt = randomBytes(16);
  const h = await scrypt(String(pw), salt, 64);
  return `scrypt$${salt.toString('base64')}$${h.toString('base64')}`;
}
export async function checkPassword(pw, stored) {
  const [kind, s, h] = String(stored ?? '').split('$');
  if (kind !== 'scrypt' || !s || !h) return false;
  const want = Buffer.from(h, 'base64');
  const got = await scrypt(String(pw), Buffer.from(s, 'base64'), want.length);
  return timingSafeEqual(got, want);
}
export const passwordProblem = (pw) => (typeof pw !== 'string' || pw.length < 8 ? 'Use at least 8 characters for the password' : pw.length > 200 ? 'Password too long' : null);
export const cleanEmail = (e) => String(e ?? '').trim().toLowerCase();
const sha = (t) => createHash('sha256').update(t).digest('hex');

export function parseCookies(header) {
  const out = {};
  for (const part of String(header ?? '').split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return out;
}

export function makeAuth(dataDir, secureCookies) {
  const USERS = `${dataDir}/users.json`, SESSIONS = `${dataDir}/sessions.json`;
  let users = null, sessions = null;
  const loadUsers = async () => (users ??= await readFile(USERS, 'utf8').then(JSON.parse, () => []));
  const loadSessions = async () => (sessions ??= await readFile(SESSIONS, 'utf8').then(JSON.parse, () => ({})));
  const saveUsers = async () => { await mkdir(dataDir, { recursive: true }); await writeFile(USERS, JSON.stringify(users), { mode: 0o600 }); };
  const saveSessions = async () => { await mkdir(dataDir, { recursive: true }); await writeFile(SESSIONS, JSON.stringify(sessions), { mode: 0o600 }); };
  const cookie = (token, maxAge) => `fs_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureCookies ? '; Secure' : ''}`;

  return {
    loadUsers,
    publicUser: (u) => u && ({ id: u.id, email: u.email, name: u.name, role: u.role, useHass: !!u.useHass, coachId: u.coachId ?? null, created: u.created, twoFactor: !!u.totp?.enabled, passkeys: (u.passkeys ?? []).length }),
    /** Security fields (two-step codes, recovery codes, passkeys) that the normal update doesn't touch. */
    async setSecurity(id, patch) {
      await loadUsers();
      const u = users.find((x) => x.id === id); if (!u) throw Object.assign(new Error('No such account'), { status: 404 });
      for (const k of ['totp', 'totpPending', 'recovery', 'passkeys']) if (k in patch) { if (patch[k] === undefined || patch[k] === null) delete u[k]; else u[k] = patch[k]; }
      await saveUsers();
      return u;
    },
    async findByPasskey(credId) { return (await loadUsers()).find((u) => (u.passkeys ?? []).some((p) => p.id === credId)) ?? null; },
    async findById(id) { return (await loadUsers()).find((u) => u.id === id) ?? null; },
    async findByEmail(email) { const e = cleanEmail(email); return (await loadUsers()).find((u) => u.email === e) ?? null; },
    async create({ email, name, password, role = 'member', useHass = false, coachId = null }) {
      await loadUsers();
      const e = cleanEmail(email);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw Object.assign(new Error('Enter a valid email address'), { status: 400 });
      if (users.some((u) => u.email === e)) throw Object.assign(new Error('There is already an account with that email'), { status: 409 });
      const bad = passwordProblem(password); if (bad) throw Object.assign(new Error(bad), { status: 400 });
      if (!ROLES.includes(role)) throw Object.assign(new Error('Bad role'), { status: 400 });
      const u = { id: randomUUID(), email: e, name: String(name ?? '').trim().slice(0, 60) || e.split('@')[0], role, useHass: !!useHass, coachId, pw: await hashPassword(password), created: new Date().toISOString() };
      users.push(u); await saveUsers();
      return u;
    },
    async update(id, patch) {
      await loadUsers();
      const u = users.find((x) => x.id === id); if (!u) throw Object.assign(new Error('No such account'), { status: 404 });
      if (patch.password !== undefined) { const bad = passwordProblem(patch.password); if (bad) throw Object.assign(new Error(bad), { status: 400 }); }
      if (patch.email !== undefined && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail(patch.email))) throw Object.assign(new Error('Enter a valid email address'), { status: 400 });
      if (patch.name !== undefined) u.name = String(patch.name).trim().slice(0, 60) || u.name;
      if (patch.role !== undefined) {
        if (!ROLES.includes(patch.role)) throw Object.assign(new Error('Bad role'), { status: 400 });
        if (u.role === 'admin' && patch.role !== 'admin' && users.filter((x) => x.role === 'admin').length === 1) throw Object.assign(new Error('There must be at least one admin'), { status: 400 });
        u.role = patch.role;
      }
      if (patch.useHass !== undefined) u.useHass = !!patch.useHass;
      if (patch.coachId !== undefined) u.coachId = patch.coachId || null;
      if (patch.email !== undefined) {
        const e = cleanEmail(patch.email);
        if (users.some((x) => x.email === e && x.id !== id)) throw Object.assign(new Error('There is already an account with that email'), { status: 409 });
        u.email = e;
      }
      if (patch.password !== undefined) { const bad = passwordProblem(patch.password); if (bad) throw Object.assign(new Error(bad), { status: 400 }); u.pw = await hashPassword(patch.password); await this.endSessionsFor(id); }
      await saveUsers();
      return u;
    },
    async remove(id) {
      await loadUsers();
      const left = users.filter((u) => u.id !== id);
      if (!left.some((u) => u.role === 'admin')) throw Object.assign(new Error('You can’t delete the last admin'), { status: 400 });
      users = left; await saveUsers(); await this.endSessionsFor(id);
    },
    // Personal phone keys: let the Pulse iPhone app act as one person (sent as X-App-Key). Stored only as a hash.
    async addDeviceKey(uid, label) {
      await loadUsers();
      const u = users.find((x) => x.id === uid); if (!u) throw Object.assign(new Error('No such account'), { status: 404 });
      const key = `pk_${randomBytes(24).toString('base64url')}`;
      u.deviceKeys = [...(u.deviceKeys ?? []), { id: randomUUID(), hash: sha(key), label: String(label ?? '').trim().slice(0, 40) || 'iPhone', created: new Date().toISOString() }].slice(-10);
      await saveUsers();
      return key;
    },
    listDeviceKeys: (u) => (u?.deviceKeys ?? []).map(({ id, label, created, lastUsed }) => ({ id, label, created, lastUsed: lastUsed ?? null })),
    async removeDeviceKey(uid, keyId) {
      await loadUsers();
      const u = users.find((x) => x.id === uid); if (!u) return;
      u.deviceKeys = (u.deviceKeys ?? []).filter((k) => k.id !== keyId);
      await saveUsers();
    },
    /** Forget a key by its own value, for a device that signs itself out. */
    async removeRawKey(uid, key) {
      await loadUsers();
      const u = users.find((x) => x.id === uid); if (!u || typeof key !== 'string') return;
      u.deviceKeys = (u.deviceKeys ?? []).filter((k) => k.hash !== sha(key));
      await saveUsers();
    },
    async userFromDeviceKey(key) {
      if (typeof key !== 'string' || !key.startsWith('pk_')) return null;
      const h = sha(key);
      for (const u of await loadUsers()) {
        const k = (u.deviceKeys ?? []).find((x) => x.hash === h);
        if (k) {
          if (!k.lastUsed || Date.now() - Date.parse(k.lastUsed) > 3600_000) { k.lastUsed = new Date().toISOString(); await saveUsers(); }
          return u;
        }
      }
      return null;
    },
    async startSession(res, uid) {
      await loadSessions();
      const token = randomBytes(32).toString('base64url');
      sessions[sha(token)] = { uid, exp: Date.now() + SESSION_DAYS * 86400_000 };
      for (const [k, s] of Object.entries(sessions)) if (s.exp < Date.now()) delete sessions[k];
      await saveSessions();
      res.setHeader('Set-Cookie', cookie(token, SESSION_DAYS * 86400));
    },
    async endSession(req, res) {
      await loadSessions();
      const t = parseCookies(req.headers.cookie).fs_session;
      if (t && sessions[sha(t)]) { delete sessions[sha(t)]; await saveSessions(); }
      res.setHeader('Set-Cookie', cookie('', 0));
    },
    async endSessionsFor(uid) { await loadSessions(); for (const [k, s] of Object.entries(sessions)) if (s.uid === uid) delete sessions[k]; await saveSessions(); },
    /** The signed-in user for this request, or null. */
    async userFrom(req) {
      const t = parseCookies(req.headers.cookie).fs_session;
      if (!t) return null;
      const s = (await loadSessions())[sha(t)];
      if (!s || s.exp < Date.now()) return null;
      return (await loadUsers()).find((u) => u.id === s.uid) ?? null;
    },
  };
}

/** Simple per-IP limit on sign-in attempts: 10 per 15 minutes. */
const attempts = new Map();
export function tooMany(ip) {
  const now = Date.now(), a = (attempts.get(ip) ?? []).filter((t) => now - t < 15 * 60_000);
  a.push(now); attempts.set(ip, a);
  return a.length > 10;
}

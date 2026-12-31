'use strict';
const fs = require('node:fs');

// Refresh tokens are encrypted using the current Windows user's OS key (DPAPI
// through Electron safeStorage). Never silently store plaintext credentials.
const PROVIDERS = new Set(['cloudbase', 'supabase', 'postgres']);

function createSecureSessionStore(file, safeStorage, fsImpl = fs) {
  const enabled = !!safeStorage?.isEncryptionAvailable?.() && safeStorage?.getSelectedStorageBackend?.() !== 'basic_text';
  function load() {
    if (!enabled) return null;
    try {
      const decrypted = safeStorage.decryptString(fsImpl.readFileSync(file));
      const parsed = JSON.parse(decrypted);
      if (!PROVIDERS.has(parsed?.provider)) return null;
      if (typeof parsed?.refreshToken !== 'string' || parsed.refreshToken.length < 10 || parsed.refreshToken.length > 5000) return null;
      if (typeof parsed?.url !== 'string' || typeof parsed?.anonKey !== 'string' || typeof parsed.envId !== 'string') return null;
      const result = { provider: parsed.provider, envId: parsed.envId, url: parsed.url,
        anonKey: parsed.anonKey, refreshToken: parsed.refreshToken };
      if (/^[-a-zA-Z0-9_]{3,64}$/.test(String(parsed.userId || ''))) result.userId = parsed.userId;
      if (typeof parsed.email === 'string') result.email = parsed.email.slice(0, 250);
      return result;
    } catch { return null; }
  }
  function save(session) {
    if (!enabled) return false;
    if (session == null) {
      try { fsImpl.unlinkSync(file); } catch (error) { if (error?.code !== 'ENOENT') throw error; }
      return true;
    }
    if (!PROVIDERS.has(session.provider) || !session.envId || !session.url || !session.anonKey || !session.refreshToken) return false;
    const bytes = safeStorage.encryptString(JSON.stringify(session));
    const temporary = `${file}.tmp`;
    fsImpl.writeFileSync(temporary, bytes, { mode: 0o600 });
    fsImpl.renameSync(temporary, file);
    return true;
  }
  return { enabled, load, save };
}

module.exports = { createSecureSessionStore };

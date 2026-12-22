/** Auth stays in the current tab; database Realtime still connects different accounts. */
export type AuthStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export function createTabAuthStorage(
  projectUrl: string,
  session: AuthStorage | null,
  legacyLocal: AuthStorage | null,
  channelId = crypto.randomUUID(),
) {
  const persistentKey = `sb-${new URL(projectUrl).hostname.split('.')[0]}-auth-token`;
  // Supabase broadcasts authentication events using storageKey. A page-specific key
  // prevents another tab (including a duplicated tab) from replacing this page's user.
  // The adapter maps it to a stable sessionStorage key so reloads retain the login.
  const storageKey = `${persistentKey}-page-${channelId}`;
  const memory = new Map<string, string | null>();
  const mapKey = (key: string) => key.startsWith(storageKey)
    ? persistentKey + key.slice(storageKey.length)
    : key;

  try {
    if (session && !session.getItem(`${persistentKey}:tab-migrated`)) {
      session.setItem(`${persistentKey}:tab-migrated`, '1');
      if (!session.getItem(persistentKey)) {
        const previous = legacyLocal?.getItem(persistentKey);
        if (previous) session.setItem(persistentKey, previous);
      }
      // Only the obsolete shared session is removed, never other application data.
      legacyLocal?.removeItem(persistentKey);
    }
  } catch { /* Restricted storage uses an in-memory session for this page. */ }

  const storage: AuthStorage = {
    getItem(key) {
      const mapped = mapKey(key);
      if (memory.has(mapped)) return memory.get(mapped) ?? null;
      try { return session?.getItem(mapped) ?? null; } catch { return null; }
    },
    setItem(key, value) {
      const mapped = mapKey(key);
      memory.set(mapped, value);
      try { session?.setItem(mapped, value); } catch { /* Keep the page session. */ }
    },
    removeItem(key) {
      const mapped = mapKey(key);
      memory.set(mapped, null);
      try { session?.removeItem(mapped); } catch { /* The tombstone prevents reuse. */ }
    },
  };
  return { storageKey, storage };
}

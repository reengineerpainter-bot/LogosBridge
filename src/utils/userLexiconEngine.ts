/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Offline-First User Lexicon Engine
 * Allows users to attach, edit, and cross-examine personal lexical meanings,
 * rich study notes, and cross-reference verses alongside official Strong's definitions.
 *
 * Backward-compatible: legacy plain-string entries automatically normalize to
 * `{ meaning, note: '', crossRefs: [] }`.
 */

export interface UserLexiconEntry {
  meaning: string;
  note?: string;        // Serialized SamsungNotebookReflection document (or plain text)
  crossRefs?: string[]; // User-attached scripture references (e.g., ["John 1:14", "1 John 1:1"])
  updatedAt?: number;
}

const USER_LEXICON_STORAGE_KEY = 'logos_user_attached_lexicon';

let userLexiconCache: Record<string, UserLexiconEntry> | null = null;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (e) {
      console.warn('[userLexiconEngine] Error in update listener:', e);
    }
  });
}

function normalizeEntry(raw: unknown): UserLexiconEntry | null {
  if (typeof raw === 'string') {
    const meaning = raw.trim();
    if (!meaning) return null;
    return { meaning, note: '', crossRefs: [] };
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const meaning = typeof obj.meaning === 'string' ? obj.meaning.trim() : '';
    const note = typeof obj.note === 'string' ? obj.note : '';
    const crossRefs = Array.isArray(obj.crossRefs)
      ? Array.from(
          new Set(
            obj.crossRefs
              .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
              .map((r) => r.trim())
          )
        )
      : [];
    const updatedAt = typeof obj.updatedAt === 'number' ? obj.updatedAt : undefined;
    if (!meaning && !note.trim() && crossRefs.length === 0) return null;
    return { meaning, note, crossRefs, updatedAt };
  }
  return null;
}

function loadFromStorage(): Record<string, UserLexiconEntry> {
  if (typeof window === 'undefined' || !window.localStorage) {
    return {};
  }
  try {
    const raw = localStorage.getItem(USER_LEXICON_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const normalized: Record<string, UserLexiconEntry> = {};
        for (const [key, val] of Object.entries(parsed)) {
          const entry = normalizeEntry(val);
          if (entry) {
            normalized[key.trim().toUpperCase()] = entry;
          }
        }
        return normalized;
      }
    }
  } catch (e) {
    console.warn('[userLexiconEngine] Failed to parse stored user lexicon:', e);
  }
  return {};
}

function persistToStorage(data: Record<string, UserLexiconEntry>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.setItem(USER_LEXICON_STORAGE_KEY, JSON.stringify(data));
  } catch (e) {
    console.warn('[userLexiconEngine] Failed to save user lexicon to localStorage:', e);
  }
}

function ensureCache(): Record<string, UserLexiconEntry> {
  if (!userLexiconCache) {
    userLexiconCache = loadFromStorage();
  }
  return userLexiconCache;
}

/**
 * Returns a map of user-attached lexical meanings `{ [strongsNumber]: customMeaning }`
 * (kept for backward compatibility with existing callers).
 */
export function getUserLexiconMap(): Record<string, string> {
  const cache = ensureCache();
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(cache)) {
    if (entry?.meaning) {
      out[key] = entry.meaning;
    }
  }
  return out;
}

/**
 * Returns the full UserLexiconEntry for a Strong's number, or null if empty.
 */
export function getUserLexiconEntry(strongsNumber: string | undefined | null): UserLexiconEntry | null {
  if (!strongsNumber) return null;
  const cleanCode = strongsNumber.trim().toUpperCase();
  const cache = ensureCache();
  const entry = cache[cleanCode];
  if (!entry) return null;
  return {
    meaning: entry.meaning || '',
    note: entry.note || '',
    crossRefs: entry.crossRefs ? [...entry.crossRefs] : [],
    updatedAt: entry.updatedAt,
  };
}

/**
 * Returns the user's custom lexical meaning for a specific Strong's number, or null if none attached.
 */
export function getUserLexiconMeaning(strongsNumber: string | undefined | null): string | null {
  const entry = getUserLexiconEntry(strongsNumber);
  return entry?.meaning ? entry.meaning : null;
}

/**
 * Returns the user's rich study note (serialized JSON or plain text) for a Strong's number.
 */
export function getUserLexiconNote(strongsNumber: string | undefined | null): string {
  const entry = getUserLexiconEntry(strongsNumber);
  return entry?.note || '';
}

/**
 * Returns the list of user-attached cross-reference verses for a Strong's number.
 */
export function getUserLexiconCrossRefs(strongsNumber: string | undefined | null): string[] {
  const entry = getUserLexiconEntry(strongsNumber);
  return entry?.crossRefs || [];
}

/**
 * Saves/updates partial fields of a UserLexiconEntry while preserving the other fields.
 */
export function saveUserLexiconEntry(
  strongsNumber: string,
  patch: Partial<Pick<UserLexiconEntry, 'meaning' | 'note' | 'crossRefs'>>
): void {
  if (!strongsNumber) return;
  const cleanCode = strongsNumber.trim().toUpperCase();
  const current = { ...ensureCache() };
  const existing = current[cleanCode] || { meaning: '', note: '', crossRefs: [] };

  const nextMeaning = patch.meaning !== undefined ? patch.meaning.trim() : existing.meaning;
  const nextNote = patch.note !== undefined ? patch.note : (existing.note || '');
  const nextCrossRefs =
    patch.crossRefs !== undefined
      ? Array.from(new Set(patch.crossRefs.map((r) => r.trim()).filter(Boolean)))
      : (existing.crossRefs || []);

  if (!nextMeaning && !nextNote.trim() && nextCrossRefs.length === 0) {
    delete current[cleanCode];
  } else {
    current[cleanCode] = {
      meaning: nextMeaning,
      note: nextNote,
      crossRefs: nextCrossRefs,
      updatedAt: Date.now(),
    };
  }

  userLexiconCache = current;
  persistToStorage(current);
  notifyListeners();
}

/**
 * Attaches or updates a user's personal lexical meaning for a Strong's number
 * while preserving any saved study note or cross-references.
 */
export function saveUserLexiconMeaning(strongsNumber: string, customMeaning: string): void {
  saveUserLexiconEntry(strongsNumber, { meaning: customMeaning });
}

/**
 * Saves the rich study note for a Strong's number while preserving meaning and cross-references.
 */
export function saveUserLexiconNote(strongsNumber: string, note: string): void {
  saveUserLexiconEntry(strongsNumber, { note });
}

/**
 * Attaches a cross-reference verse to a Strong's word entry.
 */
export function addUserLexiconCrossRef(strongsNumber: string, reference: string): void {
  const cleanRef = reference.trim();
  if (!strongsNumber || !cleanRef) return;
  const existing = getUserLexiconCrossRefs(strongsNumber);
  if (existing.some((r) => r.toLowerCase() === cleanRef.toLowerCase())) return;
  saveUserLexiconEntry(strongsNumber, { crossRefs: [...existing, cleanRef] });
}

/**
 * Removes a cross-reference verse from a Strong's word entry.
 */
export function removeUserLexiconCrossRef(strongsNumber: string, reference: string): void {
  if (!strongsNumber || !reference) return;
  const existing = getUserLexiconCrossRefs(strongsNumber);
  const filtered = existing.filter((r) => r.toLowerCase() !== reference.trim().toLowerCase());
  if (filtered.length !== existing.length) {
    saveUserLexiconEntry(strongsNumber, { crossRefs: filtered });
  }
}

/**
 * Removes only the personal lexical meaning for a Strong's number (or deletes entry if empty).
 */
export function removeUserLexiconMeaning(strongsNumber: string): void {
  if (!strongsNumber) return;
  saveUserLexiconEntry(strongsNumber, { meaning: '' });
}

/**
 * Subscribes to real-time updates when user meanings, notes, or cross-refs are saved or deleted.
 */
export function subscribeToUserLexiconUpdates(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Transliteration Search Index
 * ─────────────────────────────
 * Loads the pre-built compact static transliteration index (`/data/translit_index.json`)
 * covering all 66 books of the Bible (Hebrew Old Testament + Greek New Testament).
 *
 * Falls back gracefully to batched raw interlinear fetching (without bloating
 * `inMemoryInterlinearCache`) if the static index file is unavailable.
 */

import { getBookLanguage } from './offlineManuscriptStorage';
import { getWordTransliteration, sanitizeToCleanAscii } from './transliterationEngine';
import { normalizeBookName } from './offlineBibleStorage';
import { getParentLemma } from './morphologyEngine';

export interface TranslitVerseRef {
  book: string;
  chapter: number;
  verse: number;
}

export interface TransliterationIndex {
  refs: TranslitVerseRef[];
  tokens: Map<string, number[]>;
}

interface CompactTranslitIndexJson {
  v: number;
  books: string[];
  refs: string[];
  index: Record<string, number[]>;
}

const ALL_BOOKS: string[] = [
  'Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy',
  'Joshua', 'Judges', 'Ruth', '1 Samuel', '2 Samuel',
  '1 Kings', '2 Kings', '1 Chronicles', '2 Chronicles',
  'Ezra', 'Nehemiah', 'Esther', 'Job', 'Psalms', 'Proverbs',
  'Ecclesiastes', 'Song of Solomon', 'Isaiah', 'Jeremiah', 'Lamentations',
  'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos', 'Obadiah',
  'Jonah', 'Micah', 'Nahum', 'Habakkuk', 'Zephaniah',
  'Haggai', 'Zechariah', 'Malachi',
  'Matthew', 'Mark', 'Luke', 'John', 'Acts', 'Romans',
  '1 Corinthians', '2 Corinthians', 'Galatians', 'Ephesians',
  'Philippians', 'Colossians', '1 Thessalonians', '2 Thessalonians',
  '1 Timothy', '2 Timothy', 'Titus', 'Philemon', 'Hebrews',
  'James', '1 Peter', '2 Peter', '1 John', '2 John', '3 John',
  'Jude', 'Revelation',
];

const ENGLISH_STOPWORDS_2 = new Set([
  'of', 'to', 'in', 'it', 'is', 'be', 'as', 'at', 'so', 'we',
  'he', 'by', 'or', 'on', 'do', 'if', 'me', 'my', 'up', 'an',
  'go', 'no', 'us', 'am',
]);

let cachedIndex: TransliterationIndex | null = null;
let buildPromise: Promise<TransliterationIndex> | null = null;

/**
 * Normalizes a raw transliteration or query token into clean lowercase ASCII.
 */
export function normTranslit(raw: string): string {
  return sanitizeToCleanAscii(raw)
    .toLowerCase()
    .replace(/['`\u2019-]/g, '')
    .replace(/[^a-z]/g, '')
    .trim();
}

function hydrateCompactIndex(data: CompactTranslitIndexJson): TransliterationIndex {
  const books = Array.isArray(data.books) ? data.books : ALL_BOOKS;
  const refs: TranslitVerseRef[] = new Array(data.refs.length);

  for (let i = 0; i < data.refs.length; i++) {
    const [bStr, cStr, vStr] = data.refs[i].split(':');
    const bIdx = parseInt(bStr, 10);
    refs[i] = {
      book: books[bIdx] || ALL_BOOKS[bIdx] || '',
      chapter: parseInt(cStr, 10) || 1,
      verse: parseInt(vStr, 10) || 1,
    };
  }

  const tokens = new Map<string, number[]>();
  for (const [token, refIds] of Object.entries(data.index)) {
    if (Array.isArray(refIds)) {
      tokens.set(token, refIds);
    }
  }

  return { refs, tokens };
}

async function tryLoadStaticTranslitIndex(): Promise<TransliterationIndex | null> {
  const candidateUrls = [
    '/data/translit_index.json',
    './data/translit_index.json',
    'data/translit_index.json',
    ...(typeof window !== 'undefined' && window.location?.origin
      ? [`${window.location.origin}/data/translit_index.json`]
      : []),
  ];

  for (const url of candidateUrls) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        const data: CompactTranslitIndexJson = await res.json();
        if (data && Array.isArray(data.refs) && data.index) {
          return hydrateCompactIndex(data);
        }
      }
    } catch {
      // Try next candidate URL
    }
  }
  return null;
}

/**
 * Batched fallback builder if the pre-built static index JSON is unavailable.
 * Reads raw interlinear JSON in small batches without retaining book objects in memory.
 */
async function buildFallbackTransliterationIndex(): Promise<TransliterationIndex> {
  const refs: TranslitVerseRef[] = [];
  const tokens = new Map<string, number[]>();
  const BATCH_SIZE = 4;

  for (let i = 0; i < ALL_BOOKS.length; i += BATCH_SIZE) {
    const batch = ALL_BOOKS.slice(i, i + BATCH_SIZE);
    await Promise.allSettled(
      batch.map(async (bookName) => {
        const bookNorm = normalizeBookName(bookName);
        const filename = bookNorm.toLowerCase().replace(/\s+/g, '_') + '.json';
        const lang = getBookLanguage(bookNorm);

        let data: any = null;
        for (const url of [`/data/interlinear/${filename}`, `./data/interlinear/${filename}`]) {
          try {
            const res = await fetch(url);
            if (res.ok) {
              data = await res.json();
              break;
            }
          } catch {
            // Continue
          }
        }
        if (!data?.chapters) return;

        for (const [chStr, chObj] of Object.entries(data.chapters as Record<string, any>)) {
          const chapter = parseInt(chStr, 10);
          if (!chObj || isNaN(chapter)) continue;

          for (const [vStr, vObj] of Object.entries(chObj as Record<string, any>)) {
            const verse = parseInt(vStr, 10);
            if (!Array.isArray(vObj?.words) || isNaN(verse)) continue;

            const refId = refs.length;
            refs.push({ book: bookNorm, chapter, verse });
            const seenInVerse = new Set<string>();

            const addTok = (raw: string) => {
              for (const part of raw.split(/[\s-]+/)) {
                const tok = normTranslit(part);
                if (tok.length >= 2 && !seenInVerse.has(tok)) {
                  seenInVerse.add(tok);
                  let list = tokens.get(tok);
                  if (!list) {
                    list = [];
                    tokens.set(tok, list);
                  }
                  list.push(refId);
                }
              }
            };

            for (const word of vObj.words) {
              if (!word?.w) continue;
              const rawTranslit = word.tr ? word.tr : getWordTransliteration(word.w, lang);
              if (rawTranslit) addTok(rawTranslit);
              if (word.n) {
                const parent = getParentLemma(word.n);
                if (parent?.rootTranslit) addTok(parent.rootTranslit);
              }
            }
          }
        }
      })
    );
  }

  return { refs, tokens };
}

/**
 * Returns the transliteration index, loading `/data/translit_index.json` once
 * and caching it in memory.
 */
export async function getTransliterationIndex(): Promise<TransliterationIndex> {
  if (cachedIndex) return cachedIndex;

  if (!buildPromise) {
    buildPromise = (async () => {
      const staticIdx = await tryLoadStaticTranslitIndex();
      if (staticIdx) {
        cachedIndex = staticIdx;
        return staticIdx;
      }
      const fallbackIdx = await buildFallbackTransliterationIndex();
      cachedIndex = fallbackIdx;
      return fallbackIdx;
    })().finally(() => {
      buildPromise = null;
    });
  }

  return buildPromise;
}

/**
 * Returns the cached index synchronously if already loaded, or null otherwise.
 */
export function getTransliterationIndexSync(): TransliterationIndex | null {
  return cachedIndex;
}

/**
 * Looks up all verse keys (`${book}|${chapter}|${verse}`) whose transliteration
 * matches any of the query tokens, returning a map of verseKey → match score.
 */
export function queryTransliterationIndex(
  tokens: string[],
  index: TransliterationIndex,
  allowPrefix = true,
): Map<string, number> {
  const scores = new Map<string, number>();
  const isMultiToken = tokens.length > 1;

  for (const token of tokens) {
    const normToken = normTranslit(token);
    if (normToken.length < 2) continue;
    if (isMultiToken && ENGLISH_STOPWORDS_2.has(normToken)) continue;

    // 1. Exact match (+200)
    const exactRefIds = index.tokens.get(normToken);
    if (exactRefIds) {
      for (const refId of exactRefIds) {
        const ref = index.refs[refId];
        if (!ref) continue;
        const key = `${ref.book}|${ref.chapter}|${ref.verse}`;
        scores.set(key, (scores.get(key) ?? 0) + 200);
      }
    }

    // 2. Prefix match (+75) for 3+ char tokens (e.g. "agap" -> "agape", "agapao")
    if (allowPrefix && normToken.length >= 3) {
      for (const [indexedToken, refIds] of index.tokens) {
        if (indexedToken === normToken) continue;
        if (indexedToken.startsWith(normToken)) {
          for (const refId of refIds) {
            const ref = index.refs[refId];
            if (!ref) continue;
            const key = `${ref.book}|${ref.chapter}|${ref.verse}`;
            scores.set(key, (scores.get(key) ?? 0) + 75);
          }
        }
      }
    }
  }

  return scores;
}

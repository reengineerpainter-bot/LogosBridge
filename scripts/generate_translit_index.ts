/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Generates a compact static transliteration search index at
 * `public/data/translit_index.json` across all 66 interlinear Bible books.
 *
 * Run with: npx tsx scripts/generate_translit_index.ts
 */

import fs from 'fs';
import path from 'path';
import { getWordTransliteration, sanitizeToCleanAscii } from '../src/utils/transliterationEngine';
import { getParentLemma } from '../src/utils/morphologyEngine';

const ALL_BOOKS: string[] = [
  // Old Testament (39)
  'Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy',
  'Joshua', 'Judges', 'Ruth', '1 Samuel', '2 Samuel',
  '1 Kings', '2 Kings', '1 Chronicles', '2 Chronicles',
  'Ezra', 'Nehemiah', 'Esther', 'Job', 'Psalms', 'Proverbs',
  'Ecclesiastes', 'Song of Solomon', 'Isaiah', 'Jeremiah', 'Lamentations',
  'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos', 'Obadiah',
  'Jonah', 'Micah', 'Nahum', 'Habakkuk', 'Zephaniah',
  'Haggai', 'Zechariah', 'Malachi',
  // New Testament (27)
  'Matthew', 'Mark', 'Luke', 'John', 'Acts', 'Romans',
  '1 Corinthians', '2 Corinthians', 'Galatians', 'Ephesians',
  'Philippians', 'Colossians', '1 Thessalonians', '2 Thessalonians',
  '1 Timothy', '2 Timothy', 'Titus', 'Philemon', 'Hebrews',
  'James', '1 Peter', '2 Peter', '1 John', '2 John', '3 John',
  'Jude', 'Revelation',
];

const NT_BOOKS = new Set(ALL_BOOKS.slice(39));

function normTranslit(raw: string): string {
  return sanitizeToCleanAscii(raw)
    .toLowerCase()
    .replace(/['`\u2019-]/g, '')
    .replace(/[^a-z]/g, '')
    .trim();
}

function getInterlinearFilename(book: string): string {
  return book.toLowerCase().replace(/\s+/g, '_') + '.json';
}

interface RawInterlinearWord {
  w?: string;
  n?: string;
  tr?: string;
}

interface RawInterlinearVerse {
  words?: RawInterlinearWord[];
}

interface RawInterlinearBook {
  language?: 'Hebrew' | 'Greek';
  chapters?: Record<string, Record<string, RawInterlinearVerse>>;
}

function loadStrongsLemmaMap(rootDir: string): Map<string, string> {
  const map = new Map<string, string>();
  const dbPath = path.join(rootDir, 'public', 'data', 'strongs_study_db.json');
  if (!fs.existsSync(dbPath)) return map;

  try {
    const raw = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    if (Array.isArray(raw?.wordStudies)) {
      for (const entry of raw.wordStudies) {
        const strongs = typeof entry?.strongsNumber === 'string' ? entry.strongsNumber.toUpperCase().trim() : '';
        const orig = typeof entry?.originalWord === 'string' ? entry.originalWord : '';
        if (!strongs || !orig) continue;
        // Extract leading lemma token before "(pronounced ...)"
        const firstWord = orig.split(/\s*\(/)[0].trim();
        const token = normTranslit(firstWord);
        if (token.length >= 2 && !map.has(strongs)) {
          map.set(strongs, token);
        }
      }
    }
  } catch (err) {
    console.warn('[generate_translit_index] Could not read strongs_study_db.json:', err);
  }
  return map;
}

function main() {
  const rootDir = process.cwd();
  const interlinearDir = path.join(rootDir, 'public', 'data', 'interlinear');
  const outPath = path.join(rootDir, 'public', 'data', 'translit_index.json');

  const strongsLemmaMap = loadStrongsLemmaMap(rootDir);

  const refs: string[] = [];
  const tokenMap = new Map<string, number[]>();
  let totalWords = 0;

  for (let bookIdx = 0; bookIdx < ALL_BOOKS.length; bookIdx++) {
    const book = ALL_BOOKS[bookIdx];
    const filePath = path.join(interlinearDir, getInterlinearFilename(book));
    if (!fs.existsSync(filePath)) {
      console.warn(`[generate_translit_index] Missing interlinear file for ${book}: ${filePath}`);
      continue;
    }

    const data: RawInterlinearBook = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const lang: 'Hebrew' | 'Greek' = data.language || (NT_BOOKS.has(book) ? 'Greek' : 'Hebrew');
    const chapters = data.chapters || {};

    const chapterNums = Object.keys(chapters)
      .map((k) => parseInt(k, 10))
      .filter((n) => !isNaN(n))
      .sort((a, b) => a - b);

    for (const ch of chapterNums) {
      const chObj = chapters[String(ch)];
      if (!chObj) continue;

      const verseNums = Object.keys(chObj)
        .map((k) => parseInt(k, 10))
        .filter((n) => !isNaN(n))
        .sort((a, b) => a - b);

      for (const v of verseNums) {
        const vObj = chObj[String(v)];
        if (!vObj?.words || !Array.isArray(vObj.words)) continue;

        const refId = refs.length;
        refs.push(`${bookIdx}:${ch}:${v}`);

        const seenInVerse = new Set<string>();

        const addToken = (raw: string) => {
          const parts = raw.split(/[\s-]+/);
          for (const part of parts) {
            const tok = normTranslit(part);
            if (tok.length >= 2 && !seenInVerse.has(tok)) {
              seenInVerse.add(tok);
              let list = tokenMap.get(tok);
              if (!list) {
                list = [];
                tokenMap.set(tok, list);
              }
              list.push(refId);
            }
          }
        };

        for (const word of vObj.words) {
          if (!word?.w) continue;
          totalWords++;

          const rawTranslit = word.tr ? word.tr : getWordTransliteration(word.w, lang);
          if (rawTranslit) {
            addToken(rawTranslit);
          }

          if (word.n) {
            const strongs = word.n.toUpperCase().trim();
            const parent = getParentLemma(strongs);
            if (parent?.rootTranslit) {
              addToken(parent.rootTranslit);
            }
            const studyLemma = strongsLemmaMap.get(strongs);
            if (studyLemma) {
              addToken(studyLemma);
            }
          }
        }
      }
    }
  }

  // Sort keys deterministically
  const sortedIndex: Record<string, number[]> = {};
  for (const key of Array.from(tokenMap.keys()).sort()) {
    sortedIndex[key] = tokenMap.get(key)!;
  }

  const payload = {
    v: 1,
    books: ALL_BOOKS,
    refs,
    index: sortedIndex,
  };

  fs.writeFileSync(outPath, JSON.stringify(payload), 'utf8');
  const sizeMb = (fs.statSync(outPath).size / (1024 * 1024)).toFixed(2);
  console.log(
    `[generate_translit_index] Wrote ${outPath} (${sizeMb} MB): ${refs.length} verses, ${tokenMap.size} unique translit tokens from ${totalWords} words.`
  );
}

main();

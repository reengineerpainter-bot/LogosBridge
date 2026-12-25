/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import { X, Check, Link2, BookOpen, Plus, Trash2, ArrowUpRight, Edit3 } from 'lucide-react';
import { SamsungNotebookReflection } from './SamsungNotebookReflection';
import {
  getUserLexiconEntry,
  saveUserLexiconMeaning,
  saveUserLexiconNote,
  addUserLexiconCrossRef,
  removeUserLexiconCrossRef,
  subscribeToUserLexiconUpdates,
} from '../utils/userLexiconEngine';
import { loadBundledKjvDataset, normalizeBookName } from '../utils/offlineBibleStorage';

interface WordLexiconNoteBoxProps {
  strongsNumber: string;
  originalWord: string;
  englishGloss?: string;
  verseNumber: number;
  currentReference: string;
  theme: 'light' | 'dark';
  onClose: () => void;
  onNavigateToReference?: (book: string, chapter: number, verse: number) => void;
}

interface ParsedRef {
  canonical: string;
  book: string;
  chapter: number;
  verse: number;
}

function parseScriptureRef(input: string): ParsedRef | null {
  const cleaned = input.trim().replace(/\s+/g, ' ');
  const match = cleaned.match(/^((?:\d\s+)?[a-zA-Z]+(?:\s+[a-zA-Z]+)*)\s+(\d+):(\d+)$/);
  if (!match) return null;
  const book = normalizeBookName(match[1]);
  const chapter = parseInt(match[2], 10);
  const verse = parseInt(match[3], 10);
  if (!book || isNaN(chapter) || isNaN(verse) || chapter < 1 || verse < 1) return null;
  return {
    canonical: `${book} ${chapter}:${verse}`,
    book,
    chapter,
    verse,
  };
}

export const WordLexiconNoteBox: React.FC<WordLexiconNoteBoxProps> = ({
  strongsNumber,
  originalWord,
  englishGloss,
  verseNumber,
  currentReference,
  theme,
  onClose,
  onNavigateToReference,
}) => {
  const cleanCode = strongsNumber.trim().toUpperCase();

  const [meaning, setMeaning] = useState<string>(() => getUserLexiconEntry(cleanCode)?.meaning || '');
  const [savedMeaningFeedback, setSavedMeaningFeedback] = useState(false);
  const [crossRefs, setCrossRefs] = useState<string[]>(() => getUserLexiconEntry(cleanCode)?.crossRefs || []);
  const [refInput, setRefInput] = useState('');
  const [refError, setRefError] = useState<string | null>(null);
  const [kjvData, setKjvData] = useState<Record<string, string[][]> | null>(null);

  const initialNote = getUserLexiconEntry(cleanCode)?.note || '';

  useEffect(() => {
    const sync = () => {
      const entry = getUserLexiconEntry(cleanCode);
      setMeaning(entry?.meaning || '');
      setCrossRefs(entry?.crossRefs || []);
    };
    sync();
    return subscribeToUserLexiconUpdates(sync);
  }, [cleanCode]);

  useEffect(() => {
    let active = true;
    loadBundledKjvDataset()
      .then((data) => {
        if (active && data) setKjvData(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleSaveMeaning = useCallback(() => {
    saveUserLexiconMeaning(cleanCode, meaning);
    setSavedMeaningFeedback(true);
    setTimeout(() => setSavedMeaningFeedback(false), 1400);
  }, [cleanCode, meaning]);

  const handleClearMeaning = useCallback(() => {
    setMeaning('');
    saveUserLexiconMeaning(cleanCode, '');
  }, [cleanCode]);

  const handleSaveNote = useCallback(
    (serialized: string) => {
      saveUserLexiconNote(cleanCode, serialized);
    },
    [cleanCode]
  );

  const getVersePreview = useCallback(
    (refStr: string): { parsed: ParsedRef | null; text: string | null } => {
      const parsed = parseScriptureRef(refStr);
      if (!parsed || !kjvData) return { parsed, text: null };
      const bookChapters = kjvData[parsed.book];
      const text = bookChapters?.[parsed.chapter - 1]?.[parsed.verse - 1] || null;
      return { parsed, text };
    },
    [kjvData]
  );

  const handleAddCrossRef = useCallback(() => {
    setRefError(null);
    const trimmed = refInput.trim();
    if (!trimmed) return;

    const parsed = parseScriptureRef(trimmed);
    if (!parsed) {
      setRefError('Use format like "John 1:14" or "Gen 1:3"');
      return;
    }

    if (kjvData) {
      const bookChapters = kjvData[parsed.book];
      if (!bookChapters) {
        setRefError(`Book "${parsed.book}" not found.`);
        return;
      }
      const verseText = bookChapters[parsed.chapter - 1]?.[parsed.verse - 1];
      if (!verseText) {
        setRefError(`${parsed.canonical} does not exist in KJV.`);
        return;
      }
    }

    if (crossRefs.some((r) => r.toLowerCase() === parsed.canonical.toLowerCase())) {
      setRefError('That verse is already attached.');
      return;
    }

    addUserLexiconCrossRef(cleanCode, parsed.canonical);
    setRefInput('');
  }, [cleanCode, crossRefs, kjvData, refInput]);

  const isLight = theme === 'light';

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      className={`w-full rounded-2xl border shadow-lg overflow-hidden transition-all ${
        isLight
          ? 'bg-white border-neutral-200 text-neutral-900 shadow-black/5'
          : 'bg-[#1a1816] border-neutral-800 text-zinc-100 shadow-black/40'
      }`}
    >
      {/* Header Bar */}
      <div
        className={`flex items-center justify-between gap-2 px-3.5 py-2.5 border-b ${
          isLight
            ? 'bg-neutral-50 border-neutral-200'
            : 'bg-neutral-900/70 border-neutral-800'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-neutral-200/80 text-neutral-700 dark:bg-white/10 dark:text-zinc-200 shrink-0">
            <Edit3 className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-mono text-xs font-bold tracking-wide text-neutral-700 dark:text-zinc-300">
                {cleanCode}
              </span>
              <span className="font-serif text-sm font-semibold truncate">
                {originalWord}
              </span>
            </div>
            {englishGloss && (
              <p className="text-xs text-neutral-500 dark:text-zinc-400 truncate">
                Lexicon gloss: &ldquo;{englishGloss}&rdquo;
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close word note box"
          title="Close"
          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-neutral-500 hover:text-neutral-900 hover:bg-black/5 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/10 transition-all active:scale-95 cursor-pointer shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Body — 3 Clean Stacked Mobile-First Sections */}
      <div className="p-3 sm:p-4 space-y-4">
        {/* SECTION 1: Personal Meaning */}
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`word-meaning-${cleanCode}`}
              className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-neutral-600 dark:text-zinc-400"
            >
              <span>1. Personal Meaning</span>
            </label>
            {meaning && (
              <button
                type="button"
                onClick={handleClearMeaning}
                className="text-xs font-medium text-neutral-400 hover:text-rose-500 transition-colors cursor-pointer px-2 py-1 rounded"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              id={`word-meaning-${cleanCode}`}
              type="text"
              value={meaning}
              onChange={(e) => setMeaning(e.target.value)}
              onBlur={handleSaveMeaning}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSaveMeaning();
                }
              }}
              placeholder=""
              className={`flex-1 min-h-[44px] px-3 py-2 rounded-xl border text-base font-serif italic focus:outline-none focus:ring-2 focus:ring-neutral-400/40 ${
                isLight
                  ? 'bg-neutral-50 border-neutral-300 text-neutral-900 placeholder:text-neutral-400'
                  : 'bg-[#12100e] border-neutral-700 text-zinc-100 placeholder:text-zinc-500'
              }`}
              autoFocus
            />
            <button
              type="button"
              onClick={handleSaveMeaning}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-900 font-semibold text-sm flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer shrink-0"
            >
              {savedMeaningFeedback ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>Saved</span>
                </>
              ) : (
                <span>Save Meaning</span>
              )}
            </button>
          </div>
        </section>

        {/* Divider */}
        <div className="border-t border-black/[0.06] dark:border-white/[0.08]" />

        {/* SECTION 2: Full Word Study Note (Reuses Existing SamsungNotebookReflection As-Is) */}
        <section className="space-y-2">
          <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-neutral-600 dark:text-zinc-400">
            <BookOpen className="w-3.5 h-3.5" />
            <span>2. Study Note</span>
          </div>
          <SamsungNotebookReflection
            verseNumber={verseNumber}
            reference={`${cleanCode} · ${originalWord} (${currentReference})`}
            verseText={englishGloss ? `"${englishGloss}" — ${originalWord}` : originalWord}
            initialNote={initialNote}
            onSave={handleSaveNote}
            theme={theme}
          />
        </section>

        {/* Divider */}
        <div className="border-t border-black/[0.06] dark:border-white/[0.08]" />

        {/* SECTION 3: Cross-Reference Verses Where This Word Appears / Was Used */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-neutral-600 dark:text-zinc-400">
              <Link2 className="w-3.5 h-3.5" />
              <span>3. Cross-Reference Verses</span>
            </div>
            <span className="font-mono text-[11px] text-neutral-400">
              {crossRefs.length} attached
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              type="text"
              value={refInput}
              onChange={(e) => {
                setRefInput(e.target.value);
                if (refError) setRefError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCrossRef();
                }
              }}
              placeholder="Add verse (e.g., John 1:14, Gen 1:3)..."
              className={`flex-1 min-h-[44px] px-3 py-2 rounded-xl border text-base focus:outline-none focus:ring-2 focus:ring-neutral-400/40 ${
                isLight
                  ? 'bg-neutral-50 border-neutral-300 text-neutral-900 placeholder:text-neutral-400'
                  : 'bg-[#12100e] border-neutral-700 text-zinc-100 placeholder:text-zinc-500'
              }`}
            />
            <button
              type="button"
              onClick={handleAddCrossRef}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-900 font-semibold text-sm flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add Verse</span>
            </button>
          </div>

          {refError && (
            <p className="text-xs text-rose-500 font-medium px-1">{refError}</p>
          )}

          {crossRefs.length > 0 && (
            <div className="space-y-2">
              {crossRefs.map((refStr) => {
                const { parsed, text } = getVersePreview(refStr);
                return (
                  <div
                    key={refStr}
                    className={`rounded-xl border p-3 flex items-start justify-between gap-2.5 ${
                      isLight
                        ? 'bg-neutral-50 border-neutral-200'
                        : 'bg-white/[0.04] border-neutral-800'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (parsed && onNavigateToReference) {
                            onNavigateToReference(parsed.book, parsed.chapter, parsed.verse);
                          }
                        }}
                        disabled={!parsed || !onNavigateToReference}
                        className="inline-flex items-center gap-1 font-mono text-xs font-bold text-neutral-800 dark:text-zinc-200 hover:underline cursor-pointer disabled:cursor-default disabled:no-underline"
                      >
                        <span>{refStr}</span>
                        {parsed && onNavigateToReference && <ArrowUpRight className="w-3.5 h-3.5" />}
                      </button>
                      {text && (
                        <p className="text-sm font-serif leading-relaxed text-neutral-700 dark:text-zinc-300">
                          &ldquo;{text}&rdquo;
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeUserLexiconCrossRef(cleanCode, refStr)}
                      aria-label={`Remove ${refStr}`}
                      title={`Remove ${refStr}`}
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-neutral-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

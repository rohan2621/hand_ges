import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Info,
  Play,
  RotateCcw,
  Send,
  Square,
} from 'lucide-react';
import { api } from '../api/client';
import type { TextToSignResponse, TranslatedToken } from '../types';

const EXAMPLE_PROMPTS = [
  'Hello please help me',
  'Thank you I want water',
  'Good morning my friend',
  'Sorry I need doctor',
];

export const TextToSignView: React.FC = () => {
  const [inputText, setInputText] = useState('Hello please help');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TextToSignResponse | null>(null);

  const [activeIndex, setActiveIndex] = useState(0);
  const [playingSentence, setPlayingSentence] = useState(false);
  const [letterIndex, setLetterIndex] = useState(0);
  const [replayNonce, setReplayNonce] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);

  const handleTranslate = async (textOverride?: string) => {
    const query = (textOverride ?? inputText).trim();
    if (!query) return;
    setLoading(true);
    setError(null);
    setPlayingSentence(false);
    try {
      const res = await api.translateText(query);
      setResult(res);
      setActiveIndex(0);
      setLetterIndex(0);
      setReplayNonce((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Translation request failed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void handleTranslate('Hello please help');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sequence = result?.sequence || [];
  const currentItem: TranslatedToken | undefined = sequence[activeIndex];

  useEffect(() => {
    if (!currentItem || currentItem.match_type !== 'FINGERSPELL' || currentItem.letters.length === 0) {
      return;
    }

    const timer = window.setInterval(() => {
      setLetterIndex((prev) => {
        const next = prev + 1;
        if (next >= currentItem.letters.length) {
          if (playingSentence) {
            if (activeIndex + 1 < sequence.length) {
              setActiveIndex((idx) => idx + 1);
              return 0;
            }
            setPlayingSentence(false);
          }
          return 0;
        }
        return next;
      });
    }, 900);

    return () => window.clearInterval(timer);
  }, [activeIndex, currentItem, playingSentence, sequence.length]);

  useEffect(() => {
    setLetterIndex(0);
    if (currentItem?.match_type === 'VERIFIED_SIGN' && videoRef.current) {
      videoRef.current.currentTime = 0;
      void videoRef.current.play().catch(() => {});
    }
  }, [activeIndex, currentItem, replayNonce]);

  const handleVideoEnded = () => {
    if (playingSentence) {
      if (activeIndex + 1 < sequence.length) {
        setActiveIndex((idx) => idx + 1);
      } else {
        setPlayingSentence(false);
      }
    }
  };

  const handleReplayCurrent = () => {
    setLetterIndex(0);
    setReplayNonce((n) => n + 1);
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
      void videoRef.current.play().catch(() => {});
    }
  };

  const startSentencePlayback = () => {
    if (sequence.length === 0) return;
    setActiveIndex(0);
    setLetterIndex(0);
    setPlayingSentence(true);
    setReplayNonce((n) => n + 1);
  };

  return (
    <div className="space-y-5">
      <header className="bg-white border border-slate-200 rounded-md p-5 shadow-sm">
        <div className="text-[11px] font-mono uppercase tracking-wider text-emerald-600 font-semibold">
          Text-to-ASL Lookup
        </div>
        <h2 className="text-xl font-semibold tracking-tight text-slate-900 mt-0.5">
          Text-to-Sign Communication
        </h2>
        <p className="text-sm text-slate-600 mt-1">
          Tokenizes English input against the local verified WLASL dictionary with manual alphabet fingerspelling for unsupported words.
        </p>
      </header>

      <div className="rounded-md bg-amber-50 border border-amber-200 p-3.5 flex items-start gap-3 text-xs text-amber-900">
        <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        <span>
          <strong>Scope Note:</strong> Word-level ASL gloss lookup and fingerspelling is an assistive communication aid and <strong>not</strong> full ASL grammatical translation.
        </span>
      </div>

      <div className="rounded-md bg-white border border-slate-200 p-4 space-y-3 shadow-sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleTranslate();
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Type an English message (e.g., Hello please help I want water)..."
            className="flex-1 rounded-md bg-slate-50 border border-slate-200 focus:bg-white focus:border-sky-500 focus:outline-none px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400"
          />
          <button
            type="submit"
            disabled={loading || !inputText.trim()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-semibold text-sm transition-colors"
          >
            <Send className="w-4 h-4" />
            {loading ? 'Looking up...' : 'Convert to ASL'}
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-mono uppercase text-slate-500">Presets:</span>
          {EXAMPLE_PROMPTS.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                setInputText(ex);
                void handleTranslate(ex);
              }}
              className="text-xs px-2.5 py-1 rounded-sm bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700"
            >
              {ex}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-md bg-rose-50 border border-rose-200 p-3.5 text-sm text-rose-800 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600" />
          {error}
        </div>
      )}

      {result && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 rounded-md bg-white border border-slate-200 overflow-hidden shadow-sm">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="text-[11px] font-mono text-slate-500">
                  STEP {sequence.length > 0 ? activeIndex + 1 : 0}/{sequence.length}
                </span>
                <span className="text-base font-semibold text-slate-900">
                  {currentItem?.matched_gloss || '—'}
                </span>
                {currentItem && (
                  <span
                    className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-sm border ${
                      currentItem.match_type === 'VERIFIED_SIGN'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : currentItem.match_type === 'FINGERSPELL'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    {currentItem.match_type === 'VERIFIED_SIGN'
                      ? 'VERIFIED SIGN'
                      : currentItem.match_type === 'FINGERSPELL'
                      ? 'UNSUPPORTED • FINGERSPELL'
                      : 'UNSUPPORTED'}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleReplayCurrent}
                  disabled={!currentItem}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white hover:bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Replay
                </button>
                {!playingSentence ? (
                  <button
                    type="button"
                    onClick={startSentencePlayback}
                    disabled={sequence.length === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-semibold text-xs"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Play All
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setPlayingSentence(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-rose-50 border border-rose-300 text-rose-700 font-semibold text-xs"
                  >
                    <Square className="w-3.5 h-3.5" />
                    Stop
                  </button>
                )}
              </div>
            </div>

            <div className="aspect-video w-full bg-slate-950 flex items-center justify-center">
              {currentItem?.match_type === 'VERIFIED_SIGN' && currentItem.media_url ? (
                <video
                  ref={videoRef}
                  key={`${currentItem.media_url}-${replayNonce}`}
                  src={currentItem.media_url}
                  controls
                  autoPlay
                  playsInline
                  onEnded={handleVideoEnded}
                  className="w-full h-full object-contain bg-black"
                />
              ) : currentItem?.match_type === 'FINGERSPELL' && currentItem.letters.length > 0 ? (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 space-y-4 bg-slate-100">
                  <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 px-3 py-1 rounded-sm">
                    {currentItem.note}
                  </div>
                  <div className="w-36 h-36 rounded-md bg-white p-3 flex items-center justify-center border border-slate-200 shadow-sm">
                    <img
                      src={currentItem.letters[letterIndex]?.media_url}
                      alt={`ASL letter ${currentItem.letters[letterIndex]?.letter}`}
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="flex flex-wrap justify-center gap-1">
                    {currentItem.letters.map((l, idx) => (
                      <button
                        key={`${l.letter}-${idx}`}
                        type="button"
                        onClick={() => setLetterIndex(idx)}
                        className={`w-8 h-8 rounded-sm font-mono text-sm font-bold border transition-colors ${
                          idx === letterIndex
                            ? 'bg-sky-600 text-white border-sky-600'
                            : 'bg-white text-slate-700 border-slate-300'
                        }`}
                      >
                        {l.letter}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-sm text-slate-400">
                  {currentItem?.note || 'Enter a message above to view signs.'}
                </p>
              )}
            </div>

            <div className="px-4 py-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-500 font-mono">
                {currentItem?.match_type === 'VERIFIED_SIGN'
                  ? `${currentItem.source_dataset} • ID ${currentItem.source_video_id}`
                  : currentItem?.match_type === 'FINGERSPELL'
                  ? 'Wikimedia Commons ASL Alphabet'
                  : ''}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={activeIndex <= 0}
                  onClick={() => {
                    setPlayingSentence(false);
                    setActiveIndex((i) => Math.max(0, i - 1));
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white hover:bg-slate-50 disabled:opacity-40 border border-slate-200 text-xs font-medium text-slate-700"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={activeIndex >= sequence.length - 1}
                  onClick={() => {
                    setPlayingSentence(false);
                    setActiveIndex((i) => Math.min(sequence.length - 1, i + 1));
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white hover:bg-slate-50 disabled:opacity-40 border border-slate-200 text-xs font-medium text-slate-700"
                >
                  Next
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-md bg-white border border-slate-200 overflow-hidden flex flex-col shadow-sm">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h3 className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
                Sign Sequence ({result.token_count})
              </h3>
              <span className="text-[11px] font-mono text-slate-500">
                {result.verified_sign_count} VERIFIED • {result.fingerspell_count} FS
              </span>
            </div>

            <div className="divide-y divide-slate-200 max-h-[430px] overflow-y-auto">
              {sequence.map((tok, idx) => {
                const active = idx === activeIndex;
                return (
                  <button
                    key={`${tok.token}-${idx}`}
                    type="button"
                    onClick={() => {
                      setPlayingSentence(false);
                      setActiveIndex(idx);
                      setReplayNonce((n) => n + 1);
                    }}
                    className={`w-full text-left px-4 py-3 transition-colors flex items-center justify-between gap-3 border-l-2 ${
                      active
                        ? 'bg-sky-50 border-sky-600'
                        : 'bg-white hover:bg-slate-50 border-transparent'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono text-slate-400">#{idx + 1}</span>
                        <span className="text-sm font-semibold text-slate-900">"{tok.token}"</span>
                        <span className="text-xs font-mono text-sky-700">→ {tok.matched_gloss}</span>
                      </div>
                      {tok.note && <p className="text-xs text-amber-700 mt-1">{tok.note}</p>}
                    </div>
                    <span
                      className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-sm border shrink-0 ${
                        tok.match_type === 'VERIFIED_SIGN'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : tok.match_type === 'FINGERSPELL'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      {tok.match_type === 'VERIFIED_SIGN' ? 'SIGN' : tok.match_type}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

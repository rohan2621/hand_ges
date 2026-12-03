import React, { useEffect, useState } from 'react';
import { BookOpen, Film, Search } from 'lucide-react';
import { api } from '../api/client';
import type { AlphabetEntry, DictionarySign } from '../types';

export const DictionaryView: React.FC = () => {
  const [query, setQuery] = useState('');
  const [signs, setSigns] = useState<DictionarySign[]>([]);
  const [alphabet, setAlphabet] = useState<AlphabetEntry[]>([]);
  const [selectedSign, setSelectedSign] = useState<DictionarySign | null>(null);
  const [selectedLetter, setSelectedLetter] = useState<AlphabetEntry | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void api
      .getDictionary(query)
      .then((res) => {
        if (!active) return;
        setSigns(res.signs);
        setAlphabet(res.alphabet);
        if (!selectedSign && res.signs.length > 0) {
          setSelectedSign(res.signs[0]);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query, selectedSign]);

  return (
    <div className="space-y-5">
      <header className="bg-white border border-slate-200 rounded-md p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-sm">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-indigo-600 font-semibold">
            Offline Asset Browser
          </div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 mt-0.5">
            Verified Local ASL Dictionary
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            WLASL word-level sign clips and Wikimedia Commons manual alphabet handshapes.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter gloss or word..."
            className="w-full rounded-md bg-slate-50 border border-slate-200 focus:bg-white focus:border-sky-500 focus:outline-none pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400"
          />
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-md bg-white border border-slate-200 overflow-hidden shadow-sm">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center gap-2">
            <Film className="w-4 h-4 text-sky-600" />
            <h3 className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
              Verified Word Signs ({signs.length})
            </h3>
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading local dictionary...</div>
          ) : (
            <div className="p-3 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-[440px] overflow-y-auto">
              {signs.map((s) => {
                const isSelected = selectedSign?.word === s.word && !selectedLetter;
                return (
                  <button
                    key={s.word}
                    type="button"
                    onClick={() => {
                      setSelectedLetter(null);
                      setSelectedSign(s);
                    }}
                    className={`text-left rounded-md p-2.5 border transition-colors ${
                      isSelected
                        ? 'bg-sky-50 border-sky-500'
                        : 'bg-slate-50 hover:bg-slate-100 border-slate-200'
                    }`}
                  >
                    <div className="text-sm font-medium text-slate-900 capitalize">{s.word}</div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                      ID {s.source_video_id}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-md bg-white border border-slate-200 overflow-hidden shadow-sm">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
            <h3 className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
              {selectedLetter
                ? `Manual Alphabet: ${selectedLetter.letter}`
                : selectedSign
                ? `Sign Gloss: ${selectedSign.gloss}`
                : 'Preview'}
            </h3>
          </div>

          <div className="aspect-video w-full bg-slate-100 flex items-center justify-center">
            {selectedLetter ? (
              <div className="w-36 h-36 rounded-md bg-white p-3 flex items-center justify-center border border-slate-200 shadow-sm">
                <img
                  src={selectedLetter.media_url}
                  alt={`ASL letter ${selectedLetter.letter}`}
                  className="w-full h-full object-contain"
                />
              </div>
            ) : selectedSign ? (
              <video
                key={selectedSign.media_url}
                src={selectedSign.media_url}
                controls
                autoPlay
                loop
                playsInline
                className="w-full h-full object-contain bg-black"
              />
            ) : (
              <p className="text-sm text-slate-500">Select any word or letter to preview.</p>
            )}
          </div>

          <div className="p-4 border-t border-slate-200 text-xs text-slate-600 font-mono space-y-1">
            {selectedLetter ? (
              <>
                <div>Source: {selectedLetter.source}</div>
                <div>License: {selectedLetter.license}</div>
              </>
            ) : selectedSign ? (
              <>
                <div>Source: {selectedSign.source_dataset}</div>
                <div>Video ID: {selectedSign.source_video_id} • {selectedSign.video_file}</div>
                <div>License: {selectedSign.license}</div>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <section className="rounded-md bg-white border border-slate-200 overflow-hidden shadow-sm">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-emerald-600" />
          <h3 className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
            Verified ASL Manual Alphabet (A–Z)
          </h3>
        </div>
        <div className="p-4 grid grid-cols-4 sm:grid-cols-6 md:grid-cols-9 lg:grid-cols-13 gap-2">
          {alphabet.map((item) => {
            const active = selectedLetter?.letter === item.letter;
            return (
              <button
                key={item.letter}
                type="button"
                onClick={() => setSelectedLetter(item)}
                className={`rounded-md p-2 border transition-colors flex flex-col items-center gap-1.5 ${
                  active
                    ? 'bg-emerald-50 border-emerald-500'
                    : 'bg-slate-50 hover:bg-slate-100 border-slate-200'
                }`}
              >
                <div className="w-10 h-10 rounded-sm bg-white p-1 flex items-center justify-center border border-slate-200">
                  <img
                    src={item.media_url}
                    alt={`ASL ${item.letter}`}
                    className="w-full h-full object-contain"
                  />
                </div>
                <span className="text-xs font-mono font-semibold text-slate-800">{item.letter}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};

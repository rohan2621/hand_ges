import { useCallback, useEffect, useMemo, useState } from 'react';

export interface SpeechState {
  supported: boolean;
  voices: SpeechSynthesisVoice[];
  localVoices: SpeechSynthesisVoice[];
  selectedVoiceURI: string;
  setSelectedVoiceURI: (uri: string) => void;
  rate: number;
  setRate: (rate: number) => void;
  speaking: boolean;
  paused: boolean;
  hasOfflineVoice: boolean;
  lastSpokenText: string;
  error: string | null;
  speak: (text: string, allowDuplicate?: boolean) => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  repeat: () => void;
}

export function useSpeech(): SpeechState {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState<string>('');
  const [rate, setRate] = useState<number>(1.0);
  const [speaking, setSpeaking] = useState<boolean>(false);
  const [paused, setPaused] = useState<boolean>(false);
  const [lastSpokenText, setLastSpokenText] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supported) return;

    const loadVoices = () => {
      const all = window.speechSynthesis.getVoices();
      setVoices(all);
      if (!selectedVoiceURI && all.length > 0) {
        const preferred =
          all.find((v) => v.localService && v.lang.toLowerCase().startsWith('en')) ||
          all.find((v) => v.localService) ||
          all.find((v) => v.lang.toLowerCase().startsWith('en')) ||
          all[0];
        if (preferred) {
          setSelectedVoiceURI(preferred.voiceURI);
        }
      }
    };

    loadVoices();
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
    };
  }, [supported, selectedVoiceURI]);

  const localVoices = useMemo(
    () => voices.filter((v) => v.localService),
    [voices],
  );

  const hasOfflineVoice = localVoices.length > 0;

  const speak = useCallback(
    (rawText: string, allowDuplicate = true) => {
      const text = rawText.trim();
      if (!text) return;
      if (!supported) {
        setError('Browser SpeechSynthesis API is not available in this browser.');
        return;
      }
      if (!allowDuplicate && text.toLowerCase() === lastSpokenText.toLowerCase()) {
        return;
      }

      const chosen = voices.find((v) => v.voiceURI === selectedVoiceURI) || null;
      if (voices.length === 0) {
        setError('No local system voices detected. Install an OS English speech pack for offline TTS.');
        return;
      }

      setError(null);
      window.speechSynthesis.cancel();

      const utter = new SpeechSynthesisUtterance(text);
      if (chosen) {
        utter.voice = chosen;
        utter.lang = chosen.lang;
      }
      utter.rate = Math.min(2, Math.max(0.5, rate));
      utter.onstart = () => {
        setSpeaking(true);
        setPaused(false);
      };
      utter.onpause = () => setPaused(true);
      utter.onresume = () => setPaused(false);
      utter.onend = () => {
        setSpeaking(false);
        setPaused(false);
      };
      utter.onerror = (e) => {
        setSpeaking(false);
        setPaused(false);
        setError(`Speech playback error: ${e.error}`);
      };

      setLastSpokenText(text);
      window.speechSynthesis.speak(utter);
    },
    [supported, voices, selectedVoiceURI, rate, lastSpokenText],
  );

  const pause = useCallback(() => {
    if (!supported) return;
    window.speechSynthesis.pause();
    setPaused(true);
  }, [supported]);

  const resume = useCallback(() => {
    if (!supported) return;
    window.speechSynthesis.resume();
    setPaused(false);
  }, [supported]);

  const stop = useCallback(() => {
    if (!supported) return;
    window.speechSynthesis.cancel();
    setSpeaking(false);
    setPaused(false);
  }, [supported]);

  const repeat = useCallback(() => {
    if (lastSpokenText) {
      speak(lastSpokenText, true);
    }
  }, [lastSpokenText, speak]);

  return {
    supported,
    voices,
    localVoices,
    selectedVoiceURI,
    setSelectedVoiceURI,
    rate,
    setRate,
    speaking,
    paused,
    hasOfflineVoice,
    lastSpokenText,
    error,
    speak,
    pause,
    resume,
    stop,
    repeat,
  };
}

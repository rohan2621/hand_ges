import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  RefreshCw,
  Smartphone,
  SwitchCamera,
} from 'lucide-react';
import { getPhonePublishWsUrl } from '../api/client';

interface PhoneAck {
  type: string;
  status: 'no_hand' | 'unknown' | 'recognized';
  label: string | null;
  display_label: string;
  confidence: number;
  confirmed: boolean;
  confirmed_sign: string | null;
  latency_ms: number;
}

export const PhoneCameraView: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const timerRef = useRef<number | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [streaming, setStreaming] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ack, setAck] = useState<PhoneAck | null>(null);

  const stopStream = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStreaming(false);
    setWsConnected(false);
    setAck(null);
  }, []);

  const startStream = useCallback(
    async (mode: 'environment' | 'user') => {
      stopStream();
      setError(null);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError(
          'Camera API unavailable. Make sure you opened this page via http://127.0.0.1:8000/phone-camera over USB (ADB reverse).',
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });
        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const ws = new WebSocket(getPhonePublishWsUrl());
        ws.onopen = () => {
          setWsConnected(true);
          ws.send(
            JSON.stringify({
              type: 'hello',
              label: `Phone (${mode === 'environment' ? 'Rear' : 'Front'} USB)`,
            }),
          );
        };
        ws.onclose = () => setWsConnected(false);
        ws.onerror = () => setError('WebSocket connection to PC failed. Check USB cable & ADB reverse.');
        ws.onmessage = (evt) => {
          try {
            const payload = JSON.parse(evt.data) as PhoneAck;
            if (payload.type === 'ack') {
              setAck(payload);
            }
          } catch {
            // ignore
          }
        };
        wsRef.current = ws;
        setStreaming(true);

        if (!canvasRef.current) {
          canvasRef.current = document.createElement('canvas');
        }
        timerRef.current = window.setInterval(() => {
          const video = videoRef.current;
          const socket = wsRef.current;
          const canvas = canvasRef.current;
          if (!video || !socket || !canvas || socket.readyState !== WebSocket.OPEN) return;
          if (video.readyState < 2 || video.videoWidth === 0) return;

          const targetW = 480;
          const targetH = Math.max(240, Math.round((targetW * video.videoHeight) / video.videoWidth));
          if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
          }
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

          canvas.toBlob(
            (blob) => {
              if (blob && socket.readyState === WebSocket.OPEN) {
                socket.send(blob);
              }
            },
            'image/jpeg',
            0.8,
          );
        }, 85);
      } catch (err) {
        setError(
          err instanceof Error
            ? `Phone camera error: ${err.message}`
            : 'Unable to access phone camera. Please grant camera permission.',
        );
        stopStream();
      }
    },
    [stopStream],
  );

  useEffect(() => {
    return () => stopStream();
  }, [stopStream]);

  const toggleFacing = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (streaming) {
      void startStream(next);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="px-4 py-3 border-b border-slate-800 bg-slate-900 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-md bg-sky-600 flex items-center justify-center">
            <Smartphone className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="text-sm font-semibold">ASL Bridge — USB Phone Camera</h1>
            <p className="text-[11px] font-mono text-slate-400">
              {wsConnected ? 'CONNECTED TO PC' : 'STANDBY'}
            </p>
          </div>
        </div>

        <span
          className={`text-[10px] font-mono px-2 py-1 rounded border ${
            wsConnected
              ? 'bg-emerald-950 text-emerald-300 border-emerald-700'
              : 'bg-slate-800 text-slate-300 border-slate-700'
          }`}
        >
          {wsConnected ? 'LIVE USB' : 'READY'}
        </span>
      </header>

      <main className="flex-1 p-4 flex flex-col gap-4 max-w-xl w-full mx-auto">
        {error && (
          <div className="rounded-md bg-rose-950/70 border border-rose-700 p-3 text-xs text-rose-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="relative rounded-lg overflow-hidden bg-slate-900 border border-slate-800 aspect-[4/3] flex items-center justify-center">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`w-full h-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''} ${
              streaming ? 'opacity-100' : 'opacity-0'
            }`}
          />
          {!streaming && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
              <Camera className="w-10 h-10 text-sky-400 mb-3" />
              <p className="text-sm font-semibold">Phone Camera Ready</p>
              <p className="text-xs text-slate-400 mt-1">
                Tap <strong>Start Phone Camera</strong> below to stream frames over USB to your PC.
              </p>
            </div>
          )}

          {streaming && ack && (
            <div className="absolute bottom-3 left-3 right-3 rounded-md bg-slate-950/80 backdrop-blur border border-slate-700 px-3 py-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                {ack.status === 'recognized' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <RefreshCw className="w-4 h-4 text-sky-400 shrink-0" />
                )}
                <span className="text-sm font-mono font-bold text-white">
                  {ack.label || '—'}
                </span>
                <span className="text-xs text-slate-300 truncate max-w-[140px]">
                  {ack.display_label}
                </span>
              </div>
              <span className="text-xs font-mono text-sky-300">
                {Math.round((ack.confidence || 0) * 100)}% • {ack.latency_ms} ms
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          {!streaming ? (
            <button
              type="button"
              onClick={() => void startStream(facingMode)}
              className="col-span-1 flex items-center justify-center gap-2 py-3.5 px-4 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-semibold text-sm shadow"
            >
              <Camera className="w-4 h-4" />
              Start Phone Camera
            </button>
          ) : (
            <button
              type="button"
              onClick={stopStream}
              className="col-span-1 flex items-center justify-center gap-2 py-3.5 px-4 rounded-md bg-rose-600 hover:bg-rose-500 text-white font-semibold text-sm shadow"
            >
              <CameraOff className="w-4 h-4" />
              Stop Camera
            </button>
          )}

          <button
            type="button"
            onClick={toggleFacing}
            className="col-span-1 flex items-center justify-center gap-2 py-3.5 px-4 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-medium text-sm"
          >
            <SwitchCamera className="w-4 h-4 text-sky-400" />
            {facingMode === 'environment' ? 'Back Camera' : 'Front Camera'}
          </button>
        </div>

        <p className="text-[11px] text-slate-400 text-center">
          Keep this screen open while signing. All video stays on your USB cable &amp; local PC.
        </p>
      </main>
    </div>
  );
};

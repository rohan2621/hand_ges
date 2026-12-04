import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Check,
  Delete,
  FlipHorizontal2,
  Info,
  Pause,
  Play,
  RotateCcw,
  Smartphone,
  Space,
  Square,
  Trash2,
  Undo2,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  api,
  getPhoneWatchWsUrl,
  getRecognizeWsUrl,
  getUsbStreamWsUrl,
} from '../api/client';
import type { SpeechState } from '../hooks/useSpeech';
import type {
  CameraSourceMode,
  EngineSettings,
  PredictionPayload,
  RecognitionMode,
} from '../types';
import { drawLandmarksOverlay } from '../utils/landmarksDraw';

interface SignRecognitionViewProps {
  settings: EngineSettings;
  selectedCameraId: string;
  cameraSourceMode: CameraSourceMode;
  cameras: MediaDeviceInfo[];
  usbStreamUrl: string;
  autoStartTrigger: number;
  speech: SpeechState;
  onSelectCamera: (id: string) => void;
  onChangeCameraSourceMode: (mode: CameraSourceMode) => void;
  onOpenUsbPhoneModal: () => void;
  onUpdateMode: (mode: RecognitionMode) => void;
  onSaveSettings: (patch: Partial<EngineSettings>) => Promise<void>;
  onCameraPermissionChange: (perm: 'granted' | 'denied') => void;
  onSignConfirmedGlobal: () => void;
}

export const SignRecognitionView: React.FC<SignRecognitionViewProps> = ({
  settings,
  selectedCameraId,
  cameraSourceMode,
  cameras,
  usbStreamUrl,
  autoStartTrigger,
  speech,
  onSelectCamera,
  onChangeCameraSourceMode,
  onOpenUsbPhoneModal,
  onUpdateMode,
  onSaveSettings,
  onCameraPermissionChange,
  onSignConfirmedGlobal,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [phoneFrameSrc, setPhoneFrameSrc] = useState<string | null>(null);
  const [phonePublisherConnected, setPhonePublisherConnected] = useState(false);
  const [phoneCameraLabel, setPhoneCameraLabel] = useState('Phone Camera (USB)');
  const [mirrored, setMirrored] = useState(true);
  const [flipAiInput, setFlipAiInput] = useState(false);
  const [videoAspect, setVideoAspect] = useState<number>(4 / 3);

  const [prediction, setPrediction] = useState<PredictionPayload | null>(null);
  const [composedText, setComposedText] = useState('');
  const [historyStack, setHistoryStack] = useState<string[]>([]);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const lastAutoSpokenRef = useRef<string>('');
  const mirroredRef = useRef(mirrored);
  const flipAiRef = useRef(flipAiInput);

  useEffect(() => {
    mirroredRef.current = mirrored;
  }, [mirrored]);

  useEffect(() => {
    flipAiRef.current = flipAiInput;
    if (
      cameraActive &&
      cameraSourceMode !== 'webcam' &&
      wsRef.current &&
      wsRef.current.readyState === WebSocket.OPEN
    ) {
      wsRef.current.send(JSON.stringify({ type: 'config', flip_ai: flipAiInput }));
    }
  }, [cameraActive, cameraSourceMode, flipAiInput]);

  const appendConfirmedSign = useCallback(
    (rawSign: string, confidence = 1.0, sourceType = 'manual') => {
      const sign = rawSign.trim();
      if (!sign) return;

      setComposedText((prev) => {
        setHistoryStack((h) => [...h, prev]);
        if (sign.length === 1) {
          return prev + sign;
        }
        const sep = prev.length === 0 || prev.endsWith(' ') ? '' : ' ';
        return `${prev}${sep}${sign} `;
      });

      if (autoSpeak && sign.length > 1 && sign !== lastAutoSpokenRef.current) {
        lastAutoSpokenRef.current = sign;
        speech.speak(sign, false);
      }

      if (sourceType === 'manual') {
        void api.recordManualSign(sign, confidence, 'manual').then(onSignConfirmedGlobal);
      } else {
        onSignConfirmedGlobal();
      }
    },
    [autoSpeak, onSignConfirmedGlobal, speech],
  );

  const stopCamera = useCallback(() => {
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
    if (overlayRef.current) {
      const ctx = overlayRef.current.getContext('2d');
      ctx?.clearRect(0, 0, overlayRef.current.width, overlayRef.current.height);
    }
    setCameraActive(false);
    setWsConnected(false);
    setPhoneFrameSrc(null);
    setPhonePublisherConnected(false);
    setPrediction(null);
  }, []);

  const handleRemotePhoneFrame = useCallback(
    (payload: {
      image?: string;
      width?: number;
      height?: number;
      ai_flipped?: boolean;
      prediction?: PredictionPayload;
    }) => {
      if (payload.image) {
        setPhoneFrameSrc(payload.image);
      }
      if (payload.width && payload.height && payload.width > 0 && payload.height > 0) {
        setVideoAspect(payload.width / payload.height);
      }
      if (payload.prediction) {
        const pred = payload.prediction;
        setPrediction(pred);
        if (overlayRef.current) {
          const w = payload.width || 640;
          const h = payload.height || 480;
          if (overlayRef.current.width !== w) overlayRef.current.width = w;
          if (overlayRef.current.height !== h) overlayRef.current.height = h;
          const ctx = overlayRef.current.getContext('2d');
          if (ctx) {
            const effectiveMirror = payload.ai_flipped ? !mirroredRef.current : mirroredRef.current;
            drawLandmarksOverlay(ctx, w, h, pred.landmarks, effectiveMirror);
          }
        }
        if (pred.confirmed && pred.confirmed_sign) {
          appendConfirmedSign(pred.confirmed_sign, pred.confidence, pred.source_type || 'model');
        }
      }
    },
    [appendConfirmedSign],
  );

  const startCamera = useCallback(async () => {
    setCameraError(null);

    if (cameraSourceMode === 'usb-phone') {
      setMirrored(false);
      const ws = new WebSocket(getPhoneWatchWsUrl());
      ws.onopen = () => {
        setWsConnected(true);
        ws.send(JSON.stringify({ type: 'config', flip_ai: flipAiRef.current }));
      };
      ws.onclose = () => setWsConnected(false);
      ws.onerror = () => setCameraError('WebSocket connection to local USB phone relay failed.');
      ws.onmessage = (evt) => {
        try {
          const data = JSON.parse(evt.data) as {
            type?: string;
            publisher_connected?: boolean;
            camera_label?: string;
            image?: string;
            width?: number;
            height?: number;
            ai_flipped?: boolean;
            prediction?: PredictionPayload;
          };
          if (data.type === 'phone_status') {
            setPhonePublisherConnected(Boolean(data.publisher_connected));
            if (data.camera_label) setPhoneCameraLabel(data.camera_label);
            if (!data.publisher_connected) {
              setPhoneFrameSrc(null);
            }
          } else if (data.type === 'phone_frame') {
            setPhonePublisherConnected(true);
            handleRemotePhoneFrame(data);
          }
        } catch {
          // ignore
        }
      };
      wsRef.current = ws;
      setCameraActive(true);
      return;
    }

    if (cameraSourceMode === 'usb-stream') {
      setMirrored(false);
      const ws = new WebSocket(getUsbStreamWsUrl());
      ws.onopen = () => {
        setWsConnected(true);
        ws.send(
          JSON.stringify({
            type: 'start',
            source: usbStreamUrl,
            flip_ai: flipAiRef.current,
          }),
        );
      };
      ws.onclose = () => setWsConnected(false);
      ws.onerror = () => setCameraError('WebSocket connection to USB stream worker failed.');
      ws.onmessage = (evt) => {
        try {
          const data = JSON.parse(evt.data) as {
            type?: string;
            detail?: string;
            image?: string;
            width?: number;
            height?: number;
            ai_flipped?: boolean;
            prediction?: PredictionPayload;
          };
          if (data.type === 'error') {
            setCameraError(data.detail || 'Unable to open USB stream source.');
          } else if (data.type === 'phone_frame') {
            setPhonePublisherConnected(true);
            handleRemotePhoneFrame(data);
          }
        } catch {
          // ignore
        }
      };
      wsRef.current = ws;
      setCameraActive(true);
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Browser MediaDevices API is unavailable in this environment.');
      return;
    }

    try {
      let stream: MediaStream;
      try {
        const constraints: MediaStreamConstraints = {
          video: selectedCameraId
            ? { deviceId: { exact: selectedCameraId }, width: { ideal: 640 }, height: { ideal: 480 } }
            : { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
          audio: false,
        };
        stream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
      }
      onCameraPermissionChange('granted');
      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        if (videoRef.current.videoWidth > 0 && videoRef.current.videoHeight > 0) {
          setVideoAspect(videoRef.current.videoWidth / videoRef.current.videoHeight);
        }
      }

      const ws = new WebSocket(getRecognizeWsUrl());
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => setWsConnected(false);
      ws.onerror = () => setCameraError('WebSocket connection to local inference backend failed.');
      ws.onmessage = (evt) => {
        try {
          const data = JSON.parse(evt.data) as PredictionPayload;
          if (data.type === 'error') return;
          setPrediction(data);

          if (overlayRef.current && videoRef.current) {
            const w = videoRef.current.videoWidth || 640;
            const h = videoRef.current.videoHeight || 480;
            if (overlayRef.current.width !== w) overlayRef.current.width = w;
            if (overlayRef.current.height !== h) overlayRef.current.height = h;
            const ctx = overlayRef.current.getContext('2d');
            if (ctx) {
              const effectiveMirror = flipAiRef.current ? !mirroredRef.current : mirroredRef.current;
              drawLandmarksOverlay(ctx, w, h, data.landmarks, effectiveMirror);
            }
          }

          if (data.confirmed && data.confirmed_sign) {
            appendConfirmedSign(data.confirmed_sign, data.confidence, data.source_type || 'model');
          }
        } catch {
          // ignore
        }
      };
      wsRef.current = ws;
      setCameraActive(true);

      if (!captureCanvasRef.current) {
        captureCanvasRef.current = document.createElement('canvas');
      }
      timerRef.current = window.setInterval(() => {
        const video = videoRef.current;
        const socket = wsRef.current;
        const canvas = captureCanvasRef.current;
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

        ctx.save();
        if (flipAiRef.current) {
          ctx.translate(canvas.width, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        ctx.restore();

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
      onCameraPermissionChange('denied');
      setCameraError(
        err instanceof Error
          ? `Camera access error: ${err.message}`
          : 'Unable to access webcam. Please check browser permissions.',
      );
      stopCamera();
    }
  }, [
    appendConfirmedSign,
    cameraSourceMode,
    handleRemotePhoneFrame,
    onCameraPermissionChange,
    selectedCameraId,
    stopCamera,
    usbStreamUrl,
  ]);

  const lastAutoStartRef = useRef(0);
  useEffect(() => {
    if (autoStartTrigger > 0 && autoStartTrigger !== lastAutoStartRef.current) {
      lastAutoStartRef.current = autoStartTrigger;
      stopCamera();
      void startCamera();
    }
  }, [autoStartTrigger, startCamera, stopCamera]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const handleUndo = () => {
    setHistoryStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setComposedText(last);
      return prev.slice(0, -1);
    });
  };

  const handleClear = () => {
    setHistoryStack((prev) => [...prev, composedText]);
    setComposedText('');
    lastAutoSpokenRef.current = '';
    void api.resetSession();
  };

  const handleBackspaceChar = () => {
    if (!composedText) return;
    setHistoryStack((prev) => [...prev, composedText]);
    setComposedText((prev) => prev.slice(0, -1));
  };

  const confPct = Math.round((prediction?.confidence ?? 0) * 100);
  const stabilityPct = Math.round((prediction?.stability_progress ?? 0) * 100);
  const bodyFaceOn = settings.enable_pose || settings.enable_face;

  return (
    <div className="space-y-4">
      <header className="bg-white border border-slate-200 rounded-md p-4 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 shadow-sm">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-sky-600 font-semibold">
            Live Recognition Workbench
          </div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 mt-0.5">
            Real-Time ASL Sign Recognition
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md bg-slate-100 border border-slate-200 p-0.5">
            {(['static', 'hybrid', 'dynamic'] as RecognitionMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onUpdateMode(m)}
                className={`px-3 py-1.5 rounded-sm text-xs font-medium transition-colors ${
                  settings.mode === m
                    ? 'bg-sky-600 text-white font-semibold shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m === 'hybrid' ? 'Hybrid Auto' : m === 'static' ? 'Static (A–Z)' : 'Dynamic (Words)'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void onSaveSettings({ letters_only: !settings.letters_only })}
            className={`px-2.5 py-2 rounded-md border text-xs font-mono transition-colors ${
              settings.letters_only
                ? 'bg-sky-50 border-sky-300 text-sky-700 font-semibold'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
            title="Restrict static predictions to A-Z letters for cleaner fingerspelling"
          >
            {settings.letters_only ? 'A–Z ONLY' : 'A–Z + 0–9'}
          </button>

          <button
            type="button"
            onClick={() =>
              void onSaveSettings({ enable_pose: !bodyFaceOn, enable_face: !bodyFaceOn })
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-md border text-xs font-medium transition-colors ${
              bodyFaceOn
                ? 'bg-slate-100 border-slate-300 text-slate-800'
                : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
            }`}
            title="Toggle shoulder/body & face skeleton overlay (hand landmarks always stay active)"
          >
            <User className="w-3.5 h-3.5 text-sky-600" />
            {bodyFaceOn ? 'Hand + Body' : 'Hand Only'}
          </button>

          <button
            type="button"
            onClick={() => setMirrored((m) => !m)}
            className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-md bg-white hover:bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700"
          >
            <FlipHorizontal2 className="w-3.5 h-3.5 text-sky-600" />
            {mirrored ? 'Selfie View' : 'Raw View'}
          </button>

          <button
            type="button"
            onClick={() => setFlipAiInput((f) => !f)}
            className={`px-2.5 py-2 rounded-md border text-xs font-mono transition-colors ${
              flipAiInput
                ? 'bg-amber-50 border-amber-300 text-amber-800'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
            title="Toggle if your webcam driver pre-mirrors frames"
          >
            {flipAiInput ? 'AI: Flipped' : 'AI: Normal'}
          </button>

          <select
            aria-label="Camera source"
            value={
              cameraSourceMode === 'webcam' ? `webcam:${selectedCameraId}` : cameraSourceMode
            }
            onChange={(e) => {
              const val = e.target.value;
              if (cameraActive) {
                stopCamera();
              }
              if (val === 'usb-phone') {
                onChangeCameraSourceMode('usb-phone');
              } else if (val === 'usb-stream') {
                onChangeCameraSourceMode('usb-stream');
              } else if (val.startsWith('webcam:')) {
                onSelectCamera(val.slice('webcam:'.length));
                onChangeCameraSourceMode('webcam');
              }
            }}
            className="max-w-[200px] px-2.5 py-2 rounded-md bg-white border border-slate-200 text-xs font-medium text-slate-700 focus:border-sky-500 focus:outline-none"
          >
            <option value="webcam:">Default System Webcam</option>
            {cameras.map((cam, idx) => (
              <option key={cam.deviceId || idx} value={`webcam:${cam.deviceId}`}>
                {cam.label || `Camera ${idx + 1}`}
              </option>
            ))}
            <option value="usb-phone">Phone Camera (USB Bridge)</option>
            <option value="usb-stream">USB Stream ({usbStreamUrl})</option>
          </select>

          <button
            type="button"
            onClick={onOpenUsbPhoneModal}
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-md border text-xs font-medium transition-colors ${
              cameraSourceMode !== 'webcam'
                ? 'bg-sky-50 border-sky-300 text-sky-700 font-semibold'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
            title="Connect a USB phone camera (Android ADB Bridge, USB Webcam, or DroidCam)"
          >
            <Smartphone className="w-3.5 h-3.5 text-sky-600" />
            Phone (USB)
          </button>

          {!cameraActive ? (
            <button
              type="button"
              onClick={startCamera}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-700 text-white font-semibold text-xs transition-colors shadow-sm"
            >
              <Camera className="w-4 h-4" />
              Start Camera
            </button>
          ) : (
            <button
              type="button"
              onClick={stopCamera}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 font-semibold text-xs transition-colors"
            >
              <CameraOff className="w-4 h-4" />
              Stop Camera
            </button>
          )}
        </div>
      </header>

      {/* Compact Usage Tips Box */}
      <div className="rounded-md bg-sky-50 border border-sky-200 px-4 py-3 flex items-start gap-3 text-xs text-sky-900">
        <Info className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <strong>Tips for Best Accuracy:</strong> Hold one hand clearly in front of your chest/shoulder in good light. Static letters (A–Z) use <strong>only your 21 hand landmarks</strong>—the shoulder/face dots are optional context (click <strong>Hand Only</strong> above to hide shoulder/face dots). If letters appear mirrored, toggle <strong>AI: Normal / Flipped</strong>.
        </div>
      </div>

      {cameraError && (
        <div className="rounded-md bg-rose-50 border border-rose-200 p-3.5 flex items-start gap-3 text-sm text-rose-800">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <div>{cameraError}</div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-7 space-y-4">
          <div className="rounded-md bg-white border border-slate-200 overflow-hidden shadow-sm">
            <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between text-xs font-mono">
              <div className="flex items-center gap-2.5">
                <span
                  className={`w-2 h-2 rounded-sm ${
                    wsConnected ? 'bg-emerald-500' : 'bg-slate-400'
                  }`}
                />
                <span className="text-slate-800 font-semibold">
                  {wsConnected
                    ? cameraSourceMode === 'usb-phone'
                      ? phonePublisherConnected
                        ? `${phoneCameraLabel.toUpperCase()} ACTIVE`
                        : 'WAITING FOR USB PHONE'
                      : cameraSourceMode === 'usb-stream'
                      ? 'USB STREAM ACTIVE'
                      : 'LOCAL STREAM ACTIVE'
                    : 'CAMERA STANDBY'}
                </span>
              </div>
              <div className="flex items-center gap-3 text-slate-600">
                <span>{prediction ? `${prediction.num_hands} HAND(S)` : '0 HANDS'}</span>
                {prediction && <span>{prediction.latency_ms} ms</span>}
                {prediction && settings.mode !== 'static' && (
                  <span className="text-sky-700 font-semibold">
                    SEQ {prediction.sequence_fill}/{prediction.sequence_target}
                  </span>
                )}
              </div>
            </div>

            <div
              className="relative w-full bg-slate-900 flex items-center justify-center"
              style={{ aspectRatio: String(videoAspect) }}
            >
              {cameraSourceMode === 'webcam' ? (
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`w-full h-full object-contain ${mirrored ? '-scale-x-100' : ''} ${
                    cameraActive ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              ) : (
                phoneFrameSrc && (
                  <img
                    src={phoneFrameSrc}
                    alt="USB Phone Camera Feed"
                    className={`w-full h-full object-contain ${mirrored ? '-scale-x-100' : ''}`}
                  />
                )
              )}
              <canvas
                ref={overlayRef}
                className="absolute inset-0 w-full h-full pointer-events-none object-contain"
              />

              {cameraActive && cameraSourceMode !== 'webcam' && !phoneFrameSrc && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-900/90 text-slate-100">
                  <div className="w-12 h-12 rounded-md bg-slate-800 border border-slate-700 flex items-center justify-center mb-3">
                    <Smartphone className="w-6 h-6 text-sky-400" />
                  </div>
                  <h3 className="text-sm font-semibold">
                    {cameraSourceMode === 'usb-phone'
                      ? 'Waiting for Phone Camera over USB'
                      : 'Connecting to USB Camera Stream...'}
                  </h3>
                  <p className="text-xs text-slate-300 max-w-md mt-1">
                    {cameraSourceMode === 'usb-phone'
                      ? 'Open http://127.0.0.1:8000/phone-camera on your USB-connected Android phone (or click Phone (USB) above) and tap Start Phone Camera.'
                      : `Opening ${usbStreamUrl}...`}
                  </p>
                </div>
              )}

              {!cameraActive && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-100">
                  <div className="w-12 h-12 rounded-md bg-white border border-slate-200 flex items-center justify-center mb-3 shadow-sm">
                    {cameraSourceMode === 'webcam' ? (
                      <Camera className="w-6 h-6 text-sky-600" />
                    ) : (
                      <Smartphone className="w-6 h-6 text-sky-600" />
                    )}
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900">Camera Inactive</h3>
                  <p className="text-xs text-slate-600 max-w-md mt-1">
                    Click <strong>Start Camera</strong> to begin local landmark tracking, or click{' '}
                    <strong>Phone (USB)</strong> to connect a USB phone camera.
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="rounded-md bg-white border border-slate-200 overflow-hidden shadow-sm">
            <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <span className="text-[11px] font-mono uppercase tracking-wider text-slate-700 font-semibold">
                Live Recognition Output
              </span>
              <span className="text-[11px] font-mono text-slate-500">
                THRESHOLD {Math.round(settings.confidence_threshold * 100)}%
              </span>
            </div>

            <div className="p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="min-w-[84px] h-14 px-4 rounded-md bg-slate-50 border border-slate-200 flex items-center justify-center">
                    <span
                      className={`text-2xl font-bold font-mono tracking-tight ${
                        prediction?.status === 'recognized'
                          ? 'text-sky-700'
                          : prediction?.status === 'unknown'
                          ? 'text-amber-600'
                          : 'text-slate-400'
                      }`}
                    >
                      {prediction?.label || '—'}
                    </span>
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {prediction?.display_label ?? 'Waiting for hand...'}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 font-mono">
                      {prediction?.source_type
                        ? `SOURCE: ${prediction.source_type.toUpperCase()}`
                        : 'HOLD HAND STEADY IN FRAME'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <div className="text-[11px] font-mono text-slate-500">CONFIDENCE</div>
                    <div className="text-lg font-semibold font-mono text-slate-900">{confPct}%</div>
                  </div>
                  <label
                    className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 cursor-pointer"
                    title="Auto-add sign after holding steady (~1s); uncheck to add only when clicking Accept"
                  >
                    <input
                      type="checkbox"
                      checked={settings.auto_confirm}
                      onChange={(e) => void onSaveSettings({ auto_confirm: e.target.checked })}
                      className="rounded-sm border-slate-300 text-sky-600"
                    />
                    Auto-Add
                  </label>
                  <button
                    type="button"
                    disabled={!prediction?.label}
                    onClick={() =>
                      prediction?.label &&
                      appendConfirmedSign(prediction.label, prediction.confidence, 'manual')
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 disabled:pointer-events-none text-white text-xs font-semibold transition-colors"
                  >
                    <Check className="w-4 h-4" />
                    Accept
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex justify-between text-[11px] font-mono text-slate-500 mb-1">
                    <span>CONFIDENCE</span>
                    <span>{confPct}%</span>
                  </div>
                  <div className="h-2 rounded-sm bg-slate-100 border border-slate-200 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-150 ${
                        confPct >= settings.confidence_threshold * 100 ? 'bg-sky-600' : 'bg-amber-500'
                      }`}
                      style={{ width: `${confPct}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-[11px] font-mono text-slate-500 mb-1">
                    <span>CONFIRM STABILITY</span>
                    <span>{stabilityPct}%</span>
                  </div>
                  <div className="h-2 rounded-sm bg-slate-100 border border-slate-200 overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 transition-all duration-150"
                      style={{ width: `${stabilityPct}%` }}
                    />
                  </div>
                </div>
              </div>

              {prediction?.top_predictions && prediction.top_predictions.length > 0 && (
                <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-mono uppercase text-slate-500 mr-1">
                    Candidates:
                  </span>
                  {prediction.top_predictions.map((cand) => (
                    <button
                      key={cand.label}
                      type="button"
                      onClick={() => appendConfirmedSign(cand.label, cand.confidence, 'manual')}
                      className="text-xs px-2.5 py-1 rounded-sm bg-slate-50 hover:bg-sky-50 border border-slate-200 hover:border-sky-300 text-slate-800 font-mono transition-colors"
                    >
                      {cand.label} <span className="text-slate-500">{Math.round(cand.confidence * 100)}%</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="xl:col-span-5 rounded-md bg-white border border-slate-200 overflow-hidden flex flex-col shadow-sm">
          <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h3 className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
              Text Composition &amp; Speech
            </h3>
            <span className="text-[11px] text-slate-500">Editable Output</span>
          </div>

          <div className="p-4 flex-1 flex flex-col space-y-4">
            <textarea
              value={composedText}
              onChange={(e) => setComposedText(e.target.value)}
              placeholder="Confirmed signs appear here. You can also type or edit directly..."
              rows={7}
              className="w-full rounded-md bg-slate-50 border border-slate-200 focus:bg-white focus:border-sky-500 focus:outline-none p-3.5 text-base text-slate-900 placeholder:text-slate-400 resize-none font-sans"
            />

            <div className="grid grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => {
                  setHistoryStack((h) => [...h, composedText]);
                  setComposedText((p) => p + ' ');
                }}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md bg-white hover:bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700"
              >
                <Space className="w-3.5 h-3.5" />
                Space
              </button>
              <button
                type="button"
                onClick={handleBackspaceChar}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md bg-white hover:bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700"
              >
                <Delete className="w-3.5 h-3.5" />
                Del
              </button>
              <button
                type="button"
                onClick={handleUndo}
                disabled={historyStack.length === 0}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md bg-white hover:bg-slate-50 disabled:opacity-40 border border-slate-200 text-xs font-medium text-slate-700"
              >
                <Undo2 className="w-3.5 h-3.5" />
                Undo
              </button>
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-300 text-xs font-medium text-slate-700 hover:text-rose-700"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
            </div>

            <div className="pt-4 border-t border-slate-200 space-y-3 mt-auto">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold flex items-center gap-2">
                  {speech.hasOfflineVoice ? (
                    <Volume2 className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-amber-600" />
                  )}
                  Offline Speech
                </span>
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSpeak}
                    onChange={(e) => setAutoSpeak(e.target.checked)}
                    className="rounded-sm border-slate-300 text-sky-600"
                  />
                  Auto-speak words
                </label>
              </div>

              {!speech.supported || speech.voices.length === 0 ? (
                <div className="rounded-md bg-amber-50 border border-amber-200 p-2.5 text-xs text-amber-800">
                  {!speech.supported
                    ? 'Web SpeechSynthesis API is unavailable in this browser.'
                    : 'No system voices detected. Install an OS speech pack for offline audio.'}
                </div>
              ) : null}

              {speech.error && (
                <div className="rounded-md bg-rose-50 border border-rose-200 p-2.5 text-xs text-rose-800">
                  {speech.error}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!composedText.trim() || !speech.supported}
                  onClick={() => speech.speak(composedText, true)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-semibold text-xs transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  Speak
                </button>

                {speech.speaking && !speech.paused && (
                  <button
                    type="button"
                    onClick={speech.pause}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-white hover:bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    Pause
                  </button>
                )}

                {speech.speaking && speech.paused && (
                  <button
                    type="button"
                    onClick={speech.resume}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-sky-50 border border-sky-300 text-xs font-medium text-sky-700"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Resume
                  </button>
                )}

                {speech.speaking && (
                  <button
                    type="button"
                    onClick={speech.stop}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-rose-50 border border-rose-300 text-xs font-medium text-rose-700"
                  >
                    <Square className="w-3.5 h-3.5" />
                    Stop
                  </button>
                )}

                <button
                  type="button"
                  disabled={!speech.lastSpokenText}
                  onClick={speech.repeat}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-white hover:bg-slate-50 disabled:opacity-40 border border-slate-200 text-xs font-medium text-slate-700"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Repeat
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

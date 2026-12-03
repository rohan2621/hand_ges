import React from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Camera,
  CheckCircle2,
  Cpu,
  HardDrive,
  MessageSquareText,
  ShieldCheck,
  WifiOff,
  AlertTriangle,
} from 'lucide-react';
import type { NavTab, SystemStatus } from '../types';

interface DashboardViewProps {
  status: SystemStatus | null;
  cameraPermission: 'unknown' | 'granted' | 'denied';
  hasOfflineVoice: boolean;
  browserOnline: boolean;
  onNavigate: (tab: NavTab) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  status,
  cameraPermission,
  hasOfflineVoice,
  browserOnline,
  onNavigate,
}) => {
  const models = status?.models || [];
  const loadedCount = models.filter((m) => m.available).length;
  const mpReady =
    status?.mediapipe.hand_landmarker &&
    status?.mediapipe.pose_landmarker &&
    status?.mediapipe.face_landmarker;

  return (
    <div className="space-y-5">
      <header className="bg-white border border-slate-200 rounded-md p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-sm">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-sky-600 font-semibold">
            System Overview
          </div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 mt-0.5">
            Offline ASL Communication Workspace
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Local MediaPipe landmark extraction, ONNX Runtime inference, Web SpeechSynthesis, and verified WLASL dictionary.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('recognize')}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-sky-600 hover:bg-sky-700 text-white font-semibold text-sm transition-colors shrink-0 shadow-sm"
        >
          <Camera className="w-4 h-4" />
          Open Sign Recognition
        </button>
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-md bg-white border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
              Offline Status
            </span>
            <WifiOff className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2.5 text-lg font-semibold text-emerald-700">100% Local</div>
          <p className="text-xs text-slate-500 mt-1">
            {browserOnline ? 'Zero external API calls' : 'Internet disconnected • Active'}
          </p>
        </div>

        <div className="rounded-md bg-white border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
              AI Models (ONNX + MP)
            </span>
            <Cpu className="w-4 h-4 text-sky-600" />
          </div>
          <div className="mt-2.5 text-lg font-semibold text-slate-900">
            {loadedCount}/{models.length || 3} Loaded
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {mpReady ? 'Hand, Pose & Face Landmarkers OK' : 'Checking MediaPipe tasks...'}
          </p>
        </div>

        <div className="rounded-md bg-white border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
              Camera &amp; Voice
            </span>
            <Camera className="w-4 h-4 text-sky-600" />
          </div>
          <div className="mt-2.5 text-lg font-semibold text-slate-900 capitalize">
            {cameraPermission === 'unknown' ? 'Ready' : cameraPermission}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {hasOfflineVoice ? 'Local OS voice ready' : 'Check Settings for OS voices'}
          </p>
        </div>

        <div className="rounded-md bg-white border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
              Sign Dictionary
            </span>
            <HardDrive className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2.5 text-lg font-semibold text-slate-900">
            {status?.dictionary_count ?? 0} Words + {status?.alphabet_count ?? 26} A–Z
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Verified WLASL clips &amp; Wikimedia SVGs
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('recognize')}
          className="group text-left rounded-md bg-white hover:bg-slate-50 border border-slate-200 hover:border-sky-400 p-5 transition-colors shadow-sm"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="w-9 h-9 rounded-md bg-sky-50 border border-sky-200 text-sky-600 flex items-center justify-center">
              <Camera className="w-4 h-4" />
            </div>
            <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-sky-600" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900">Sign-to-Text &amp; Speech</h3>
          <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
            Real-time webcam landmark tracking for static ASL letters (A–Z) and dynamic signs with local speech synthesis.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('text-to-sign')}
          className="group text-left rounded-md bg-white hover:bg-slate-50 border border-slate-200 hover:border-emerald-400 p-5 transition-colors shadow-sm"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="w-9 h-9 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center">
              <MessageSquareText className="w-4 h-4" />
            </div>
            <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-600" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900">Text-to-ASL Sign</h3>
          <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
            Convert English messages into sequential verified WLASL sign clips with explicit fingerspelling fallback.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('dictionary')}
          className="group text-left rounded-md bg-white hover:bg-slate-50 border border-slate-200 hover:border-indigo-400 p-5 transition-colors shadow-sm"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="w-9 h-9 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </div>
            <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-600" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900">Verified Sign Dictionary</h3>
          <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
            Search all 40 local WLASL word videos and 26 manual alphabet diagrams with source attribution.
          </p>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-md bg-white border border-slate-200 overflow-hidden shadow-sm">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-sky-600" />
            <h3 className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
              Local Model Registry
            </h3>
          </div>
          <div className="divide-y divide-slate-200">
            {models.map((m) => (
              <div key={m.id} className="p-4 flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-slate-900">{m.name}</span>
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded-sm bg-slate-100 border border-slate-200 text-slate-600">
                      {m.type}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1 font-mono">
                    {m.num_classes} classes • {m.license} • {JSON.stringify(m.input_shape)}
                  </p>
                  {m.error && <p className="text-xs text-rose-600 mt-1">{m.error}</p>}
                </div>
                {m.available ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-md bg-white border border-slate-200 overflow-hidden shadow-sm">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
            <h3 className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
              Recent Recognized Signs
            </h3>
          </div>
          {status?.recent_signs && status.recent_signs.length > 0 ? (
            <div className="divide-y divide-slate-200 max-h-64 overflow-y-auto">
              {status.recent_signs.map((item, idx) => (
                <div
                  key={`${item.timestamp}-${idx}`}
                  className="px-4 py-2.5 flex items-center justify-between"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="text-sm font-semibold text-sky-700">{item.sign}</span>
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded-sm bg-slate-100 border border-slate-200 text-slate-600">
                      {item.type}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 font-mono flex items-center gap-3">
                    <span>{(item.confidence * 100).toFixed(0)}%</span>
                    <span>{item.timestamp}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-8 text-center text-xs text-slate-500">
              No confirmed signs recorded yet. Launch <strong>Sign Recognition</strong> to start.
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

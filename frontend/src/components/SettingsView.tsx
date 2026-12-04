import React, { useState } from 'react';
import { Camera, Cpu, RefreshCw, Sliders, Smartphone, Volume2 } from 'lucide-react';
import type { SpeechState } from '../hooks/useSpeech';
import type { CameraSourceMode, EngineSettings, ModelInfo, RecognitionMode } from '../types';

interface SettingsViewProps {
  settings: EngineSettings;
  models: ModelInfo[];
  cameras: MediaDeviceInfo[];
  selectedCameraId: string;
  cameraSourceMode: CameraSourceMode;
  onSelectCamera: (id: string) => void;
  onRefreshCameras: (requestPermission?: boolean) => Promise<void>;
  onOpenUsbPhoneModal: () => void;
  onSaveSettings: (patch: Partial<EngineSettings>) => Promise<void>;
  speech: SpeechState;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  models,
  cameras,
  selectedCameraId,
  cameraSourceMode,
  onSelectCamera,
  onRefreshCameras,
  onOpenUsbPhoneModal,
  onSaveSettings,
  speech,
}) => {
  const [saving, setSaving] = useState(false);

  const staticModels = models.filter((m) => m.type === 'static');
  const dynamicModels = models.filter((m) => m.type === 'dynamic');

  const updateField = async (patch: Partial<EngineSettings>) => {
    setSaving(true);
    try {
      await onSaveSettings(patch);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <header className="bg-white border border-slate-200 rounded-md p-5 flex items-center justify-between shadow-sm">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-sky-600 font-semibold">
            Configuration
          </div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 mt-0.5">
            System &amp; Recognition Settings
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Configure webcam device, confidence thresholds, offline voices, and active ONNX checkpoints.
          </p>
        </div>
        {saving && (
          <span className="text-xs font-mono px-2.5 py-1 rounded-sm bg-sky-50 text-sky-700 border border-sky-200">
            SAVING
          </span>
        )}
      </header>

      <section className="rounded-md bg-white border border-slate-200 overflow-hidden shadow-sm">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <h3 className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold flex items-center gap-2">
            <Camera className="w-4 h-4 text-sky-600" />
            Camera Device
          </h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenUsbPhoneModal}
              className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-sm bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 font-medium"
            >
              <Smartphone className="w-3.5 h-3.5" />
              USB Phone Camera...
            </button>
            <button
              type="button"
              onClick={() => void onRefreshCameras(true)}
              className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-sm bg-white hover:bg-slate-100 border border-slate-200 text-slate-700"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Scan / Unlock Labels
            </button>
          </div>
        </div>
        <div className="p-4 space-y-2">
          <select
            value={cameraSourceMode === 'webcam' ? selectedCameraId : ''}
            onChange={(e) => onSelectCamera(e.target.value)}
            className="w-full rounded-md bg-slate-50 border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none"
          >
            <option value="">Default System Webcam</option>
            {cameras.map((cam, idx) => (
              <option key={cam.deviceId || idx} value={cam.deviceId}>
                {cam.label || `Camera ${idx + 1}`}
              </option>
            ))}
          </select>
          <p className="text-xs text-slate-500">
            {cameraSourceMode !== 'webcam'
              ? `Currently using ${cameraSourceMode === 'usb-phone' ? 'Android USB Phone Bridge' : 'USB Stream URL'}. Select a webcam above to switch back.`
              : 'Click "Scan / Unlock Labels" to reveal USB / Phone webcam names, or click "USB Phone Camera..." to connect an Android phone over USB.'}
          </p>
        </div>
      </section>

      <section className="rounded-md bg-white border border-slate-200 overflow-hidden shadow-sm">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
          <h3 className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold flex items-center gap-2">
            <Sliders className="w-4 h-4 text-sky-600" />
            Recognition &amp; Temporal Thresholds
          </h3>
        </div>
        <div className="p-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-slate-700 font-medium">Confidence Threshold</span>
                <span className="font-mono text-sky-700 font-semibold">
                  {Math.round(settings.confidence_threshold * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.3}
                max={0.95}
                step={0.05}
                value={settings.confidence_threshold}
                onChange={(e) =>
                  void updateField({ confidence_threshold: parseFloat(e.target.value) })
                }
                className="w-full accent-sky-600"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Lower values recognize softer handshapes; higher values reduce false positives.
              </p>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-slate-700 font-medium">Hold Confirmation Frames</span>
                <span className="font-mono text-sky-700 font-semibold">{settings.dwell_frames} frames</span>
              </div>
              <input
                type="range"
                min={2}
                max={15}
                step={1}
                value={settings.dwell_frames}
                onChange={(e) => void updateField({ dwell_frames: parseInt(e.target.value, 10) })}
                className="w-full accent-sky-600"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Consistent frames needed before auto-appending a sign.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-6 pt-2 border-t border-slate-200">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.letters_only}
                onChange={(e) => void updateField({ letters_only: e.target.checked })}
                className="rounded-sm border-slate-300 text-sky-600"
              />
              Letters A–Z Only (Exclude digits 0–9)
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.enable_pose}
                onChange={(e) => void updateField({ enable_pose: e.target.checked })}
                className="rounded-sm border-slate-300 text-sky-600"
              />
              Show Pose Landmarks (Shoulders)
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.enable_face}
                onChange={(e) => void updateField({ enable_face: e.target.checked })}
                className="rounded-sm border-slate-300 text-sky-600"
              />
              Show Face Landmarks
            </label>
          </div>
        </div>
      </section>

      <section className="rounded-md bg-white border border-slate-200 overflow-hidden shadow-sm">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
          <h3 className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-emerald-600" />
            Offline Speech Synthesis
          </h3>
        </div>
        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              System Voice ({speech.localVoices.length} offline voices)
            </label>
            <select
              value={speech.selectedVoiceURI}
              onChange={(e) => speech.setSelectedVoiceURI(e.target.value)}
              disabled={speech.voices.length === 0}
              className="w-full rounded-md bg-slate-50 border border-slate-200 px-3 py-2 text-sm text-slate-900"
            >
              {speech.voices.length === 0 && (
                <option value="">No local system voices available</option>
              )}
              {speech.voices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang}) {v.localService ? '[Offline]' : '[System]'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-slate-700 font-medium">Speech Rate</span>
              <span className="font-mono text-emerald-700 font-semibold">{speech.rate.toFixed(2)}x</span>
            </div>
            <input
              type="range"
              min={0.6}
              max={1.6}
              step={0.05}
              value={speech.rate}
              onChange={(e) => speech.setRate(parseFloat(e.target.value))}
              className="w-full accent-emerald-600 mt-2"
            />
          </div>
        </div>
      </section>

      <section className="rounded-md bg-white border border-slate-200 overflow-hidden shadow-sm">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
          <h3 className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold flex items-center gap-2">
            <Cpu className="w-4 h-4 text-sky-600" />
            Active ONNX Checkpoints
          </h3>
        </div>
        <div className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Recognition Mode
            </label>
            <select
              value={settings.mode}
              onChange={(e) => void updateField({ mode: e.target.value as RecognitionMode })}
              className="w-full rounded-md bg-slate-50 border border-slate-200 px-3 py-2 text-sm text-slate-900"
            >
              <option value="hybrid">Hybrid Auto (Static + Dynamic)</option>
              <option value="static">Static Only (A–Z / 0–9)</option>
              <option value="dynamic">Dynamic Only (25 Words)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Static Model
            </label>
            <select
              value={settings.static_model_id}
              onChange={(e) => void updateField({ static_model_id: e.target.value })}
              className="w-full rounded-md bg-slate-50 border border-slate-200 px-3 py-2 text-sm text-slate-900"
            >
              {staticModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.num_classes})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Dynamic Model
            </label>
            <select
              value={settings.dynamic_model_id}
              onChange={(e) => void updateField({ dynamic_model_id: e.target.value })}
              className="w-full rounded-md bg-slate-50 border border-slate-200 px-3 py-2 text-sm text-slate-900"
            >
              {dynamicModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.num_classes})
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>
    </div>
  );
};

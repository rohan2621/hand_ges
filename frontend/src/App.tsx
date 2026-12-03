import React, { useCallback, useEffect, useState } from 'react';
import { api } from './api/client';
import { AboutView } from './components/AboutView';
import { DashboardView } from './components/DashboardView';
import { DictionaryView } from './components/DictionaryView';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { SignRecognitionView } from './components/SignRecognitionView';
import { TextToSignView } from './components/TextToSignView';
import { useSpeech } from './hooks/useSpeech';
import type { EngineSettings, NavTab, RecognitionMode, SystemStatus } from './types';

const DEFAULT_SETTINGS: EngineSettings = {
  mode: 'hybrid',
  confidence_threshold: 0.55,
  dwell_frames: 10,
  cooldown_seconds: 2.0,
  ema_alpha: 0.35,
  enable_pose: false,
  enable_face: false,
  letters_only: true,
  auto_confirm: true,
  static_model_id: 'static_asl_multids',
  dynamic_model_id: 'dynamic_asl_bigru',
};

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [settings, setSettings] = useState<EngineSettings>(DEFAULT_SETTINGS);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [cameraPermission, setCameraPermission] = useState<'unknown' | 'granted' | 'denied'>('unknown');
  const [browserOnline, setBrowserOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : false,
  );
  const [backendError, setBackendError] = useState<string | null>(null);

  const speech = useSpeech();

  const refreshStatus = useCallback(async () => {
    try {
      const s = await api.getStatus();
      setStatus(s);
      setSettings(s.settings);
      setBackendError(null);
    } catch (err) {
      setBackendError(
        err instanceof Error
          ? `Backend unavailable: ${err.message}`
          : 'Unable to reach local FastAPI backend.',
      );
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const handleSaveSettings = async (patch: Partial<EngineSettings>) => {
    const updated = await api.updateSettings(patch);
    setSettings(updated);
    void refreshStatus();
  };

  const handleUpdateMode = (mode: RecognitionMode) => {
    void handleSaveSettings({ mode });
  };

  const offlineReady = Boolean(
    status &&
      status.mediapipe.hand_landmarker &&
      status.models.some((m) => m.available),
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 text-slate-900">
      <Sidebar
        activeTab={activeTab}
        onSelect={setActiveTab}
        offlineReady={offlineReady}
        browserOnline={browserOnline}
      />

      <main className="flex-1 min-w-0 p-4 sm:p-6 overflow-y-auto">
        {backendError && (
          <div className="mb-5 rounded-md bg-rose-50 border border-rose-200 p-4 text-sm text-rose-800 flex items-center justify-between gap-4">
            <span>{backendError}</span>
            <button
              type="button"
              onClick={() => void refreshStatus()}
              className="px-3 py-1.5 rounded-md bg-white hover:bg-rose-100 border border-rose-200 text-xs font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {activeTab === 'dashboard' && (
          <DashboardView
            status={status}
            cameraPermission={cameraPermission}
            hasOfflineVoice={speech.hasOfflineVoice}
            browserOnline={browserOnline}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'recognize' && (
          <SignRecognitionView
            settings={settings}
            selectedCameraId={selectedCameraId}
            speech={speech}
            onUpdateMode={handleUpdateMode}
            onSaveSettings={handleSaveSettings}
            onCameraPermissionChange={setCameraPermission}
            onSignConfirmedGlobal={() => void refreshStatus()}
          />
        )}

        {activeTab === 'text-to-sign' && <TextToSignView />}

        {activeTab === 'dictionary' && <DictionaryView />}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            models={status?.models || []}
            selectedCameraId={selectedCameraId}
            onSelectCamera={setSelectedCameraId}
            onSaveSettings={handleSaveSettings}
            speech={speech}
          />
        )}

        {activeTab === 'about' && <AboutView status={status} />}
      </main>
    </div>
  );
};

export default App;

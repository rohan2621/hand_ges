import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Cable,
  Camera,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  Smartphone,
  Usb,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type { CameraSourceMode, UsbPhoneStatus } from '../types';

interface UsbPhoneModalProps {
  open: boolean;
  onClose: () => void;
  cameras: MediaDeviceInfo[];
  selectedCameraId: string;
  usbStreamUrl: string;
  onRefreshCameras: (requestPermission?: boolean) => Promise<void>;
  onUseBrowserCamera: (deviceId: string) => void;
  onUseUsbPhoneBridge: () => void;
  onUseUsbStream: (sourceUrl: string) => void;
  activeSourceMode: CameraSourceMode;
}

type ModalTab = 'adb' | 'uvc' | 'stream';

export const UsbPhoneModal: React.FC<UsbPhoneModalProps> = ({
  open,
  onClose,
  cameras,
  selectedCameraId,
  usbStreamUrl,
  onRefreshCameras,
  onUseBrowserCamera,
  onUseUsbPhoneBridge,
  onUseUsbStream,
}) => {
  const [tab, setTab] = useState<ModalTab>('adb');
  const [status, setStatus] = useState<UsbPhoneStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [selectedSerial, setSelectedSerial] = useState('');
  const [streamInput, setStreamInput] = useState(usbStreamUrl || 'http://127.0.0.1:4747/video');

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const s = await api.getUsbPhoneStatus();
      setStatus(s);
      if (!selectedSerial && s.devices.length > 0) {
        const readyDev = s.devices.find((d) => d.ready) || s.devices[0];
        setSelectedSerial(readyDev.serial);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to query USB phone status.');
    } finally {
      setLoading(false);
    }
  }, [selectedSerial]);

  useEffect(() => {
    if (open) {
      void fetchStatus();
      setInfoMsg(null);
      setError(null);
    }
  }, [open, fetchStatus]);

  if (!open) return null;

  const currentPort = Number(window.location.port) || (window.location.protocol === 'https:' ? 443 : 80);
  const phoneUrlPreview = `http://127.0.0.1:${currentPort}/phone-camera`;

  const handleConnectAdbPhone = async () => {
    setActionBusy(true);
    setError(null);
    setInfoMsg(null);
    try {
      const res = await api.connectAdbPhoneCamera(currentPort, selectedSerial || undefined, true);
      setInfoMsg(
        res.browser_launched
          ? `USB bridge ready on ${res.model}. Tap "Start Phone Camera" on your phone screen.`
          : `USB bridge ready on ${res.model}. Open ${res.phone_url} in your phone browser.`,
      );
      onUseUsbPhoneBridge();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect USB phone camera.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSetupPreset = async (preset: 'droidcam' | 'ipwebcam') => {
    setActionBusy(true);
    setError(null);
    setInfoMsg(null);
    try {
      const res = await api.forwardAdbApp(preset, selectedSerial || undefined);
      setStreamInput(res.stream_url);
      setInfoMsg(
        `Forwarded ${res.name} over USB on ${res.model}. Make sure the app is running on your phone, then click Start USB Stream.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to forward USB app port.');
    } finally {
      setActionBusy(false);
    }
  };

  const isLikelyPhoneCamera = (label: string) =>
    /android|phone|droidcam|iriun|camo|epoc|usb|pixel|samsung|xiaomi|oneplus|oppo|vivo/i.test(label);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-lg shadow-xl max-w-2xl w-full overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-sky-600 text-white flex items-center justify-center">
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Open Camera from USB-Connected Phone
              </h3>
              <p className="text-xs text-slate-500">
                Use your Android/iOS phone as a local ASL recognition camera over USB
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-200/70"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-3 border-b border-slate-200 flex gap-2 bg-white">
          <button
            type="button"
            onClick={() => setTab('adb')}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
              tab === 'adb'
                ? 'border-sky-600 text-sky-700 font-semibold'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            1. Android USB Bridge (No App)
          </button>
          <button
            type="button"
            onClick={() => setTab('uvc')}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
              tab === 'uvc'
                ? 'border-sky-600 text-sky-700 font-semibold'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            2. USB Webcam Mode
          </button>
          <button
            type="button"
            onClick={() => setTab('stream')}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
              tab === 'stream'
                ? 'border-sky-600 text-sky-700 font-semibold'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            3. DroidCam / IP Stream
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {error && (
            <div className="rounded-md bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {!error && status?.error && (
            <div className="rounded-md bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>ADB notice: {status.error}</span>
            </div>
          )}

          {infoMsg && (
            <div className="rounded-md bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          {tab === 'adb' && (
            <div className="space-y-4">
              <div className="rounded-md bg-sky-50 border border-sky-200 p-3.5 text-xs text-sky-900 space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <Usb className="w-4 h-4 text-sky-600" />
                  How Android USB Bridge Works (100% Offline)
                </div>
                <p>
                  Connect your Android phone with a USB cable and enable <strong>USB Debugging</strong> in Developer Options. ASL Bridge forwards port <code>{currentPort}</code> over USB and opens the built-in mobile camera page directly in your phone&apos;s browser.
                </p>
              </div>

              <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
                    Detected USB Devices ({status?.devices.length ?? 0})
                  </span>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void fetchStatus()}
                    className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded bg-white hover:bg-slate-100 border border-slate-200 text-slate-700"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                    Refresh USB
                  </button>
                </div>

                {!status?.adb_available ? (
                  <p className="text-xs text-amber-700">
                    ADB was not detected on PATH. Use Tab 2 (USB Webcam Mode) or Tab 3 (Stream URL).
                  </p>
                ) : status.devices.length === 0 ? (
                  <p className="text-xs text-slate-600">
                    No USB Android device detected yet. Plug in your phone, unlock it, and enable <strong>USB Debugging</strong>, then click <strong>Refresh USB</strong>.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {status.devices.map((dev) => (
                      <label
                        key={dev.serial}
                        className={`flex items-center justify-between p-2.5 rounded-md border cursor-pointer ${
                          selectedSerial === dev.serial
                            ? 'bg-sky-50 border-sky-300'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="radio"
                            name="adb-device"
                            checked={selectedSerial === dev.serial}
                            onChange={() => setSelectedSerial(dev.serial)}
                            className="text-sky-600"
                          />
                          <div>
                            <div className="text-xs font-semibold text-slate-900">{dev.model}</div>
                            <div className="text-[11px] font-mono text-slate-500">{dev.serial}</div>
                          </div>
                        </div>
                        <span
                          className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded border ${
                            dev.ready
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}
                        >
                          {dev.ready ? 'READY' : dev.state}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="text-[11px] text-slate-500 font-mono">
                  Phone URL: <span>{phoneUrlPreview}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onUseUsbPhoneBridge();
                      onClose();
                    }}
                    className="px-3 py-2 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                  >
                    Listen Only
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy || !status?.devices.some((d) => d.ready)}
                    onClick={() => void handleConnectAdbPhone()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white text-xs font-semibold shadow-sm"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {actionBusy ? 'Connecting...' : 'Connect & Open on Phone'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'uvc' && (
            <div className="space-y-4">
              <div className="rounded-md bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-700 space-y-1">
                <p>
                  <strong>Android 14+ Webcam Mode / Phone Link / DroidCam Client / Iriun:</strong>
                </p>
                <p>
                  Plug in your phone, tap the USB notification on Android and select <strong>Webcam</strong> (or open Phone Link / DroidCam PC client), then click <strong>Scan USB Cameras</strong> below.
                </p>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
                  Browser Video Devices ({cameras.length})
                </span>
                <button
                  type="button"
                  onClick={() => void onRefreshCameras(true)}
                  className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 font-medium"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Scan USB Cameras
                </button>
              </div>

              <div className="space-y-2">
                {cameras.length === 0 ? (
                  <div className="p-4 rounded-md border border-dashed border-slate-300 text-center text-xs text-slate-500">
                    No cameras listed yet. Click <strong>Scan USB Cameras</strong> to unlock device names.
                  </div>
                ) : (
                  cameras.map((cam, idx) => {
                    const label = cam.label || `Camera ${idx + 1}`;
                    const phoneBadge = isLikelyPhoneCamera(label);
                    const isSelected = selectedCameraId === cam.deviceId;
                    return (
                      <div
                        key={cam.deviceId || idx}
                        className={`flex items-center justify-between p-3 rounded-md border ${
                          isSelected ? 'bg-sky-50 border-sky-300' : 'bg-white border-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Camera className="w-4 h-4 text-sky-600 shrink-0" />
                          <span className="text-xs font-medium text-slate-900 truncate">{label}</span>
                          {phoneBadge && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                              USB / PHONE
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onUseBrowserCamera(cam.deviceId);
                            onClose();
                          }}
                          className="px-3 py-1.5 rounded-md bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold shrink-0"
                        >
                          Use Camera
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {tab === 'stream' && (
            <div className="space-y-4">
              <div className="rounded-md bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-700 space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <Cable className="w-4 h-4 text-sky-600" />
                  DroidCam, IP Webcam, or USB Tethering Stream
                </div>
                <p>
                  Enter a local/USB-tethered stream URL (e.g. <code>http://127.0.0.1:4747/video</code> or <code>http://192.168.x.x:8080/video</code>) or use ADB one-click forwarding if your Android phone is plugged in via USB.
                </p>
              </div>

              {status?.devices.some((d) => d.ready) && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleSetupPreset('droidcam')}
                    className="px-3 py-1.5 rounded-md bg-white hover:bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700"
                  >
                    Forward DroidCam USB (:4747)
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleSetupPreset('ipwebcam')}
                    className="px-3 py-1.5 rounded-md bg-white hover:bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700"
                  >
                    Forward IP Webcam USB (:8080)
                  </button>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Local Stream URL or Camera Index
                </label>
                <input
                  type="text"
                  value={streamInput}
                  onChange={(e) => setStreamInput(e.target.value)}
                  placeholder="http://127.0.0.1:4747/video"
                  className="w-full rounded-md bg-slate-50 border border-slate-200 px-3 py-2 text-sm font-mono text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!streamInput.trim()}
                  onClick={() => {
                    onUseUsbStream(streamInput.trim());
                    onClose();
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white text-xs font-semibold"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Start USB Stream
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export type NavTab =
  | 'dashboard'
  | 'recognize'
  | 'text-to-sign'
  | 'dictionary'
  | 'settings'
  | 'about';

export type RecognitionMode = 'hybrid' | 'static' | 'dynamic';

export interface LandmarkPoint {
  x: number;
  y: number;
  index?: number;
}

export interface HandLandmarks {
  handedness: string;
  landmarks: LandmarkPoint[];
}

export interface FrameLandmarks {
  hands: HandLandmarks[];
  pose: LandmarkPoint[];
  face: LandmarkPoint[];
}

export interface TopPrediction {
  label: string;
  confidence: number;
}

export interface PredictionPayload {
  type?: string;
  status: 'no_hand' | 'unknown' | 'recognized';
  label: string | null;
  display_label: string;
  confidence: number;
  source_type: 'static' | 'dynamic' | null;
  top_predictions: TopPrediction[];
  stability_progress: number;
  confirmed: boolean;
  confirmed_sign: string | null;
  motion_energy: number;
  num_hands: number;
  sequence_fill: number;
  sequence_target: number;
  latency_ms: number;
  landmarks: FrameLandmarks;
}

export interface ModelInfo {
  id: string;
  name: string;
  type: 'static' | 'dynamic';
  framework: string;
  repository: string;
  license: string;
  input_shape: number[];
  num_classes: number;
  classes_preview: string[];
  available: boolean;
  error: string | null;
  notes: string;
}

export interface EngineSettings {
  mode: RecognitionMode;
  confidence_threshold: number;
  dwell_frames: number;
  cooldown_seconds: number;
  ema_alpha: number;
  enable_pose: boolean;
  enable_face: boolean;
  letters_only: boolean;
  auto_confirm: boolean;
  static_model_id: string;
  dynamic_model_id: string;
}

export interface RecentSign {
  sign: string;
  confidence: number;
  type: string;
  timestamp: string;
}

export interface SystemStatus {
  offline_mode: boolean;
  external_apis: boolean;
  mediapipe: {
    hand_landmarker: boolean;
    pose_landmarker: boolean;
    face_landmarker: boolean;
    errors: Record<string, string>;
  };
  mediapipe_files: Array<{
    name: string;
    file: string;
    license: string;
    source: string;
    available: boolean;
    size_bytes: number;
  }>;
  models: ModelInfo[];
  settings: EngineSettings;
  recent_signs: RecentSign[];
  dictionary_count: number;
  alphabet_count: number;
}

export interface DictionarySign {
  word: string;
  gloss: string;
  video_file: string;
  source_dataset: string;
  source_video_id: string;
  license: string;
  size_bytes: number;
  available: boolean;
  media_url: string;
}

export interface AlphabetEntry {
  letter: string;
  file: string;
  source: string;
  license: string;
  available: boolean;
  media_url: string;
}

export interface TranslatedToken {
  token: string;
  matched_gloss: string;
  match_type: 'VERIFIED_SIGN' | 'FINGERSPELL' | 'UNSUPPORTED';
  supported: boolean;
  note?: string;
  media_url: string | null;
  source_dataset?: string;
  source_video_id?: string;
  license?: string;
  letters: AlphabetEntry[];
}

export interface TextToSignResponse {
  input_text: string;
  token_count: number;
  verified_sign_count: number;
  fingerspell_count: number;
  unsupported_count: number;
  disclaimer: string;
  sequence: TranslatedToken[];
}

export type CameraSourceMode = 'webcam' | 'usb-phone' | 'usb-stream';

export interface AdbDeviceInfo {
  serial: string;
  state: string;
  ready: boolean;
  model: string;
  product: string;
  transport_id: string;
}

export interface UsbPhoneStatus {
  adb_available: boolean;
  adb_path: string | null;
  devices: AdbDeviceInfo[];
  reverse_rules: string[];
  error: string | null;
  phone_relay: {
    publisher_connected: boolean;
    camera_label: string;
    connected_at: string | null;
    frames_received: number;
    watcher_count: number;
  };
  app_presets: Record<
    string,
    {
      name: string;
      port: number;
      stream_url: string;
    }
  >;
}

export interface AdbConnectResponse {
  ok: boolean;
  serial: string;
  model: string;
  port: number;
  phone_url: string;
  browser_launched: boolean;
  warning: string | null;
}

export interface AdbForwardResponse {
  ok: boolean;
  serial: string;
  model: string;
  preset: string;
  name: string;
  port: number;
  stream_url: string;
}

# ASL Bridge — Offline AI-Powered ASL Two-Way Communication System

An offline-first, CPU-friendly American Sign Language (ASL) recognition and two-way communication web application built with **React + Vite + Tailwind CSS**, **FastAPI**, **MediaPipe Tasks**, and **ONNX Runtime**.

Once installed and models are downloaded, **no internet connection, external API, cloud TTS, or remote database is required**.

---

## Key Capabilities

1. **ASL Sign-to-Text (Real-Time Webcam)**
   - Browser MediaDevices API webcam capture streamed over local WebSocket (`/api/ws/recognize`)
   - Real-time MediaPipe Tasks landmark extraction (`HandLandmarker` for 1–2 hands, `PoseLandmarker` for upper body, `FaceLandmarker` for facial keypoints) with live HTML5 `<canvas>` skeleton overlay
   - Wrist-centered, palm-scale feature normalization
   - **Static Recognition**: 36 ASL handshapes (`0–9`, `A–Z`)
   - **Dynamic Recognition**: 25 everyday word-level ASL signs (`HELLO`, `THANK YOU`, `WATER`, `HELP`, `YES`, `NO`, `PLEASE`, `SORRY`, etc.)
   - EMA temporal smoothing, configurable confidence threshold, explicit **Unknown / Low Confidence** state, hold-to-confirm dwell progress + manual **Accept Sign**, anti-repeat cooldown, and editable text composition with Undo / Backspace / Clear
2. **ASL Sign-to-Speech (Offline TTS)**
   - Uses browser `window.speechSynthesis` with locally installed OS voices (`localService: true`)
   - Play, Pause/Resume (where supported), Stop, Repeat, editable text before speaking, duplicate-speech prevention, and clear warning when an offline voice pack is unavailable
3. **Text-to-ASL Sign (Verified Local Dictionary)**
   - Tokenizes English messages and matches against `sign_dictionary/metadata.json`
   - Plays **40 verified WLASL `.mp4` sign clips** in sequence with Previous / Next / Replay / Play Sentence controls
   - Falls back explicitly to **26 verified Wikimedia Commons ASL manual alphabet handshapes (`A–Z`)** for unsupported words
   - Displays an explicit scope disclaimer noting that word-level gloss lookup + fingerspelling is not full ASL grammatical translation

---

## Offline Architecture

```text
WEBCAM (Browser MediaDevices API)
   │
   ▼
VIDEO FRAME CAPTURE (JPEG @ ~12 FPS over localhost WebSocket)
   │
   ▼
MEDIAPIPE LANDMARK EXTRACTION (HandLandmarker + PoseLandmarker + FaceLandmarker)
   │
   ▼
FEATURE NORMALIZATION (Wrist-centered, palm-scale normalized)
   │
   ▼
GESTURE CLASSIFICATION (ONNX Runtime CPU)
   ├── Static Model:  mlp_asl.onnx (float32[1, 63]  -> 36 classes)
   └── Dynamic Model: asl_model.onnx (float32[1, 30, 126] -> 25 classes)
   │
   ▼
TEMPORAL PREDICTION ENGINE (EMA smoothing + motion arbitration + confidence gate)
   │
   ▼
HOLD-TO-CONFIRM & COOLDOWN -> TEXT COMPOSITION & BROWSER SPEECHSYNTHESIS
```

---

## Pretrained Models, Sources & Licenses

All model checkpoints and dictionary assets are downloaded once during setup and stored locally in `model_weights/` and `sign_dictionary/`:

| Component | Source Repository | Format / File | Input -> Output | License |
|---|---|---|---|---|
| **Hand Landmarker** | Google MediaPipe Tasks | `model_weights/mediapipe/hand_landmarker.task` (7.82 MB) | RGB frame -> 21×3 landmarks (up to 2 hands) | Apache-2.0 |
| **Pose Landmarker Lite** | Google MediaPipe Tasks | `model_weights/mediapipe/pose_landmarker_lite.task` (5.78 MB) | RGB frame -> 33 body pose landmarks | Apache-2.0 |
| **Face Landmarker** | Google MediaPipe Tasks | `model_weights/mediapipe/face_landmarker.task` (3.76 MB) | RGB frame -> 478 facial landmarks | Apache-2.0 |
| **Static ASL MLP** | [`nocontextdoruk/asl-landmark-mlp`](https://huggingface.co/nocontextdoruk/asl-landmark-mlp) | `model_weights/static_mlp/mlp_asl.onnx` (0.22 MB) | `float32[1, 63]` -> 36 classes (`0–9`, `A–Z`) | CC-BY-NC-4.0 |
| **Dynamic ASL Conv1D-BiGRU** | [`thehackgamer/asl-sign-language-model`](https://huggingface.co/thehackgamer/asl-sign-language-model) | `model_weights/dynamic_bigru/asl_model.onnx` (0.64 MB) | `float32[1, 30, 126]` -> 25 ASL words | Open-source HF weights |
| **Sign Dictionary Videos** | [`Voxel51/WLASL`](https://huggingface.co/datasets/Voxel51/WLASL) + [`dxli94/WLASL`](https://github.com/dxli94/WLASL) | `sign_dictionary/videos/*.mp4` (40 clips) | Verified word-level ASL video clips | C-UDA (Academic/Research) |
| **Manual Alphabet SVGs** | Wikimedia Commons (`Category:ASL letters`) | `sign_dictionary/alphabet/A.svg`..`Z.svg` (26 files) | Fingerspelling handshape diagrams | Public Domain / CC-BY-SA |

> **Note on ASL Citizen & WLASL Large Checkpoints**:
> - [`microsoft/ASL-citizen-code`](https://github.com/microsoft/ASL-citizen-code/releases/tag/checkpoints_v1) provides PyTorch I3D/ST-GCN checkpoints (~2,731 classes) under Microsoft Research non-commercial terms.
> - [`sharonn18/tgcn-wlasl`](https://huggingface.co/sharonn18/tgcn-wlasl) provides OpenPose-55 TGCN checkpoints (`asl100`..`asl2000`). Empirical testing of `asl100` using MediaPipe keypoints yielded `0/16` top-1/top-5 accuracy due to OpenPose-vs-MediaPipe coordinate mismatches, so it was excluded in favor of MediaPipe-native ONNX models.
> - A lightweight custom landmark MLP-to-ONNX training script is included in `backend/training/train_custom_landmark.py`.

---

## Empirical Verification & Honest Limitations

- **Static Model (`static_asl_mlp`)**: Evaluated against 25 real ASL dataset images (`Marxulia/asl_sign_languages_alphabets_v03`), achieving **25/25 hand detections** and **22/25 (88%) top-1 accuracy**.
- **Dynamic Model (`dynamic_asl_bigru`)**: Evaluated against active-hand segments of 25 WLASL `.mp4` clips, achieving **2/25 top-1** and **5/25 top-5** accuracy (`3/10` on evenly sampled 10-clip subset), consistent with the upstream model card's reported `top1_accuracy: 0.52` (`val_loss: 1.3958`). Best used at natural signing speed with clear two-hand visibility; low-confidence outputs are gated to `Unknown / Low Confidence`.
- **Text-to-ASL Dictionary**: Covers 40 verified WLASL words plus A–Z fingerspelling; not a full ASL grammatical translator.

---

## Project Structure

```text
asl-communication-system/
├── frontend/                  # React + Vite + TypeScript + Tailwind CSS (bundled offline)
├── backend/
│   ├── api/                   # FastAPI routes & local dictionary service
│   ├── inference/             # Temporal smoothing engine & unified inference pipeline
│   ├── models/                # Swappable ONNX ModelRegistry
│   ├── preprocessing/         # MediaPipe Tasks wrapper & wrist/palm normalization
│   ├── training/              # Custom landmark classifier trainer -> ONNX
│   └── main.py                # FastAPI + static SPA + dictionary media server
├── model_weights/             # Local MediaPipe .task & ONNX checkpoints + manifest
├── sign_dictionary/           # Local metadata.json, 40 WLASL .mp4 clips, 26 alphabet SVGs
├── scripts/
│   ├── download_models.py     # Downloads all pretrained weights & verified dictionary assets
│   ├── verify_models.py       # Validates all local weights & dictionary files
│   └── install.bat            # Windows automated installer
├── tests/                     # Automated pytest suite
├── install.bat                # Root Windows installer (calls scripts/install.bat)
├── start.bat                  # Verifies local assets, starts server, opens browser
├── stop.bat                   # Stops local backend/frontend processes
├── requirements.txt           # Python dependencies
└── README.md
```

---

## Setup & Usage (Windows)

### Prerequisites
- Python 3.10+ (tested on Python 3.13.14)
- Node.js 18+ (tested on Node v26.13.1)
- Internet access **only during initial installation** to download packages, models, and dictionary videos.

### 1. Install & Download Offline Assets
Run from the `asl-communication-system/` directory:
```bat
install.bat
```
This creates `.venv`, installs Python & npm dependencies, builds `frontend/dist`, downloads all models and verified dictionary files, and runs `scripts\verify_models.py`.

### 2. Launch Offline
```bat
start.bat
```
This verifies local models, starts the FastAPI server at `http://127.0.0.1:8000`, and automatically opens the application in your default browser. Disconnect from the internet at any time—every feature continues working locally.

### 3. Stop Server
```bat
stop.bat
```

### 4. Run Automated Tests
```bat
.venv\Scripts\python.exe -m pytest -v
```

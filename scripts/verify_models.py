"""
Offline Model & Dictionary Verification Script
Verifies all local MediaPipe tasks, ONNX checkpoints, and dictionary assets exist and load cleanly.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort

ROOT_DIR = Path(__file__).resolve().parent.parent
MODELS_DIR = ROOT_DIR / "model_weights"
DICT_DIR = ROOT_DIR / "sign_dictionary"


def verify_mediapipe_files() -> None:
    required = [
        MODELS_DIR / "mediapipe" / "hand_landmarker.task",
        MODELS_DIR / "mediapipe" / "pose_landmarker_lite.task",
        MODELS_DIR / "mediapipe" / "face_landmarker.task",
    ]
    for path in required:
        if not path.exists() or path.stat().st_size < 100_000:
            raise FileNotFoundError(f"Missing or invalid MediaPipe task file: {path}")
        print(f"[OK] MediaPipe model: {path.name} ({path.stat().st_size / 1e6:.2f} MB)")


def verify_onnx_models() -> None:
    # 0. Multi-Dataset Canonicalized Static ResMLP (if present)
    multids_onnx = MODELS_DIR / "static_multids" / "static_asl_multids.onnx"
    multids_classes = MODELS_DIR / "static_multids" / "classes.json"
    if multids_onnx.exists() and multids_classes.exists():
        mclasses = json.loads(multids_classes.read_text(encoding="utf-8"))
        sess_m = ort.InferenceSession(str(multids_onnx), providers=["CPUExecutionProvider"])
        out_m = sess_m.run(None, {sess_m.get_inputs()[0].name: np.zeros((1, 63), dtype=np.float32)})[0]
        assert out_m.shape == (1, len(mclasses)), f"Unexpected multids output shape {out_m.shape}"
        print(f"[OK] Multi-DS Static ONNX model: {multids_onnx.name} -> {len(mclasses)} classes, shape={out_m.shape}")

    # 1. Static MLP
    static_onnx = MODELS_DIR / "static_mlp" / "mlp_asl.onnx"
    static_classes = MODELS_DIR / "static_mlp" / "mlp_classes.json"
    if not static_onnx.exists() or not static_classes.exists():
        raise FileNotFoundError("Missing static MLP ONNX or classes file.")
    classes = json.loads(static_classes.read_text(encoding="utf-8"))
    sess = ort.InferenceSession(str(static_onnx), providers=["CPUExecutionProvider"])
    in_name = sess.get_inputs()[0].name
    out = sess.run(None, {in_name: np.zeros((1, 63), dtype=np.float32)})[0]
    assert out.shape == (1, len(classes)), f"Unexpected static output shape {out.shape}"
    print(f"[OK] Static ONNX model: {static_onnx.name} -> {len(classes)} classes, shape={out.shape}")

    # 2. Dynamic Conv1D-BiGRU
    dyn_onnx = MODELS_DIR / "dynamic_bigru" / "asl_model.onnx"
    dyn_labels = MODELS_DIR / "dynamic_bigru" / "label_map.json"
    if not dyn_onnx.exists() or not dyn_labels.exists():
        raise FileNotFoundError("Missing dynamic BiGRU ONNX or label_map file.")
    lbl = json.loads(dyn_labels.read_text(encoding="utf-8"))
    sess_dyn = ort.InferenceSession(str(dyn_onnx), providers=["CPUExecutionProvider"])
    in_dyn = sess_dyn.get_inputs()[0].name
    out_dyn = sess_dyn.run(None, {in_dyn: np.zeros((1, 30, 126), dtype=np.float32)})[0]
    assert out_dyn.shape == (1, lbl["num_classes"]), f"Unexpected dynamic output shape {out_dyn.shape}"
    print(f"[OK] Dynamic ONNX model: {dyn_onnx.name} -> {lbl['num_classes']} classes, shape={out_dyn.shape}")


def verify_dictionary() -> None:
    meta_path = DICT_DIR / "metadata.json"
    if not meta_path.exists():
        raise FileNotFoundError("Missing sign_dictionary/metadata.json")
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    signs = meta.get("signs", [])
    alpha = meta.get("alphabet", [])
    if len(signs) < 20:
        raise RuntimeError(f"Expected >=20 verified dictionary signs, found {len(signs)}")
    for s in signs:
        vp = DICT_DIR / "videos" / s["video_file"]
        if not vp.exists() or vp.stat().st_size < 5_000:
            raise FileNotFoundError(f"Missing sign video: {vp}")
    for a in alpha:
        ap = DICT_DIR / "alphabet" / a["file"]
        if not ap.exists() or ap.stat().st_size < 200:
            raise FileNotFoundError(f"Missing alphabet asset: {ap}")
    print(f"[OK] Verified local dictionary: {len(signs)} sign videos, {len(alpha)} alphabet SVGs.")


def main() -> int:
    try:
        verify_mediapipe_files()
        verify_onnx_models()
        verify_dictionary()
        print("Verification passed: all models and dictionary assets are ready for offline use.")
        return 0
    except Exception as exc:
        print(f"VERIFICATION FAILED: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

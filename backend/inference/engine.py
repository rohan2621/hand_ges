"""
Unified ASL Inference Engine.
Connects MediaPipe landmark extraction -> feature normalization -> Static & Dynamic ONNX models
-> TemporalPredictionEngine -> structured prediction payload.
"""

from __future__ import annotations

import time
from collections import deque
from typing import Any

import cv2
import numpy as np

from backend.config import DYNAMIC_SEQUENCE_LENGTH
from backend.inference.temporal import EngineSettings, TemporalPredictionEngine
from backend.models.registry import ModelRegistry
from backend.preprocessing.landmarks import MediaPipeLandmarkExtractor


class ASLInferenceEngine:
    def __init__(self, registry: ModelRegistry | None = None) -> None:
        self.registry = registry or ModelRegistry()
        self.extractor = MediaPipeLandmarkExtractor()
        self.settings = EngineSettings()
        self.temporal = TemporalPredictionEngine(self.settings)

        self.active_static_id = "static_asl_multids"
        self.active_dynamic_id = "dynamic_asl_bigru"

        self._seq_buffer: deque[np.ndarray] = deque(maxlen=DYNAMIC_SEQUENCE_LENGTH)
        self._active_seq_frames = 0
        self.recent_signs: deque[dict[str, Any]] = deque(maxlen=25)

    def reset_session(self) -> None:
        self._seq_buffer.clear()
        self._active_seq_frames = 0
        self.temporal.reset()

    def update_settings(self, payload: dict[str, Any]) -> dict[str, Any]:
        if "static_model_id" in payload and payload["static_model_id"]:
            self.active_static_id = str(payload["static_model_id"])
        if "dynamic_model_id" in payload and payload["dynamic_model_id"]:
            self.active_dynamic_id = str(payload["dynamic_model_id"])

        allowed = {
            k: payload[k]
            for k in (
                "mode",
                "confidence_threshold",
                "dwell_frames",
                "cooldown_seconds",
                "ema_alpha",
                "enable_pose",
                "enable_face",
                "letters_only",
                "auto_confirm",
            )
            if k in payload and payload[k] is not None
        }
        self.temporal.update_settings(**allowed)
        return self.get_settings()

    def get_settings(self) -> dict[str, Any]:
        return {
            "mode": self.settings.mode,
            "confidence_threshold": self.settings.confidence_threshold,
            "dwell_frames": self.settings.dwell_frames,
            "cooldown_seconds": self.settings.cooldown_seconds,
            "ema_alpha": self.settings.ema_alpha,
            "enable_pose": self.settings.enable_pose,
            "enable_face": self.settings.enable_face,
            "letters_only": self.settings.letters_only,
            "auto_confirm": self.settings.auto_confirm,
            "static_model_id": self.active_static_id,
            "dynamic_model_id": self.active_dynamic_id,
        }

    def process_jpeg_bytes(self, jpeg_bytes: bytes, timestamp_ms: int | None = None) -> dict[str, Any]:
        arr = np.frombuffer(jpeg_bytes, dtype=np.uint8)
        bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if bgr is None:
            raise ValueError("Unable to decode image frame.")
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        return self.process_rgb_frame(rgb, timestamp_ms=timestamp_ms)

    def process_rgb_frame(self, rgb_frame: np.ndarray, timestamp_ms: int | None = None) -> dict[str, Any]:
        t0 = time.perf_counter()
        ext = self.extractor.extract(
            rgb_frame,
            timestamp_ms=timestamp_ms,
            enable_pose=self.settings.enable_pose,
            enable_face=self.settings.enable_face,
        )

        has_hands = ext["has_hands"]
        if has_hands:
            self._seq_buffer.append(ext["dynamic_feature"])
            self._active_seq_frames = min(DYNAMIC_SEQUENCE_LENGTH, self._active_seq_frames + 1)
        else:
            # Pad zeros briefly when hand leaves, reset after 8 empty frames
            if self._active_seq_frames > 0:
                self._seq_buffer.append(np.zeros(126, dtype=np.float32))
                if sum(1 for f in list(self._seq_buffer)[-6:] if np.any(f)) == 0:
                    self._seq_buffer.clear()
                    self._active_seq_frames = 0

        static_probs = None
        static_classes = None
        static_model = self.registry.get_model(self.active_static_id) or self.registry.get_default_static()
        if (
            has_hands
            and ext["static_feature"] is not None
            and static_model is not None
            and static_model.available
            and self.settings.mode in ("static", "hybrid")
        ):
            tensor = ext["static_feature"].reshape(1, 63)
            static_probs = static_model.predict_probs(tensor)
            static_classes = static_model.classes
            if self.settings.letters_only and static_classes:
                mask = np.array([c.isalpha() for c in static_classes], dtype=np.float32)
                masked = static_probs * mask
                total_p = float(np.sum(masked))
                if total_p > 1e-8:
                    static_probs = masked / total_p

        dynamic_probs = None
        dynamic_classes = None
        dynamic_model = self.registry.get_model(self.active_dynamic_id) or self.registry.get_default_dynamic()
        if (
            has_hands
            and dynamic_model is not None
            and dynamic_model.available
            and self.settings.mode in ("dynamic", "hybrid")
            and len(self._seq_buffer) >= 12
        ):
            seq = np.array(self._seq_buffer, dtype=np.float32)
            if len(seq) < DYNAMIC_SEQUENCE_LENGTH:
                pad = np.repeat(seq[:1], DYNAMIC_SEQUENCE_LENGTH - len(seq), axis=0)
                seq = np.concatenate([pad, seq], axis=0)
            dynamic_probs = dynamic_model.predict_probs(seq.reshape(1, DYNAMIC_SEQUENCE_LENGTH, 126))
            dynamic_classes = dynamic_model.classes

        pred = self.temporal.step(
            has_hands=has_hands,
            wrist_points=ext["wrist_points"],
            static_probs=static_probs,
            static_classes=static_classes,
            dynamic_probs=dynamic_probs,
            dynamic_classes=dynamic_classes,
        )

        if pred["confirmed"] and pred["confirmed_sign"]:
            self.recent_signs.appendleft({
                "sign": pred["confirmed_sign"],
                "confidence": pred["confidence"],
                "type": pred["source_type"],
                "timestamp": time.strftime("%H:%M:%S"),
            })

        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return {
            **pred,
            "num_hands": ext["num_hands"],
            "sequence_fill": len(self._seq_buffer),
            "sequence_target": DYNAMIC_SEQUENCE_LENGTH,
            "latency_ms": latency_ms,
            "landmarks": ext["landmarks_ui"],
        }

    def close(self) -> None:
        self.extractor.close()

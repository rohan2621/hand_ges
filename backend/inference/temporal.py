"""
Temporal smoothing, motion-aware static/dynamic arbitration, confidence filtering,
unknown-sign gating, and dwell/cooldown confirmation engine.
"""

from __future__ import annotations

import time
from collections import deque
from dataclasses import dataclass
from typing import Any

import numpy as np

from backend.config import (
    DEFAULT_COOLDOWN_SECONDS,
    DEFAULT_CONFIDENCE_THRESHOLD,
    DEFAULT_DWELL_FRAMES,
    DEFAULT_EMA_ALPHA,
)


@dataclass
class EngineSettings:
    mode: str = "hybrid"  # "static" | "dynamic" | "hybrid"
    confidence_threshold: float = DEFAULT_CONFIDENCE_THRESHOLD
    dwell_frames: int = DEFAULT_DWELL_FRAMES
    cooldown_seconds: float = DEFAULT_COOLDOWN_SECONDS
    ema_alpha: float = DEFAULT_EMA_ALPHA
    enable_pose: bool = False
    enable_face: bool = False
    letters_only: bool = True
    auto_confirm: bool = True


class TemporalPredictionEngine:
    """Smooths raw per-frame / per-window probabilities and gates emission."""

    def __init__(self, settings: EngineSettings | None = None) -> None:
        self.settings = settings or EngineSettings()
        self._static_ema: np.ndarray | None = None
        self._dynamic_ema: np.ndarray | None = None

        self._candidate_label: str | None = None
        self._candidate_type: str | None = None
        self._streak_count: int = 0

        self._last_confirmed_label: str | None = None
        self._last_confirmed_at: float = 0.0
        self._no_hand_frames: int = 0
        self._recent_wrists: deque[np.ndarray] = deque(maxlen=8)

    def reset(self) -> None:
        self._static_ema = None
        self._dynamic_ema = None
        self._candidate_label = None
        self._candidate_type = None
        self._streak_count = 0
        self._last_confirmed_label = None
        self._last_confirmed_at = 0.0
        self._no_hand_frames = 0
        self._recent_wrists.clear()

    def update_settings(self, **kwargs: Any) -> None:
        for k, v in kwargs.items():
            if hasattr(self.settings, k) and v is not None:
                setattr(self.settings, k, v)
        if "mode" in kwargs:
            self._static_ema = None
            self._dynamic_ema = None
            self._candidate_label = None
            self._streak_count = 0

    def compute_motion_energy(self, wrist_points: list[tuple[float, float]]) -> float:
        """Compute normalized frame-to-frame wrist displacement."""
        if not wrist_points:
            return 0.0
        mean_wrist = np.mean(np.array(wrist_points, dtype=np.float32), axis=0)
        self._recent_wrists.append(mean_wrist)
        if len(self._recent_wrists) < 3:
            return 0.0
        diffs = [
            float(np.linalg.norm(self._recent_wrists[i] - self._recent_wrists[i - 1]))
            for i in range(1, len(self._recent_wrists))
        ]
        return float(np.mean(diffs))

    def step(
        self,
        has_hands: bool,
        wrist_points: list[tuple[float, float]],
        static_probs: np.ndarray | None,
        static_classes: list[str] | None,
        dynamic_probs: np.ndarray | None,
        dynamic_classes: list[str] | None,
        now: float | None = None,
    ) -> dict[str, Any]:
        ts = now if now is not None else time.monotonic()

        if not has_hands:
            self._no_hand_frames += 1
            if self._no_hand_frames >= 5:
                self._static_ema = None
                self._dynamic_ema = None
                self._candidate_label = None
                self._streak_count = 0
                self._recent_wrists.clear()
                if self._no_hand_frames >= 10:
                    self._last_confirmed_label = None
            return {
                "status": "no_hand",
                "label": None,
                "display_label": "No hand detected",
                "confidence": 0.0,
                "source_type": None,
                "top_predictions": [],
                "stability_progress": 0.0,
                "confirmed": False,
                "confirmed_sign": None,
                "motion_energy": 0.0,
            }

        self._no_hand_frames = 0
        motion_energy = self.compute_motion_energy(wrist_points)
        alpha = float(np.clip(self.settings.ema_alpha, 0.1, 0.95))

        s_best_label, s_best_conf, s_top = None, 0.0, []
        if static_probs is not None and static_classes:
            if self._static_ema is None or self._static_ema.shape != static_probs.shape:
                self._static_ema = static_probs.copy()
            else:
                self._static_ema = alpha * static_probs + (1.0 - alpha) * self._static_ema
            s_top, s_best_label, s_best_conf = self._top_k(self._static_ema, static_classes, k=3)

        d_best_label, d_best_conf, d_top = None, 0.0, []
        if dynamic_probs is not None and dynamic_classes:
            if self._dynamic_ema is None or self._dynamic_ema.shape != dynamic_probs.shape:
                self._dynamic_ema = dynamic_probs.copy()
            else:
                self._dynamic_ema = alpha * dynamic_probs + (1.0 - alpha) * self._dynamic_ema
            d_top, d_best_label, d_best_conf = self._top_k(self._dynamic_ema, dynamic_classes, k=3)

        mode = self.settings.mode
        chosen_label: str | None = None
        chosen_conf: float = 0.0
        chosen_type: str | None = None
        chosen_top: list[dict[str, Any]] = []

        threshold = float(self.settings.confidence_threshold)

        if mode == "static":
            chosen_label, chosen_conf, chosen_type, chosen_top = s_best_label, s_best_conf, "static", s_top
        elif mode == "dynamic":
            chosen_label, chosen_conf, chosen_type, chosen_top = d_best_label, d_best_conf, "dynamic", d_top
        else:
            # Smart hybrid arbitration: only switch to dynamic if dynamic actually clears
            # confidence threshold AND shows deliberate movement or clearly beats static.
            if (
                d_best_label is not None
                and d_best_conf >= threshold
                and (motion_energy > 0.032 or d_best_conf >= s_best_conf + 0.08)
            ):
                chosen_label, chosen_conf, chosen_type, chosen_top = d_best_label, d_best_conf, "dynamic", d_top
            elif s_best_label is not None:
                chosen_label, chosen_conf, chosen_type, chosen_top = s_best_label, s_best_conf, "static", s_top
            elif d_best_label is not None:
                chosen_label, chosen_conf, chosen_type, chosen_top = d_best_label, d_best_conf, "dynamic", d_top
        if chosen_label is None or chosen_conf < threshold:
            self._candidate_label = None
            self._streak_count = 0
            return {
                "status": "unknown",
                "label": None,
                "display_label": "Unknown / Low Confidence",
                "confidence": round(float(chosen_conf), 4),
                "source_type": chosen_type,
                "top_predictions": chosen_top,
                "stability_progress": 0.0,
                "confirmed": False,
                "confirmed_sign": None,
                "motion_energy": round(motion_energy, 5),
            }

        # Stability & confirmation logic:
        # Static signs only advance stability when the hand is held steady (avoiding transition spam)
        # and confidence is strong enough.
        is_moving_transition = chosen_type == "static" and motion_energy > 0.016
        strong_enough_to_confirm = chosen_conf >= max(threshold, 0.68)

        if not self.settings.auto_confirm or is_moving_transition or not strong_enough_to_confirm:
            if is_moving_transition:
                self._streak_count = 0
            progress = min(1.0, self._streak_count / max(2, int(self.settings.dwell_frames)))
            return {
                "status": "recognized",
                "label": chosen_label,
                "display_label": chosen_label,
                "confidence": round(float(chosen_conf), 4),
                "source_type": chosen_type,
                "top_predictions": chosen_top,
                "stability_progress": round(progress, 3),
                "confirmed": False,
                "confirmed_sign": None,
                "motion_energy": round(motion_energy, 5),
            }

        if chosen_label == self._candidate_label and chosen_type == self._candidate_type:
            self._streak_count += 1
        else:
            self._candidate_label = chosen_label
            self._candidate_type = chosen_type
            self._streak_count = 1

        required_dwell = max(2, int(self.settings.dwell_frames))
        if chosen_type == "dynamic":
            required_dwell = max(2, min(required_dwell, 4))
        progress = min(1.0, self._streak_count / required_dwell)

        confirmed = False
        confirmed_sign = None
        if self._streak_count >= required_dwell:
            in_cooldown = (
                self._last_confirmed_label == chosen_label
                and (ts - self._last_confirmed_at) < float(self.settings.cooldown_seconds)
            )
            if not in_cooldown:
                confirmed = True
                confirmed_sign = chosen_label
                self._last_confirmed_label = chosen_label
                self._last_confirmed_at = ts
                self._streak_count = 0

        return {
            "status": "recognized",
            "label": chosen_label,
            "display_label": chosen_label,
            "confidence": round(float(chosen_conf), 4),
            "source_type": chosen_type,
            "top_predictions": chosen_top,
            "stability_progress": round(progress, 3),
            "confirmed": confirmed,
            "confirmed_sign": confirmed_sign,
            "motion_energy": round(motion_energy, 5),
        }

    @staticmethod
    def _top_k(probs: np.ndarray, classes: list[str], k: int = 3) -> tuple[list[dict[str, Any]], str | None, float]:
        if len(probs) == 0 or not classes:
            return [], None, 0.0
        idxs = np.argsort(probs)[::-1][:k]
        items = [
            {"label": classes[int(i)], "confidence": round(float(probs[int(i)]), 4)}
            for i in idxs
            if int(i) < len(classes)
        ]
        if not items:
            return [], None, 0.0
        return items, items[0]["label"], float(items[0]["confidence"])

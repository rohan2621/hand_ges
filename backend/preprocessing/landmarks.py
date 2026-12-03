"""
MediaPipe Tasks Landmark Extraction & Feature Normalization.
Extracts 2-hand, upper-body pose, and facial landmarks locally using MediaPipe Tasks (.task)
and normalizes landmark vectors with aspect-ratio correction and handedness canonicalization
to match pretrained static/dynamic ONNX model inputs.
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

from backend.config import MODELS_DIR

logger = logging.getLogger("asl_bridge.landmarks")

UPPER_POSE_INDICES = [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24]
KEY_FACE_INDICES = [1, 13, 14, 61, 291, 70, 105, 107, 300, 334, 336, 33, 133, 362, 263, 152]


def normalize_hand_landmarks(
    landmarks_xyz: np.ndarray,
    frame_width: int = 1,
    frame_height: int = 1,
    canonical_mirror_x: bool = False,
) -> np.ndarray:
    """
    Aspect-ratio-corrected, wrist-centered, palm-scale normalized 21-landmark hand vector -> (63,).
    Converts normalized MediaPipe (x, y, z) to isotropic pixel-proportional space before
    wrist subtraction and ||L9 - L0|| normalization so 4:3 / 16:9 webcams match 1:1 training data.
    """
    pts = landmarks_xyz.astype(np.float32).copy()
    w = float(max(1, frame_width))
    h = float(max(1, frame_height))
    pts[:, 0] *= w
    pts[:, 1] *= h
    pts[:, 2] *= w

    pts = pts - pts[0]
    if canonical_mirror_x:
        pts[:, 0] = -pts[:, 0]

    scale = float(np.linalg.norm(pts[9]))
    if scale > 1e-6:
        pts = pts / scale
    return pts.reshape(-1)


class MediaPipeLandmarkExtractor:
    """Wrapper over MediaPipe Hand, Pose, and Face Landmarkers."""

    def __init__(self, models_dir: Path = MODELS_DIR) -> None:
        self.mp_dir = models_dir / "mediapipe"
        self.hand_path = self.mp_dir / "hand_landmarker.task"
        self.pose_path = self.mp_dir / "pose_landmarker_lite.task"
        self.face_path = self.mp_dir / "face_landmarker.task"

        self.hand_landmarker = None
        self.pose_landmarker = None
        self.face_landmarker = None
        self._last_ts_ms = 0
        self._frame_counter = 0

        self.errors: dict[str, str] = {}
        self._init_landmarkers()

    def _init_landmarkers(self) -> None:
        if self.hand_path.exists():
            try:
                opts = vision.HandLandmarkerOptions(
                    base_options=mp_python.BaseOptions(model_asset_path=str(self.hand_path)),
                    running_mode=vision.RunningMode.VIDEO,
                    num_hands=2,
                    min_hand_detection_confidence=0.35,
                    min_hand_presence_confidence=0.35,
                    min_tracking_confidence=0.35,
                )
                self.hand_landmarker = vision.HandLandmarker.create_from_options(opts)
            except Exception as exc:
                self.errors["hand_landmarker"] = str(exc)
                logger.error("Failed to initialize HandLandmarker: %s", exc)
        else:
            self.errors["hand_landmarker"] = f"Missing {self.hand_path}"

        if self.pose_path.exists():
            try:
                opts = vision.PoseLandmarkerOptions(
                    base_options=mp_python.BaseOptions(model_asset_path=str(self.pose_path)),
                    running_mode=vision.RunningMode.VIDEO,
                    num_poses=1,
                    min_pose_detection_confidence=0.40,
                    min_pose_presence_confidence=0.40,
                    min_tracking_confidence=0.40,
                )
                self.pose_landmarker = vision.PoseLandmarker.create_from_options(opts)
            except Exception as exc:
                self.errors["pose_landmarker"] = str(exc)
                logger.error("Failed to initialize PoseLandmarker: %s", exc)
        else:
            self.errors["pose_landmarker"] = f"Missing {self.pose_path}"

        if self.face_path.exists():
            try:
                opts = vision.FaceLandmarkerOptions(
                    base_options=mp_python.BaseOptions(model_asset_path=str(self.face_path)),
                    running_mode=vision.RunningMode.VIDEO,
                    num_faces=1,
                    min_face_detection_confidence=0.40,
                    min_face_presence_confidence=0.40,
                    min_tracking_confidence=0.40,
                )
                self.face_landmarker = vision.FaceLandmarker.create_from_options(opts)
            except Exception as exc:
                self.errors["face_landmarker"] = str(exc)
                logger.error("Failed to initialize FaceLandmarker: %s", exc)
        else:
            self.errors["face_landmarker"] = f"Missing {self.face_path}"

    def status(self) -> dict[str, Any]:
        return {
            "hand_landmarker": self.hand_landmarker is not None,
            "pose_landmarker": self.pose_landmarker is not None,
            "face_landmarker": self.face_landmarker is not None,
            "errors": self.errors,
        }

    def close(self) -> None:
        for lm in (self.hand_landmarker, self.pose_landmarker, self.face_landmarker):
            if lm is not None:
                try:
                    lm.close()
                except Exception:
                    pass

    def _next_timestamp_ms(self, timestamp_ms: int | None) -> int:
        if timestamp_ms is None or timestamp_ms <= self._last_ts_ms:
            self._last_ts_ms += 33
        else:
            self._last_ts_ms = int(timestamp_ms)
        return self._last_ts_ms

    def extract(
        self,
        rgb_frame: np.ndarray,
        timestamp_ms: int | None = None,
        enable_pose: bool = True,
        enable_face: bool = True,
        pose_face_stride: int = 3,
    ) -> dict[str, Any]:
        ts_ms = self._next_timestamp_ms(timestamp_ms)
        self._frame_counter += 1
        frame_h, frame_w = rgb_frame.shape[:2]
        mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)

        hands_ui: list[dict[str, Any]] = []
        wrist_points: list[tuple[float, float]] = []
        primary_hand_vec: np.ndarray | None = None
        left_hand_vec = np.zeros(63, dtype=np.float32)
        right_hand_vec = np.zeros(63, dtype=np.float32)
        has_left = False
        has_right = False

        if self.hand_landmarker is not None:
            hand_res = self.hand_landmarker.detect_for_video(mp_image, ts_ms)
            for idx, lm_list in enumerate(hand_res.hand_landmarks):
                pts = np.array([[lm.x, lm.y, lm.z] for lm in lm_list], dtype=np.float32)

                label = "Right"
                if idx < len(hand_res.handedness) and hand_res.handedness[idx]:
                    label = hand_res.handedness[idx][0].category_name

                # Static MLP expects Right-hand canonical orientation; mirror Left hand X axis
                static_vec = normalize_hand_landmarks(
                    pts,
                    frame_width=frame_w,
                    frame_height=frame_h,
                    canonical_mirror_x=(label.lower() == "left"),
                )
                dyn_vec = normalize_hand_landmarks(
                    pts,
                    frame_width=frame_w,
                    frame_height=frame_h,
                    canonical_mirror_x=False,
                )

                if primary_hand_vec is None:
                    primary_hand_vec = static_vec

                if label.lower() == "left" and not has_left:
                    left_hand_vec = dyn_vec
                    has_left = True
                elif label.lower() == "right" and not has_right:
                    right_hand_vec = dyn_vec
                    has_right = True
                elif not has_right:
                    right_hand_vec = dyn_vec
                    has_right = True
                elif not has_left:
                    left_hand_vec = dyn_vec
                    has_left = True

                wrist_points.append((float(pts[0, 0]), float(pts[0, 1])))
                hands_ui.append({
                    "handedness": label,
                    "landmarks": [
                        {"x": round(float(lm.x), 4), "y": round(float(lm.y), 4)}
                        for lm in lm_list
                    ],
                })

        dynamic_frame_vec = np.concatenate([left_hand_vec, right_hand_vec], axis=0)

        pose_ui: list[dict[str, Any]] = []
        if enable_pose and self.pose_landmarker is not None and (self._frame_counter % pose_face_stride == 1):
            pose_res = self.pose_landmarker.detect_for_video(mp_image, ts_ms)
            if pose_res.pose_landmarks:
                plm = pose_res.pose_landmarks[0]
                pose_ui = [
                    {
                        "index": i,
                        "x": round(float(plm[i].x), 4),
                        "y": round(float(plm[i].y), 4),
                    }
                    for i in UPPER_POSE_INDICES
                    if i < len(plm)
                ]

        face_ui: list[dict[str, Any]] = []
        if enable_face and self.face_landmarker is not None and (self._frame_counter % pose_face_stride == 1):
            face_res = self.face_landmarker.detect_for_video(mp_image, ts_ms)
            if face_res.face_landmarks:
                flm = face_res.face_landmarks[0]
                face_ui = [
                    {
                        "index": i,
                        "x": round(float(flm[i].x), 4),
                        "y": round(float(flm[i].y), 4),
                    }
                    for i in KEY_FACE_INDICES
                    if i < len(flm)
                ]

        return {
            "has_hands": len(hands_ui) > 0,
            "num_hands": len(hands_ui),
            "wrist_points": wrist_points,
            "static_feature": primary_hand_vec,
            "dynamic_feature": dynamic_frame_vec,
            "landmarks_ui": {
                "hands": hands_ui,
                "pose": pose_ui,
                "face": face_ui,
            },
        }

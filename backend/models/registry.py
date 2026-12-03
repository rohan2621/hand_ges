"""
Modular ONNX Model Registry and Loader.
Allows swapping static/dynamic pretrained checkpoints via model_weights/models_manifest.json
without modifying application inference logic.
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
import onnxruntime as ort

from backend.config import BASE_DIR, MODELS_DIR

logger = logging.getLogger("asl_bridge.models")


def softmax(logits: np.ndarray) -> np.ndarray:
    shifted = logits - np.max(logits, axis=-1, keepdims=True)
    exp = np.exp(shifted)
    return exp / np.sum(exp, axis=-1, keepdims=True)


@dataclass
class LoadedONNXModel:
    model_id: str
    name: str
    model_type: str  # "static" | "dynamic"
    repository: str
    license: str
    input_shape: list[int]
    classes: list[str]
    notes: str
    session: ort.InferenceSession | None = None
    input_name: str = ""
    available: bool = False
    error: str | None = None
    extra_config: dict[str, Any] = field(default_factory=dict)

    def predict_probs(self, tensor: np.ndarray) -> np.ndarray:
        if not self.available or self.session is None:
            raise RuntimeError(f"Model '{self.model_id}' is not loaded: {self.error}")
        logits = self.session.run(None, {self.input_name: tensor.astype(np.float32)})[0]
        probs = softmax(logits[0])
        return probs

    def to_status_dict(self) -> dict[str, Any]:
        return {
            "id": self.model_id,
            "name": self.name,
            "type": self.model_type,
            "framework": "onnxruntime",
            "repository": self.repository,
            "license": self.license,
            "input_shape": self.input_shape,
            "num_classes": len(self.classes),
            "classes_preview": self.classes[:12],
            "available": self.available,
            "error": self.error,
            "notes": self.notes,
        }


class ModelRegistry:
    """Loads and manages all local ONNX ASL recognition models."""

    def __init__(self, models_dir: Path = MODELS_DIR) -> None:
        self.models_dir = models_dir
        self.manifest_path = models_dir / "models_manifest.json"
        self.models: dict[str, LoadedONNXModel] = {}
        self.mediapipe_status: list[dict[str, Any]] = []
        self.reload()

    def reload(self) -> None:
        self.models.clear()
        self.mediapipe_status.clear()

        if not self.manifest_path.exists():
            logger.warning("models_manifest.json not found at %s", self.manifest_path)
            return

        manifest = json.loads(self.manifest_path.read_text(encoding="utf-8"))

        for mp_entry in manifest.get("mediapipe", []):
            file_path = BASE_DIR / mp_entry["file"]
            self.mediapipe_status.append({
                "name": mp_entry["name"],
                "file": mp_entry["file"],
                "license": mp_entry.get("license", "Apache-2.0"),
                "source": mp_entry.get("source", "Google MediaPipe Tasks"),
                "available": file_path.exists() and file_path.stat().st_size > 10_000,
                "size_bytes": file_path.stat().st_size if file_path.exists() else 0,
            })

        opts = ort.SessionOptions()
        opts.inter_op_num_threads = 1
        opts.intra_op_num_threads = 2

        for entry in manifest.get("models", []):
            model_id = entry["id"]
            model_path = BASE_DIR / entry["model_file"]
            classes_path = BASE_DIR / entry["classes_file"]
            config_path = BASE_DIR / entry["config_file"] if entry.get("config_file") else None

            classes: list[str] = []
            extra_cfg: dict[str, Any] = {}
            err_msg: str | None = None
            session: ort.InferenceSession | None = None
            in_name = ""

            try:
                if not model_path.exists():
                    raise FileNotFoundError(f"Missing weights file: {model_path}")
                if not classes_path.exists():
                    raise FileNotFoundError(f"Missing classes file: {classes_path}")

                raw_classes = json.loads(classes_path.read_text(encoding="utf-8"))
                if isinstance(raw_classes, list):
                    classes = [str(c) for c in raw_classes]
                elif isinstance(raw_classes, dict) and "classes" in raw_classes:
                    classes = [str(c) for c in raw_classes["classes"]]
                elif isinstance(raw_classes, dict) and "id_to_class" in raw_classes:
                    id2c = raw_classes["id_to_class"]
                    classes = [str(id2c[str(i)]) for i in range(len(id2c))]
                else:
                    raise ValueError(f"Unsupported classes schema in {classes_path}")

                if config_path and config_path.exists():
                    extra_cfg = json.loads(config_path.read_text(encoding="utf-8"))

                session = ort.InferenceSession(
                    str(model_path),
                    sess_options=opts,
                    providers=["CPUExecutionProvider"],
                )
                in_name = session.get_inputs()[0].name
            except Exception as exc:
                err_msg = str(exc)
                logger.error("Failed loading model %s: %s", model_id, exc)

            self.models[model_id] = LoadedONNXModel(
                model_id=model_id,
                name=entry["name"],
                model_type=entry["type"],
                repository=entry.get("repository", ""),
                license=entry.get("license", ""),
                input_shape=entry.get("input_shape", []),
                classes=classes,
                notes=entry.get("notes", ""),
                session=session,
                input_name=in_name,
                available=session is not None and err_msg is None,
                error=err_msg,
                extra_config=extra_cfg,
            )

    def get_model(self, model_id: str) -> LoadedONNXModel | None:
        return self.models.get(model_id)

    def get_default_static(self) -> LoadedONNXModel | None:
        for m in self.models.values():
            if m.model_type == "static" and m.available:
                return m
        return None

    def get_default_dynamic(self) -> LoadedONNXModel | None:
        for m in self.models.values():
            if m.model_type == "dynamic" and m.available:
                return m
        return None

    def list_models(self) -> list[dict[str, Any]]:
        return [m.to_status_dict() for m in self.models.values()]

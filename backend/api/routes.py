"""
FastAPI REST and WebSocket endpoints for ASL Bridge.
"""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import time
from typing import Any

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from backend.api.dictionary import SignDictionaryService
from backend.inference.engine import ASLInferenceEngine

logger = logging.getLogger("asl_bridge.api")


class SettingsUpdateRequest(BaseModel):
    mode: str | None = Field(default=None, pattern="^(static|dynamic|hybrid)$")
    confidence_threshold: float | None = Field(default=None, ge=0.2, le=0.98)
    dwell_frames: int | None = Field(default=None, ge=2, le=20)
    cooldown_seconds: float | None = Field(default=None, ge=0.3, le=5.0)
    ema_alpha: float | None = Field(default=None, ge=0.1, le=0.95)
    enable_pose: bool | None = None
    enable_face: bool | None = None
    letters_only: bool | None = None
    auto_confirm: bool | None = None
    static_model_id: str | None = None
    dynamic_model_id: str | None = None


class TranslateTextRequest(BaseModel):
    text: str = Field(min_length=1, max_length=500)


class ManualSignRecordRequest(BaseModel):
    sign: str = Field(min_length=1, max_length=80)
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)
    source_type: str = Field(default="manual")


def create_router(engine: ASLInferenceEngine, dictionary: SignDictionaryService) -> APIRouter:
    router = APIRouter(prefix="/api")

    @router.get("/health")
    def health() -> dict[str, Any]:
        mp = engine.extractor.status()
        models = engine.registry.list_models()
        return {
            "status": "ok",
            "offline_ready": all(m["available"] for m in models) and mp["hand_landmarker"],
            "inference_backend": "onnxruntime-cpu",
            "mediapipe": mp,
            "models_loaded": sum(1 for m in models if m["available"]),
            "models_total": len(models),
            "dictionary_signs": len(dictionary.all_signs),
            "dictionary_alphabet": len(dictionary.alphabet_by_letter),
        }

    @router.get("/status")
    def system_status() -> dict[str, Any]:
        return {
            "offline_mode": True,
            "external_apis": False,
            "mediapipe": engine.extractor.status(),
            "mediapipe_files": engine.registry.mediapipe_status,
            "models": engine.registry.list_models(),
            "settings": engine.get_settings(),
            "recent_signs": list(engine.recent_signs),
            "dictionary_count": len(dictionary.all_signs),
            "alphabet_count": len(dictionary.alphabet_by_letter),
        }

    @router.get("/models")
    def list_models() -> dict[str, Any]:
        return {
            "models": engine.registry.list_models(),
            "mediapipe": engine.registry.mediapipe_status,
            "active": {
                "static_model_id": engine.active_static_id,
                "dynamic_model_id": engine.active_dynamic_id,
            },
        }

    @router.post("/models/reload")
    def reload_models() -> dict[str, Any]:
        engine.registry.reload()
        return {"models": engine.registry.list_models()}

    @router.get("/settings")
    def get_settings() -> dict[str, Any]:
        return engine.get_settings()

    @router.post("/settings")
    def update_settings(req: SettingsUpdateRequest) -> dict[str, Any]:
        return engine.update_settings(req.model_dump(exclude_none=True))

    @router.post("/session/reset")
    def reset_session() -> dict[str, str]:
        engine.reset_session()
        return {"status": "reset"}

    @router.post("/signs/record")
    def record_manual_sign(req: ManualSignRecordRequest) -> dict[str, Any]:
        entry = {
            "sign": req.sign.strip(),
            "confidence": round(req.confidence, 4),
            "type": req.source_type,
            "timestamp": time.strftime("%H:%M:%S"),
        }
        engine.recent_signs.appendleft(entry)
        return {"recorded": entry, "recent_signs": list(engine.recent_signs)}

    @router.get("/dictionary")
    def get_dictionary(q: str = "") -> dict[str, Any]:
        return dictionary.list_signs(query=q)

    @router.post("/dictionary/translate")
    def translate_text(req: TranslateTextRequest) -> dict[str, Any]:
        if not dictionary.all_signs and not dictionary.alphabet_by_letter:
            raise HTTPException(
                status_code=503,
                detail="Local sign dictionary is empty. Run scripts/download_models.py first.",
            )
        return dictionary.translate_text(req.text)

    @router.websocket("/ws/recognize")
    async def ws_recognize(websocket: WebSocket) -> None:
        await websocket.accept()
        inference_lock = asyncio.Lock()
        try:
            while True:
                msg = await websocket.receive()
                if msg.get("type") == "websocket.disconnect":
                    break

                frame_bytes: bytes | None = msg.get("bytes")
                ts_ms: int | None = None

                if frame_bytes is None and msg.get("text"):
                    try:
                        payload = json.loads(msg["text"])
                        if payload.get("type") == "reset":
                            engine.reset_session()
                            await websocket.send_json({"type": "reset_ack"})
                            continue
                        if "image" in payload:
                            b64 = payload["image"]
                            if "," in b64:
                                b64 = b64.split(",", 1)[1]
                            frame_bytes = base64.b64decode(b64)
                            ts_ms = payload.get("timestamp_ms")
                    except Exception as exc:
                        await websocket.send_json({"type": "error", "detail": str(exc)})
                        continue

                if not frame_bytes:
                    continue

                if inference_lock.locked():
                    # Drop stale frames if CPU is still busy to keep UI responsive
                    continue

                async with inference_lock:
                    try:
                        result = await asyncio.to_thread(
                            engine.process_jpeg_bytes, frame_bytes, ts_ms
                        )
                        await websocket.send_json({"type": "prediction", **result})
                    except Exception as exc:
                        logger.exception("Frame inference error")
                        await websocket.send_json({"type": "error", "detail": str(exc)})
        except WebSocketDisconnect:
            pass

    return router

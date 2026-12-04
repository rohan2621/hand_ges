"""
FastAPI REST and WebSocket endpoints for ASL Bridge.
"""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import sys
import threading
import time
from typing import Any

import cv2
import numpy as np
from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from backend.api.dictionary import SignDictionaryService
from backend.api.usb_phone import (
    APP_FORWARD_PRESETS,
    PhoneCameraHub,
    get_adb_status,
    setup_adb_app_forward,
    setup_adb_phone_camera,
    validate_usb_stream_source,
)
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


class AdbConnectRequest(BaseModel):
    serial: str | None = None
    port: int = Field(default=8000, ge=1, le=65535)
    launch_browser: bool = True


class AdbForwardRequest(BaseModel):
    serial: str | None = None
    preset: str = Field(default="droidcam")


def _decode_jpeg_to_rgb(jpeg_bytes: bytes, flip_horizontal: bool = False) -> tuple[np.ndarray, int, int]:
    arr = np.frombuffer(jpeg_bytes, dtype=np.uint8)
    bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if bgr is None:
        raise ValueError("Unable to decode image frame.")
    if flip_horizontal:
        bgr = cv2.flip(bgr, 1)
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    h, w = rgb.shape[:2]
    return rgb, w, h


def _encode_bgr_preview(bgr: np.ndarray, max_width: int = 640) -> tuple[str, int, int]:
    h, w = bgr.shape[:2]
    if w > max_width:
        scale = max_width / float(w)
        bgr = cv2.resize(bgr, (max_width, max(1, int(round(h * scale)))), interpolation=cv2.INTER_AREA)
        h, w = bgr.shape[:2]
    ok, buf = cv2.imencode(".jpg", bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 80])
    if not ok:
        raise ValueError("Failed to encode JPEG preview frame.")
    b64 = base64.b64encode(buf.tobytes()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}", w, h


def create_router(engine: ASLInferenceEngine, dictionary: SignDictionaryService) -> APIRouter:
    router = APIRouter(prefix="/api")
    inference_lock = asyncio.Lock()
    phone_hub = PhoneCameraHub()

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

    @router.get("/usb-phone/status")
    async def usb_phone_status() -> dict[str, Any]:
        adb_info = await asyncio.to_thread(get_adb_status)
        return {
            **adb_info,
            "phone_relay": phone_hub.status_dict(),
            "app_presets": APP_FORWARD_PRESETS,
        }

    @router.post("/usb-phone/adb-connect")
    async def usb_phone_adb_connect(req: AdbConnectRequest) -> dict[str, Any]:
        try:
            return await asyncio.to_thread(
                setup_adb_phone_camera,
                req.serial,
                req.port,
                req.launch_browser,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    @router.post("/usb-phone/adb-forward")
    async def usb_phone_adb_forward(req: AdbForwardRequest) -> dict[str, Any]:
        try:
            return await asyncio.to_thread(setup_adb_app_forward, req.serial, req.preset)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc

    @router.websocket("/ws/phone-camera/watch")
    async def ws_phone_camera_watch(websocket: WebSocket) -> None:
        await websocket.accept()
        phone_hub.watchers.add(websocket)
        try:
            await websocket.send_json({"type": "phone_status", **phone_hub.status_dict()})
            while True:
                msg = await websocket.receive()
                if msg.get("type") == "websocket.disconnect":
                    break
                if msg.get("text"):
                    try:
                        payload = json.loads(msg["text"])
                        if payload.get("type") == "reset":
                            engine.reset_session()
                            await websocket.send_json({"type": "reset_ack"})
                        elif payload.get("type") == "config":
                            if "flip_ai" in payload:
                                phone_hub.flip_ai = bool(payload["flip_ai"])
                    except Exception:
                        pass
        except WebSocketDisconnect:
            pass
        finally:
            phone_hub.watchers.discard(websocket)

    @router.websocket("/ws/phone-camera/publish")
    async def ws_phone_camera_publish(websocket: WebSocket) -> None:
        await websocket.accept()
        await phone_hub.set_publisher(True, "Phone Camera (USB)")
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
                        if payload.get("type") == "hello":
                            label = str(payload.get("label") or "Phone Camera (USB)")[:80]
                            await phone_hub.set_publisher(True, label)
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
                    continue

                async with inference_lock:
                    try:
                        flip_ai = phone_hub.flip_ai

                        def _run_phone_frame() -> tuple[dict[str, Any], int, int]:
                            rgb, w, h = _decode_jpeg_to_rgb(frame_bytes, flip_horizontal=flip_ai)
                            res = engine.process_rgb_frame(rgb, timestamp_ms=ts_ms)
                            return res, w, h

                        result, width, height = await asyncio.to_thread(_run_phone_frame)
                        phone_hub.frames_received += 1

                        b64_preview = base64.b64encode(frame_bytes).decode("ascii")
                        await websocket.send_json(
                            {
                                "type": "ack",
                                "status": result["status"],
                                "label": result["label"],
                                "display_label": result["display_label"],
                                "confidence": result["confidence"],
                                "confirmed": result["confirmed"],
                                "confirmed_sign": result["confirmed_sign"],
                                "latency_ms": result["latency_ms"],
                            }
                        )
                        await phone_hub.broadcast(
                            {
                                "type": "phone_frame",
                                "image": f"data:image/jpeg;base64,{b64_preview}",
                                "width": width,
                                "height": height,
                                "ai_flipped": flip_ai,
                                "prediction": {"type": "prediction", **result},
                            }
                        )
                    except Exception as exc:
                        logger.exception("Phone camera frame inference error")
                        await websocket.send_json({"type": "error", "detail": str(exc)})
        except WebSocketDisconnect:
            pass
        finally:
            await phone_hub.set_publisher(False)

    @router.websocket("/ws/usb-stream")
    async def ws_usb_stream(websocket: WebSocket) -> None:
        await websocket.accept()
        stop_event = threading.Event()
        frame_lock = threading.Lock()
        latest_bgr: dict[str, Any] = {"frame": None, "error": None, "opened": False}
        capture_thread: threading.Thread | None = None
        flip_ai = False
        stream_task: asyncio.Task[None] | None = None

        def _stop_capture() -> None:
            stop_event.set()
            if capture_thread is not None and capture_thread.is_alive():
                capture_thread.join(timeout=2.0)

        def _capture_worker(source_val: int | str) -> None:
            if isinstance(source_val, int) and sys.platform == "win32":
                cap = cv2.VideoCapture(source_val, cv2.CAP_DSHOW)
                if not cap.isOpened():
                    cap.release()
                    cap = cv2.VideoCapture(source_val)
            else:
                cap = cv2.VideoCapture(source_val)
            if not cap.isOpened():
                with frame_lock:
                    latest_bgr["error"] = f"Unable to open camera/stream source: {source_val}"
                cap.release()
                return
            with frame_lock:
                latest_bgr["opened"] = True
            try:
                while not stop_event.is_set():
                    ok, frame = cap.read()
                    if not ok or frame is None:
                        time.sleep(0.03)
                        continue
                    with frame_lock:
                        latest_bgr["frame"] = frame
                    time.sleep(0.01)
            finally:
                cap.release()

        async def _stream_loop() -> None:
            try:
                while not stop_event.is_set():
                    with frame_lock:
                        err = latest_bgr["error"]
                        frame = latest_bgr["frame"]
                        latest_bgr["frame"] = None
                    if err:
                        await websocket.send_json({"type": "error", "detail": err})
                        break
                    if frame is None:
                        await asyncio.sleep(0.03)
                        continue

                    if not inference_lock.locked():
                        async with inference_lock:
                            current_flip = flip_ai

                            def _process() -> tuple[str, int, int, dict[str, Any]]:
                                preview_url, w, h = _encode_bgr_preview(frame)
                                proc_bgr = cv2.flip(frame, 1) if current_flip else frame
                                rgb = cv2.cvtColor(proc_bgr, cv2.COLOR_BGR2RGB)
                                res = engine.process_rgb_frame(rgb)
                                return preview_url, w, h, res

                            preview_url, w, h, res = await asyncio.to_thread(_process)
                            await websocket.send_json(
                                {
                                    "type": "phone_frame",
                                    "image": preview_url,
                                    "width": w,
                                    "height": h,
                                    "ai_flipped": current_flip,
                                    "prediction": {"type": "prediction", **res},
                                }
                            )
                    await asyncio.sleep(0.08)
            except asyncio.CancelledError:
                pass
            except Exception as exc:
                try:
                    await websocket.send_json({"type": "error", "detail": str(exc)})
                except Exception:
                    pass

        try:
            while True:
                raw_text = await websocket.receive_text()
                payload = json.loads(raw_text)
                msg_type = payload.get("type")

                if msg_type == "start":
                    source_str = str(payload.get("source") or "")
                    flip_ai = bool(payload.get("flip_ai", False))
                    try:
                        validated = validate_usb_stream_source(source_str)
                    except ValueError as exc:
                        await websocket.send_json({"type": "error", "detail": str(exc)})
                        continue

                    if stream_task is not None:
                        stream_task.cancel()
                    _stop_capture()
                    stop_event.clear()
                    with frame_lock:
                        latest_bgr["frame"] = None
                        latest_bgr["error"] = None
                        latest_bgr["opened"] = False

                    capture_thread = threading.Thread(
                        target=_capture_worker, args=(validated,), daemon=True
                    )
                    capture_thread.start()
                    stream_task = asyncio.create_task(_stream_loop())
                    await websocket.send_json({"type": "stream_started", "source": str(validated)})
                elif msg_type == "config":
                    if "flip_ai" in payload:
                        flip_ai = bool(payload["flip_ai"])
                elif msg_type == "reset":
                    engine.reset_session()
                    await websocket.send_json({"type": "reset_ack"})
                elif msg_type == "stop":
                    if stream_task is not None:
                        stream_task.cancel()
                        stream_task = None
                    _stop_capture()
        except WebSocketDisconnect:
            pass
        finally:
            if stream_task is not None:
                stream_task.cancel()
            _stop_capture()

    return router

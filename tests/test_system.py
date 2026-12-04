"""
End-to-end automated verification tests for ASL Bridge (offline mode).
"""

from __future__ import annotations

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend.api.dictionary import SignDictionaryService
from backend.api.usb_phone import validate_usb_stream_source
from backend.config import DICT_DIR
from backend.inference.temporal import EngineSettings, TemporalPredictionEngine
from backend.main import app
from backend.models.registry import ModelRegistry


def test_model_registry_loads_local_models() -> None:
    registry = ModelRegistry()
    models = {m["id"]: m for m in registry.list_models()}
    assert "static_asl_multids" in models
    assert "static_asl_mlp" in models
    assert "dynamic_asl_bigru" in models
    assert models["static_asl_multids"]["available"] is True
    assert models["static_asl_multids"]["num_classes"] == 36
    assert models["static_asl_mlp"]["available"] is True
    assert models["static_asl_mlp"]["num_classes"] == 36
    assert models["dynamic_asl_bigru"]["available"] is True
    assert models["dynamic_asl_bigru"]["num_classes"] == 25


def test_temporal_engine_unknown_dwell_and_cooldown() -> None:
    engine = TemporalPredictionEngine(
        EngineSettings(mode="static", confidence_threshold=0.70, dwell_frames=3, cooldown_seconds=2.0, ema_alpha=1.0)
    )
    classes = ["A", "B", "C"]

    # Low confidence -> unknown state
    low = engine.step(
        has_hands=True,
        wrist_points=[(0.5, 0.5)],
        static_probs=np.array([0.4, 0.3, 0.3], dtype=np.float32),
        static_classes=classes,
        dynamic_probs=None,
        dynamic_classes=None,
        now=1.0,
    )
    assert low["status"] == "unknown"
    assert low["confirmed"] is False

    # 3 consistent high-confidence frames -> confirmed once
    for i in range(2):
        r = engine.step(
            has_hands=True,
            wrist_points=[(0.5, 0.5)],
            static_probs=np.array([0.9, 0.05, 0.05], dtype=np.float32),
            static_classes=classes,
            dynamic_probs=None,
            dynamic_classes=None,
            now=2.0 + i * 0.1,
        )
        assert r["confirmed"] is False

    confirmed = engine.step(
        has_hands=True,
        wrist_points=[(0.5, 0.5)],
        static_probs=np.array([0.9, 0.05, 0.05], dtype=np.float32),
        static_classes=classes,
        dynamic_probs=None,
        dynamic_classes=None,
        now=2.2,
    )
    assert confirmed["status"] == "recognized"
    assert confirmed["confirmed"] is True
    assert confirmed["confirmed_sign"] == "A"

    # Immediate repeat during cooldown should NOT re-confirm
    for i in range(3):
        rep = engine.step(
            has_hands=True,
            wrist_points=[(0.5, 0.5)],
            static_probs=np.array([0.9, 0.05, 0.05], dtype=np.float32),
            static_classes=classes,
            dynamic_probs=None,
            dynamic_classes=None,
            now=2.5 + i * 0.1,
        )
        assert rep["confirmed"] is False


def test_dictionary_verified_signs_and_fingerspelling() -> None:
    svc = SignDictionaryService()
    res = svc.translate_text("Hello thank you xylophone water")
    assert "NOT full ASL" in res["disclaimer"]
    seq = res["sequence"]
    assert len(seq) == 4

    assert seq[0]["match_type"] == "VERIFIED_SIGN"
    assert seq[0]["matched_gloss"] == "HELLO"

    assert seq[1]["match_type"] == "VERIFIED_SIGN"
    assert seq[1]["matched_gloss"] == "THANK YOU"

    assert seq[2]["match_type"] == "FINGERSPELL"
    assert seq[2]["supported"] is False
    assert len(seq[2]["letters"]) == len("xylophone")

    assert seq[3]["match_type"] == "VERIFIED_SIGN"
    assert seq[3]["matched_gloss"] == "WATER"


def test_fastapi_endpoints_and_websocket() -> None:
    with TestClient(app) as client:
        r_health = client.get("/api/health")
        assert r_health.status_code == 200
        health = r_health.json()
        assert health["status"] == "ok"
        assert health["offline_ready"] is True
        assert health["models_loaded"] >= 3
        assert health["dictionary_signs"] >= 40
        assert health["dictionary_alphabet"] == 26

        r_status = client.get("/api/status")
        assert r_status.status_code == 200
        assert r_status.json()["offline_mode"] is True

        r_dict = client.get("/api/dictionary?q=water")
        assert r_dict.status_code == 200
        assert any(s["word"] == "water" for s in r_dict.json()["signs"])

        r_trans = client.post("/api/dictionary/translate", json={"text": "help water"})
        assert r_trans.status_code == 200
        assert r_trans.json()["verified_sign_count"] == 2

        r_video = client.get("/dictionary-media/videos/hello.mp4")
        assert r_video.status_code == 200
        assert len(r_video.content) > 10_000

        r_svg = client.get("/dictionary-media/alphabet/A.svg")
        assert r_svg.status_code == 200

        r_spa = client.get("/")
        assert r_spa.status_code == 200
        assert "ASL Bridge" in r_spa.text

        # Test WebSocket with a real frame extracted from hello.mp4
        cap = cv2.VideoCapture(str(DICT_DIR / "videos" / "hello.mp4"))
        for _ in range(20):
            ok, frame = cap.read()
        cap.release()
        assert ok and frame is not None
        ok_enc, buf = cv2.imencode(".jpg", frame)
        assert ok_enc

        with client.websocket_connect("/api/ws/recognize") as ws:
            ws.send_bytes(buf.tobytes())
            payload = ws.receive_json()
            assert payload["type"] == "prediction"
            assert payload["status"] in ("no_hand", "unknown", "recognized")
            assert "landmarks" in payload
            assert "latency_ms" in payload


def test_usb_phone_status_stream_validation_and_relay() -> None:
    assert validate_usb_stream_source("0") == 0
    assert validate_usb_stream_source("http://127.0.0.1:4747/video") == "http://127.0.0.1:4747/video"
    assert validate_usb_stream_source("http://192.168.42.129:8080/video") == "http://192.168.42.129:8080/video"
    with pytest.raises(ValueError):
        validate_usb_stream_source("https://example.com/video")

    cap = cv2.VideoCapture(str(DICT_DIR / "videos" / "hello.mp4"))
    frame = None
    for _ in range(15):
        ok, frame = cap.read()
    cap.release()
    assert ok and frame is not None
    ok_enc, buf = cv2.imencode(".jpg", frame)
    assert ok_enc

    with TestClient(app) as client:
        r_usb = client.get("/api/usb-phone/status")
        assert r_usb.status_code == 200
        usb_data = r_usb.json()
        assert "adb_available" in usb_data
        assert "phone_relay" in usb_data
        assert "droidcam" in usb_data["app_presets"]

        r_phone_page = client.get("/phone-camera")
        assert r_phone_page.status_code == 200
        assert "ASL Bridge" in r_phone_page.text

        with client.websocket_connect("/api/ws/phone-camera/watch") as watcher:
            initial_status = watcher.receive_json()
            assert initial_status["type"] == "phone_status"

            with client.websocket_connect("/api/ws/phone-camera/publish") as publisher:
                pub_status = watcher.receive_json()
                assert pub_status["type"] == "phone_status"
                assert pub_status["publisher_connected"] is True

                publisher.send_bytes(buf.tobytes())
                ack = publisher.receive_json()
                assert ack["type"] == "ack"
                assert ack["status"] in ("no_hand", "unknown", "recognized")

                relayed = watcher.receive_json()
                assert relayed["type"] == "phone_frame"
                assert relayed["image"].startswith("data:image/jpeg;base64,")
                assert relayed["prediction"]["type"] == "prediction"

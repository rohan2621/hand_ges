"""
USB Phone Camera Bridge helpers:
1. ADB device discovery, USB port reverse (for /phone-camera browser bridge), and app port forwarding.
2. Local/private stream URL validation for OpenCV USB/tethered camera capture.
3. PhoneCameraHub for relaying live phone camera frames & predictions to desktop watchers.
"""

from __future__ import annotations

import ipaddress
import re
import shutil
import subprocess
import time
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urlparse

from fastapi import WebSocket

_SAFE_SERIAL_RE = re.compile(r"^[A-Za-z0-9._:-]{1,128}$")

APP_FORWARD_PRESETS: dict[str, dict[str, Any]] = {
    "droidcam": {
        "name": "DroidCam (USB)",
        "port": 4747,
        "stream_url": "http://127.0.0.1:4747/video",
    },
    "ipwebcam": {
        "name": "IP Webcam (USB)",
        "port": 8080,
        "stream_url": "http://127.0.0.1:8080/video",
    },
}


def _run_adb(args: list[str], timeout: float = 12.0) -> subprocess.CompletedProcess[str]:
    adb_exe = shutil.which("adb")
    if not adb_exe:
        raise FileNotFoundError("ADB (Android Debug Bridge) executable was not found on PATH.")
    return subprocess.run(
        [adb_exe, *args],
        capture_output=True,
        text=True,
        timeout=timeout,
        shell=False,
    )


def _parse_adb_devices(output: str) -> list[dict[str, Any]]:
    devices: list[dict[str, Any]] = []
    for raw_line in output.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("List of devices") or line.startswith("*"):
            continue
        parts = line.split()
        if len(parts) < 2:
            continue
        serial = parts[0]
        state = parts[1]
        meta: dict[str, str] = {}
        for token in parts[2:]:
            if ":" in token:
                k, v = token.split(":", 1)
                meta[k] = v
        model = meta.get("model", "").replace("_", " ").strip()
        product = meta.get("product", "").strip()
        devices.append(
            {
                "serial": serial,
                "state": state,
                "ready": state == "device",
                "model": model or product or serial,
                "product": product,
                "transport_id": meta.get("transport_id", ""),
            }
        )
    return devices


def get_adb_status() -> dict[str, Any]:
    """Return ADB availability, connected USB Android devices, and active reverse rules."""
    adb_exe = shutil.which("adb")
    if not adb_exe:
        return {
            "adb_available": False,
            "adb_path": None,
            "devices": [],
            "reverse_rules": [],
            "error": "adb not found on PATH",
        }

    try:
        proc = _run_adb(["devices", "-l"], timeout=12.0)
        devices = _parse_adb_devices(proc.stdout)
        reverse_rules: list[str] = []
        ready_devices = [d for d in devices if d["ready"]]
        if ready_devices:
            rev = _run_adb(["-s", ready_devices[0]["serial"], "reverse", "--list"], timeout=6.0)
            if rev.returncode == 0:
                reverse_rules = [ln.strip() for ln in rev.stdout.splitlines() if ln.strip()]
        return {
            "adb_available": True,
            "adb_path": adb_exe,
            "devices": devices,
            "reverse_rules": reverse_rules,
            "error": proc.stderr.strip() if proc.returncode != 0 else None,
        }
    except Exception as exc:
        return {
            "adb_available": True,
            "adb_path": adb_exe,
            "devices": [],
            "reverse_rules": [],
            "error": str(exc),
        }


def _resolve_target_serial(serial: str | None) -> dict[str, Any]:
    status = get_adb_status()
    if not status["adb_available"]:
        raise RuntimeError("ADB is not installed or not on PATH.")

    devices: list[dict[str, Any]] = status["devices"]
    if not devices:
        raise RuntimeError(
            "No USB Android device detected. Connect your phone via USB and enable USB Debugging."
        )

    if serial:
        if not _SAFE_SERIAL_RE.match(serial):
            raise ValueError("Invalid ADB device serial format.")
        match = next((d for d in devices if d["serial"] == serial), None)
        if not match:
            raise RuntimeError(f"USB device '{serial}' is not currently connected.")
        if not match["ready"]:
            raise RuntimeError(
                f"Device '{match['model']}' state is '{match['state']}'. Unlock your phone and tap 'Allow USB debugging'."
            )
        return match

    ready = [d for d in devices if d["ready"]]
    if not ready:
        first = devices[0]
        raise RuntimeError(
            f"Device '{first['model']}' is '{first['state']}'. Unlock your phone and tap 'Allow USB debugging'."
        )
    return ready[0]


def setup_adb_phone_camera(
    serial: str | None = None,
    port: int = 8000,
    launch_browser: bool = True,
) -> dict[str, Any]:
    """Set up `adb reverse` over USB and optionally open /phone-camera on the Android phone."""
    if not (1 <= port <= 65535):
        raise ValueError("Port must be between 1 and 65535.")

    device = _resolve_target_serial(serial)
    target_serial = device["serial"]

    rev = _run_adb(["-s", target_serial, "reverse", f"tcp:{port}", f"tcp:{port}"], timeout=5.0)
    if rev.returncode != 0:
        err = (rev.stderr or rev.stdout).strip() or "adb reverse failed"
        raise RuntimeError(f"Failed to set up USB port reverse: {err}")

    phone_url = f"http://127.0.0.1:{port}/phone-camera"
    browser_launched = False
    launch_warning: str | None = None

    if launch_browser:
        launch = _run_adb(
            [
                "-s",
                target_serial,
                "shell",
                "am",
                "start",
                "-a",
                "android.intent.action.VIEW",
                "-d",
                phone_url,
            ],
            timeout=5.0,
        )
        if launch.returncode == 0:
            browser_launched = True
        else:
            launch_warning = (launch.stderr or launch.stdout).strip() or "Could not auto-open browser"

    return {
        "ok": True,
        "serial": target_serial,
        "model": device["model"],
        "port": port,
        "phone_url": phone_url,
        "browser_launched": browser_launched,
        "warning": launch_warning,
    }


def setup_adb_app_forward(serial: str | None = None, app_preset: str = "droidcam") -> dict[str, Any]:
    """Set up `adb forward` for DroidCam (:4747) or IP Webcam (:8080) over USB."""
    preset = APP_FORWARD_PRESETS.get(app_preset.lower())
    if not preset:
        raise ValueError(f"Unknown app preset '{app_preset}'. Expected: {', '.join(APP_FORWARD_PRESETS)}")

    device = _resolve_target_serial(serial)
    target_serial = device["serial"]
    port = int(preset["port"])

    fwd = _run_adb(["-s", target_serial, "forward", f"tcp:{port}", f"tcp:{port}"], timeout=5.0)
    if fwd.returncode != 0:
        err = (fwd.stderr or fwd.stdout).strip() or "adb forward failed"
        raise RuntimeError(f"Failed to set up USB port forward: {err}")

    return {
        "ok": True,
        "serial": target_serial,
        "model": device["model"],
        "preset": app_preset.lower(),
        "name": preset["name"],
        "port": port,
        "stream_url": preset["stream_url"],
    }


def validate_usb_stream_source(source: str) -> int | str:
    """
    Validate a local camera index ('0'..'9') or a local/USB-tethered stream URL.
    Blocks external internet hosts to preserve offline-only operation.
    """
    raw = source.strip()
    if not raw:
        raise ValueError("Camera stream source cannot be empty.")

    if raw.isdigit():
        idx = int(raw)
        if 0 <= idx <= 9:
            return idx
        raise ValueError("Camera device index must be between 0 and 9.")

    parsed = urlparse(raw)
    if parsed.scheme.lower() not in ("http", "https", "rtsp"):
        raise ValueError("Stream URL must start with http://, https://, or rtsp:// (or be a device index 0-9).")

    host = (parsed.hostname or "").strip().lower()
    if not host:
        raise ValueError("Stream URL is missing a valid hostname or IP address.")

    if host in ("localhost", "127.0.0.1", "::1") or host.endswith(".local"):
        return raw

    try:
        ip_obj = ipaddress.ip_address(host)
        if ip_obj.is_loopback or ip_obj.is_private or ip_obj.is_link_local:
            return raw
    except ValueError:
        pass

    raise ValueError(
        "Only local/USB-tethered hosts (127.0.0.1, localhost, 192.168.x.x, 10.x.x.x, *.local) are allowed in offline mode."
    )


@dataclass
class PhoneCameraHub:
    """In-memory relay for USB-connected phone browser camera frames."""

    publisher_connected: bool = False
    camera_label: str = "Phone Camera (USB)"
    connected_at: str | None = None
    frames_received: int = 0
    flip_ai: bool = False
    watchers: set[WebSocket] = field(default_factory=set)

    def status_dict(self) -> dict[str, Any]:
        return {
            "publisher_connected": self.publisher_connected,
            "camera_label": self.camera_label,
            "connected_at": self.connected_at,
            "frames_received": self.frames_received,
            "watcher_count": len(self.watchers),
        }

    async def set_publisher(self, connected: bool, label: str | None = None) -> None:
        self.publisher_connected = connected
        if label:
            self.camera_label = label
        if connected:
            self.connected_at = time.strftime("%H:%M:%S")
            self.frames_received = 0
        else:
            self.connected_at = None
        await self.broadcast({"type": "phone_status", **self.status_dict()})

    async def broadcast(self, payload: dict[str, Any]) -> None:
        dead: list[WebSocket] = []
        for ws in list(self.watchers):
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.watchers.discard(ws)

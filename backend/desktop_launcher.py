"""
Windows Desktop Software Launcher for ASL Bridge (.exe entrypoint).
Runs the local FastAPI/Uvicorn backend, opens the ASL Bridge app window
in Edge/Chrome app mode (or default browser), and provides a clean native
Windows control window to reopen or quit the software.
"""

from __future__ import annotations

import multiprocessing
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
import tkinter as tk
import traceback
import urllib.request
import webbrowser
from pathlib import Path

import uvicorn

from backend.main import app


def _find_open_port(preferred: int = 8000) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if s.connect_ex(("127.0.0.1", preferred)) != 0:
            return preferred
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _find_chromium_app_browser() -> str | None:
    candidates = [
        Path(os.environ.get("PROGRAMFILES(X86)", "")) / "Microsoft/Edge/Application/msedge.exe",
        Path(os.environ.get("PROGRAMFILES", "")) / "Microsoft/Edge/Application/msedge.exe",
        Path(os.environ.get("PROGRAMFILES", "")) / "Google/Chrome/Application/chrome.exe",
        Path(os.environ.get("PROGRAMFILES(X86)", "")) / "Google/Chrome/Application/chrome.exe",
        Path(os.environ.get("LOCALAPPDATA", "")) / "Google/Chrome/Application/chrome.exe",
    ]
    for path in candidates:
        if path.is_file():
            return str(path)
    return None


def _open_app_window(url: str) -> None:
    browser_exe = _find_chromium_app_browser()
    if browser_exe:
        try:
            subprocess.Popen([browser_exe, f"--app={url}"])
            return
        except Exception:
            pass
    webbrowser.open(url)


def main() -> None:
    multiprocessing.freeze_support()
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")
    port = _find_open_port(8000)
    url = f"http://127.0.0.1:{port}"

    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", log_config=None)
    server = uvicorn.Server(config)

    root = tk.Tk()
    root.title("ASL Bridge")
    root.geometry("380x195")
    root.resizable(False, False)
    root.configure(bg="#f8fafc")

    status_var = tk.StringVar(value="Starting local AI models...")

    def _run_server() -> None:
        try:
            server.run()
        except Exception as exc:
            log_path = Path(tempfile.gettempdir()) / "ASLBridge.log"
            log_path.write_text(traceback.format_exc(), encoding="utf-8")
            root.after(0, lambda: status_var.set(f"Error: {exc}"))

    server_thread = threading.Thread(target=_run_server, daemon=True)
    server_thread.start()

    frame = tk.Frame(root, bg="#f8fafc", padx=18, pady=16)
    frame.pack(fill=tk.BOTH, expand=True)

    tk.Label(
        frame,
        text="ASL Bridge — Offline AI",
        font=("Segoe UI", 13, "bold"),
        fg="#0f172a",
        bg="#f8fafc",
    ).pack(anchor="w")

    tk.Label(
        frame,
        textvariable=status_var,
        font=("Segoe UI", 9),
        fg="#475569",
        bg="#f8fafc",
        pady=6,
    ).pack(anchor="w")

    tk.Label(
        frame,
        text=f"Local URL: {url}",
        font=("Consolas", 9),
        fg="#0284c7",
        bg="#f8fafc",
    ).pack(anchor="w")

    btn_row = tk.Frame(frame, bg="#f8fafc", pady=14)
    btn_row.pack(fill=tk.X)

    open_btn = tk.Button(
        btn_row,
        text="Open ASL Bridge",
        command=lambda: _open_app_window(url),
        bg="#0284c7",
        fg="#ffffff",
        activebackground="#0369a1",
        activeforeground="#ffffff",
        relief=tk.FLAT,
        font=("Segoe UI", 9, "bold"),
        padx=14,
        pady=6,
        cursor="hand2",
    )
    open_btn.pack(side=tk.LEFT)

    def _quit() -> None:
        server.should_exit = True
        root.destroy()

    tk.Button(
        btn_row,
        text="Quit",
        command=_quit,
        bg="#e2e8f0",
        fg="#1e293b",
        activebackground="#cbd5e1",
        relief=tk.FLAT,
        font=("Segoe UI", 9),
        padx=14,
        pady=6,
        cursor="hand2",
    ).pack(side=tk.RIGHT)

    def _wait_and_launch() -> None:
        health_url = f"{url}/api/health"
        ready = False
        for _ in range(80):
            try:
                with urllib.request.urlopen(health_url, timeout=1.0) as resp:
                    if resp.status == 200:
                        ready = True
                        break
            except Exception:
                time.sleep(0.25)

        if ready:
            root.after(0, lambda: status_var.set("Running 100% offline • Models & dictionary ready"))
            root.after(0, lambda: _open_app_window(url))
        else:
            root.after(0, lambda: status_var.set("Server started (click Open ASL Bridge)"))

    threading.Thread(target=_wait_and_launch, daemon=True).start()
    root.protocol("WM_DELETE_WINDOW", _quit)
    root.mainloop()
    server.should_exit = True


if __name__ == "__main__":
    main()

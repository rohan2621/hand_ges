"""
ASL Bridge FastAPI Application Entrypoint.
Runs 100% offline locally, serving REST/WebSocket inference APIs,
local verified sign dictionary media, and (when built) the bundled React SPA.
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from backend.api.dictionary import SignDictionaryService
from backend.api.routes import create_router
from backend.config import DICT_DIR, FRONTEND_DIST_DIR
from backend.inference.engine import ASLInferenceEngine

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)

engine = ASLInferenceEngine()
dictionary = SignDictionaryService()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    yield
    engine.close()


app = FastAPI(
    title="ASL Bridge — Offline AI ASL Communication System",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:8000",
        "http://localhost:8000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(create_router(engine, dictionary))

if DICT_DIR.exists():
    app.mount(
        "/dictionary-media",
        StaticFiles(directory=str(DICT_DIR)),
        name="dictionary-media",
    )

# Serve built React frontend in offline production mode
if FRONTEND_DIST_DIR.exists():
    assets_dir = FRONTEND_DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend-assets")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        if full_path.startswith(("api/", "dictionary-media/")):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = FRONTEND_DIST_DIR / full_path
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(FRONTEND_DIST_DIR / "index.html")

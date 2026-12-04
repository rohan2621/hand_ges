"""
Central configuration and offline filesystem paths for ASL Bridge backend.
"""

from __future__ import annotations

import sys
from pathlib import Path

if getattr(sys, "frozen", False):
    BASE_DIR = Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))
else:
    BASE_DIR = Path(__file__).resolve().parent.parent

MODELS_DIR = BASE_DIR / "model_weights"
DICT_DIR = BASE_DIR / "sign_dictionary"
FRONTEND_DIST_DIR = BASE_DIR / "frontend" / "dist"

DEFAULT_CONFIDENCE_THRESHOLD = 0.50
DEFAULT_DWELL_FRAMES = 6
DEFAULT_COOLDOWN_SECONDS = 2.0
DEFAULT_EMA_ALPHA = 0.45
DYNAMIC_SEQUENCE_LENGTH = 30

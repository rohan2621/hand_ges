"""
Offline Asset Downloader for ASL Bridge
Downloads:
1. Official Google MediaPipe Tasks models (.task)
2. Pretrained ONNX static ASL classifier (nocontextdoruk/asl-landmark-mlp)
3. Pretrained ONNX dynamic ASL classifier (thehackgamer/asl-sign-language-model)
4. Curated verified ASL dictionary videos from Voxel51/WLASL + dxli94/WLASL metadata
5. Verified ASL manual alphabet SVGs (A-Z) from Wikimedia Commons
"""

from __future__ import annotations

import hashlib
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
MODELS_DIR = ROOT_DIR / "model_weights"
DICT_DIR = ROOT_DIR / "sign_dictionary"
VIDEOS_DIR = DICT_DIR / "videos"
ALPHABET_DIR = DICT_DIR / "alphabet"

USER_AGENT = "ASLBridgeOfflineInstaller/1.0 (https://localhost; dev@aslbridge.local)"

MEDIAPIPE_MODELS = [
    {
        "name": "hand_landmarker",
        "path": MODELS_DIR / "mediapipe" / "hand_landmarker.task",
        "url": "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task",
        "license": "Apache-2.0",
        "source": "Google MediaPipe Tasks",
    },
    {
        "name": "pose_landmarker_lite",
        "path": MODELS_DIR / "mediapipe" / "pose_landmarker_lite.task",
        "url": "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task",
        "license": "Apache-2.0",
        "source": "Google MediaPipe Tasks",
    },
    {
        "name": "face_landmarker",
        "path": MODELS_DIR / "mediapipe" / "face_landmarker.task",
        "url": "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task",
        "license": "Apache-2.0",
        "source": "Google MediaPipe Tasks",
    },
]

ASL_MODELS = [
    {
        "id": "asl_static_mlp",
        "path": MODELS_DIR / "static_mlp" / "mlp_asl.onnx",
        "url": "https://huggingface.co/nocontextdoruk/asl-landmark-mlp/resolve/main/mlp_asl.onnx",
    },
    {
        "id": "asl_static_mlp_classes",
        "path": MODELS_DIR / "static_mlp" / "mlp_classes.json",
        "url": "https://huggingface.co/nocontextdoruk/asl-landmark-mlp/raw/main/mlp_classes.json",
    },
    {
        "id": "asl_static_mlp_license",
        "path": MODELS_DIR / "static_mlp" / "LICENSE",
        "url": "https://huggingface.co/nocontextdoruk/asl-landmark-mlp/raw/main/LICENSE",
    },
    {
        "id": "asl_dynamic_bigru",
        "path": MODELS_DIR / "dynamic_bigru" / "asl_model.onnx",
        "url": "https://huggingface.co/thehackgamer/asl-sign-language-model/resolve/main/asl_model.onnx",
    },
    {
        "id": "asl_dynamic_bigru_config",
        "path": MODELS_DIR / "dynamic_bigru" / "config.json",
        "url": "https://huggingface.co/thehackgamer/asl-sign-language-model/raw/main/config.json",
    },
    {
        "id": "asl_dynamic_bigru_labels",
        "path": MODELS_DIR / "dynamic_bigru" / "label_map.json",
        "url": "https://huggingface.co/thehackgamer/asl-sign-language-model/raw/main/label_map.json",
    },
]

# Curated verified everyday ASL glosses (includes all 25 dynamic model words + core communication words)
CURATED_WLASL_GLOSSES: dict[str, str] = {
    "hello": "hello.mp4",
    "thank you": "thank_you.mp4",
    "water": "water.mp4",
    "help": "help.mp4",
    "yes": "yes.mp4",
    "no": "no.mp4",
    "please": "please.mp4",
    "sorry": "sorry.mp4",
    "drink": "drink.mp4",
    "eat": "eat.mp4",
    "good": "good.mp4",
    "bad": "bad.mp4",
    "fine": "fine.mp4",
    "happy": "happy.mp4",
    "sad": "sad.mp4",
    "love": "love.mp4",
    "like": "like.mp4",
    "want": "want.mp4",
    "need": "need.mp4",
    "go": "go.mp4",
    "come": "come.mp4",
    "more": "more.mp4",
    "friend": "friend.mp4",
    "family": "family.mp4",
    "name": "name.mp4",
    "who": "who.mp4",
    "what": "what.mp4",
    "where": "where.mp4",
    "when": "when.mp4",
    "how": "how.mp4",
    "book": "book.mp4",
    "computer": "computer.mp4",
    "deaf": "deaf.mp4",
    "hearing": "hearing.mp4",
    "doctor": "doctor.mp4",
    "food": "food.mp4",
    "meet": "meet.mp4",
    "work": "work.mp4",
    "school": "school.mp4",
    "time": "time.mp4",
}


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def download_file(url: str, dest: Path, min_bytes: int = 16, retries: int = 3) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size >= min_bytes:
        return dest

    tmp = dest.with_suffix(dest.suffix + ".part")
    last_err: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=45) as resp:
                data = resp.read()
            if len(data) < min_bytes:
                raise ValueError(f"Downloaded file too small ({len(data)} bytes) from {url}")
            tmp.write_bytes(data)
            tmp.replace(dest)
            return dest
        except urllib.error.HTTPError as exc:
            last_err = exc
            if tmp.exists():
                tmp.unlink(missing_ok=True)
            if attempt < retries:
                retry_after = exc.headers.get("Retry-After") if exc.headers else None
                delay = float(retry_after) if retry_after and retry_after.isdigit() else (2.5 * attempt)
                time.sleep(delay)
        except Exception as exc:
            last_err = exc
            if tmp.exists():
                tmp.unlink(missing_ok=True)
            if attempt < retries:
                time.sleep(2.0 * attempt)
    raise RuntimeError(f"Failed to download {url}: {last_err}")


def fetch_json(url: str) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def download_models() -> dict[str, Any]:
    print("[1/4] Downloading MediaPipe Tasks models...")
    mp_manifest = []
    for item in MEDIAPIPE_MODELS:
        p = download_file(item["url"], item["path"], min_bytes=100_000)
        mp_manifest.append({
            "name": item["name"],
            "file": str(p.relative_to(ROOT_DIR)).replace("\\", "/"),
            "size_bytes": p.stat().st_size,
            "sha256": sha256_file(p),
            "license": item["license"],
            "source": item["source"],
            "url": item["url"],
        })
        print(f"  OK {item['name']} ({p.stat().st_size / 1e6:.2f} MB)")

    print("[2/4] Downloading pretrained ASL ONNX models...")
    for item in ASL_MODELS:
        min_b = 1000 if str(item["path"]).endswith(".onnx") else 10
        p = download_file(item["url"], item["path"], min_bytes=min_b)
        print(f"  OK {p.name} ({p.stat().st_size / 1024:.1f} KB)")

    manifest = {
        "mediapipe": mp_manifest,
        "models": [
            *(
                [
                    {
                        "id": "static_asl_multids",
                        "name": "ASL Multi-Dataset ResMLP (Static A-Z, 0-9)",
                        "type": "static",
                        "framework": "onnxruntime",
                        "repository": "Local ONNX trained on Hnam25 (MIT) + Marxulia ASL (CC0/HF)",
                        "license": "MIT",
                        "model_file": "model_weights/static_multids/static_asl_multids.onnx",
                        "classes_file": "model_weights/static_multids/classes.json",
                        "input_shape": [1, 63],
                        "num_classes": 36,
                        "sha256": sha256_file(MODELS_DIR / "static_multids" / "static_asl_multids.onnx"),
                        "notes": "Cross-dataset canonicalized ResMLP (96.74% Hnam25 P9 test, 96.57% Marxulia held-out test).",
                    }
                ]
                if (MODELS_DIR / "static_multids" / "static_asl_multids.onnx").exists()
                else []
            ),
            {
                "id": "static_asl_mlp",
                "name": "ASL Landmark MLP (Static A-Z, 0-9)",
                "type": "static",
                "framework": "onnxruntime",
                "repository": "https://huggingface.co/nocontextdoruk/asl-landmark-mlp",
                "license": "CC-BY-NC-4.0",
                "model_file": "model_weights/static_mlp/mlp_asl.onnx",
                "classes_file": "model_weights/static_mlp/mlp_classes.json",
                "input_shape": [1, 63],
                "num_classes": 36,
                "sha256": sha256_file(MODELS_DIR / "static_mlp" / "mlp_asl.onnx"),
                "notes": "21 MediaPipe hand landmarks (x,y,z), wrist-centered and normalized by ||L9 - L0||.",
            },
            {
                "id": "dynamic_asl_bigru",
                "name": "ASL Conv1D-BiGRU (Dynamic 25 Words)",
                "type": "dynamic",
                "framework": "onnxruntime",
                "repository": "https://huggingface.co/thehackgamer/asl-sign-language-model",
                "license": "Open-source Hugging Face weights (check repository card)",
                "model_file": "model_weights/dynamic_bigru/asl_model.onnx",
                "config_file": "model_weights/dynamic_bigru/config.json",
                "classes_file": "model_weights/dynamic_bigru/label_map.json",
                "input_shape": [1, 30, 126],
                "num_classes": 25,
                "sha256": sha256_file(MODELS_DIR / "dynamic_bigru" / "asl_model.onnx"),
                "notes": "30-frame sequence of left+right MediaPipe hand landmarks (21*3*2=126), wrist-centered & palm-scale normalized.",
            },
        ],
    }
    manifest_path = MODELS_DIR / "models_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


def download_verified_dictionary() -> None:
    print("[3/4] Downloading verified WLASL dictionary videos...")
    VIDEOS_DIR.mkdir(parents=True, exist_ok=True)
    ALPHABET_DIR.mkdir(parents=True, exist_ok=True)

    meta_path = DICT_DIR / "metadata.json"
    if meta_path.exists():
        try:
            existing = json.loads(meta_path.read_text(encoding="utf-8"))
            all_videos_present = all((VIDEOS_DIR / e["video_file"]).exists() for e in existing.get("signs", []))
            all_alpha_present = all((ALPHABET_DIR / f"{ch}.svg").exists() for ch in "ABCDEFGHIJKLMNOPQRSTUVWXYZ")
            if existing.get("signs") and all_videos_present and all_alpha_present:
                print("  Verified dictionary and alphabet assets already present locally.")
                return
        except Exception:
            pass

    hf_info = fetch_json("https://huggingface.co/api/datasets/Voxel51/WLASL")
    mp4_map: dict[str, str] = {}
    for sibling in hf_info.get("siblings", []):
        rf = sibling.get("rfilename", "")
        if rf.endswith(".mp4"):
            vid = rf.rsplit("/", 1)[-1].replace(".mp4", "")
            mp4_map[vid] = rf

    wlasl_entries = fetch_json("https://raw.githubusercontent.com/dxli94/WLASL/master/start_kit/WLASL_v0.3.json")
    gloss_lookup = {entry["gloss"].lower(): entry for entry in wlasl_entries}

    signs_meta = []
    for word, filename in CURATED_WLASL_GLOSSES.items():
        entry = gloss_lookup.get(word)
        if not entry:
            print(f"  WARN gloss '{word}' not found in WLASL_v0.3.json")
            continue

        chosen_inst = None
        chosen_repo_path = None
        for inst in entry.get("instances", []):
            vid = str(inst["video_id"]).zfill(5)
            if vid in mp4_map:
                chosen_inst = inst
                chosen_repo_path = mp4_map[vid]
                break

        if not chosen_inst or not chosen_repo_path:
            print(f"  WARN no available MP4 for '{word}'")
            continue

        dest = VIDEOS_DIR / filename
        url = f"https://huggingface.co/datasets/Voxel51/WLASL/resolve/main/{chosen_repo_path}"
        download_file(url, dest, min_bytes=5_000)
        signs_meta.append({
            "word": word,
            "gloss": word.upper(),
            "video_file": filename,
            "source_dataset": "WLASL (Voxel51/WLASL verified mirror)",
            "source_video_id": str(chosen_inst["video_id"]).zfill(5),
            "source_signer_id": chosen_inst.get("signer_id"),
            "split": chosen_inst.get("split"),
            "license": "C-UDA (Computational Use of Data Agreement - Academic/Research)",
            "size_bytes": dest.stat().st_size,
        })
        print(f"  OK {word:10s} -> {filename} ({dest.stat().st_size / 1024:.1f} KB)")

    print("[4/4] Downloading verified Wikimedia ASL manual alphabet SVGs (A-Z)...")
    # Batch query via Wikipedia imageinfo API to avoid rate limits
    titles = "|".join(f"File:Sign language {ch}.svg" for ch in "ABCDEFGHIJKLMNOPQRSTUVWXYZ")
    api_url = (
        "https://commons.wikimedia.org/w/api.php?action=query&prop=imageinfo"
        f"&iiprop=url&titles={urllib.parse.quote(titles)}&format=json"
    )
    wiki_data = fetch_json(api_url)
    pages = wiki_data.get("query", {}).get("pages", {})
    letter_urls: dict[str, str] = {}
    for page in pages.values():
        title = page.get("title", "")
        if "Sign language " in title and title.endswith(".svg"):
            letter = title.split("Sign language ")[1][0].upper()
            info_list = page.get("imageinfo", [])
            if info_list:
                letter_urls[letter] = info_list[0]["url"]

    alphabet_meta = []
    for ch in "ABCDEFGHIJKLMNOPQRSTUVWXYZ":
        url = letter_urls.get(ch)
        if not url:
            raise RuntimeError(f"Missing Wikimedia URL for ASL letter {ch}")
        dest = ALPHABET_DIR / f"{ch}.svg"
        if not dest.exists() or dest.stat().st_size < 200:
            download_file(url, dest, min_bytes=200, retries=5)
            time.sleep(1.0)
        alphabet_meta.append({
            "letter": ch,
            "file": f"{ch}.svg",
            "source": f"Wikimedia Commons (File:Sign language {ch}.svg)",
            "license": "Public Domain / CC-BY-SA",
        })
    print(f"  OK Downloaded {len(alphabet_meta)} ASL alphabet SVGs.")

    dictionary_metadata = {
        "version": "1.0.0",
        "disclaimer": (
            "Dictionary lookup maps English tokens to verified WLASL word-level sign clips "
            "or ASL manual alphabet fingerspelling. Word-by-word substitution is NOT full ASL "
            "grammatical translation."
        ),
        "signs": signs_meta,
        "alphabet": alphabet_meta,
    }
    meta_path.write_text(json.dumps(dictionary_metadata, indent=2), encoding="utf-8")


def main() -> int:
    try:
        download_models()
        download_verified_dictionary()
        print("All offline models and verified dictionary assets downloaded successfully.")
        return 0
    except Exception as exc:
        print(f"ERROR during asset download: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

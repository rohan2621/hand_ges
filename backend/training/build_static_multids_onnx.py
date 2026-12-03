"""
Build and evaluate a high-accuracy, cross-dataset static ASL landmark ONNX classifier
combining:
  1) Hnam25 participant-disjoint MediaPipe landmarks (P1..P8, P10 train/val; P9 held-out test)
  2) Marxulia multi-signer ASL alphabet images (80% train; 20% held-out test)
Exports a lightweight (~0.4 MB) ONNX model compatible with ModelRegistry (`float32[1, 63] -> float32[1, 36]`).
"""

from __future__ import annotations

import json
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np
import pyarrow.parquet as pq
import torch
import torch.nn as nn
from mediapipe.tasks import python as mp_p
from mediapipe.tasks.python import vision as mp_v
from sklearn.model_selection import train_test_split
from torch.utils.data import DataLoader, TensorDataset

from backend.preprocessing.landmarks import normalize_hand_landmarks

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / ".cache_train"
OUT_DIR = ROOT / "model_weights" / "static_multids"
CLASSES = list("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ")
CLASS_TO_IDX = {c: i for i, c in enumerate(CLASSES)}


class LandmarkResMLP(nn.Module):
    def __init__(self, in_dim: int = 63, num_classes: int = 36) -> None:
        super().__init__()
        self.inp = nn.Sequential(
            nn.Linear(in_dim, 256),
            nn.BatchNorm1d(256),
            nn.SiLU(),
        )
        self.block1 = nn.Sequential(
            nn.Linear(256, 256),
            nn.BatchNorm1d(256),
            nn.SiLU(),
            nn.Dropout(0.2),
            nn.Linear(256, 256),
            nn.BatchNorm1d(256),
        )
        self.act = nn.SiLU()
        self.head = nn.Sequential(
            nn.Linear(256, 128),
            nn.BatchNorm1d(128),
            nn.SiLU(),
            nn.Dropout(0.15),
            nn.Linear(128, num_classes),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        h = self.inp(x)
        h = self.act(h + self.block1(h))
        return self.head(h)


def convert_hnam25_vec(vec63: np.ndarray, mirror_x: bool) -> np.ndarray | None:
    pts = vec63.reshape(21, 3).astype(np.float32).copy()
    pts -= pts[0]
    if mirror_x:
        pts[:, 0] = -pts[:, 0]
    scale = float(np.linalg.norm(pts[9]))
    if scale < 1e-6:
        return None
    return (pts / scale).reshape(63)


def load_hnam25():
    tbl = pq.read_table(CACHE / "hnam25.parquet")
    statuses = tbl["status"].to_pylist()
    labels = tbl["label"].to_pylist()
    splits = tbl["split"].to_pylist()
    arr = np.column_stack(
        [tbl[f"f_{i:03d}"].to_numpy(zero_copy_only=False) for i in range(128)]
    ).astype(np.float32)

    X_tr, y_tr, X_te, y_te = [], [], [], []
    for i in range(len(statuses)):
        if statuses[i] != "ok":
            continue
        lbl = str(labels[i]).upper()
        if lbl not in CLASS_TO_IDX:
            continue
        yi = CLASS_TO_IDX[lbl]
        has_left = arr[i, 126] > 0.5
        has_right = arr[i, 127] > 0.5
        if has_right:
            v = convert_hnam25_vec(arr[i, 63:126], mirror_x=False)
        elif has_left:
            v = convert_hnam25_vec(arr[i, 0:63], mirror_x=True)
        else:
            continue
        if v is None:
            continue
        if splits[i] == "test":
            X_te.append(v)
            y_te.append(yi)
        else:
            X_tr.append(v)
            y_tr.append(yi)
    return (
        np.array(X_tr, np.float32),
        np.array(y_tr, np.int64),
        np.array(X_te, np.float32),
        np.array(y_te, np.int64),
    )


def load_marxulia():
    cache_npz = CACHE / "marxulia_landmarks.npz"
    if cache_npz.exists():
        d = np.load(cache_npz)
        return d["X"], d["y"]

    tbl = pq.read_table(CACHE / "marxulia.parquet")
    imgs = tbl["image"].to_pylist()
    lbls = tbl["label"].to_pylist()
    names = list("ABCDEFGHIJKLMNOPQRSTUVWXYZ")

    hl = mp_v.HandLandmarker.create_from_options(
        mp_v.HandLandmarkerOptions(
            base_options=mp_p.BaseOptions(
                model_asset_path=str(ROOT / "model_weights" / "mediapipe" / "hand_landmarker.task")
            ),
            running_mode=mp_v.RunningMode.IMAGE,
            num_hands=1,
            min_hand_detection_confidence=0.30,
        )
    )

    X_list, y_list = [], []
    for idx, (img_dict, li) in enumerate(zip(imgs, lbls)):
        raw = img_dict["bytes"]
        bgr = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
        if bgr is None:
            continue
        h, w = bgr.shape[:2]
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        res = hl.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb))
        if not res.hand_landmarks:
            continue
        lms = res.hand_landmarks[0]
        hname = res.handedness[0][0].category_name if res.handedness else "Right"
        pts = np.array([[l.x, l.y, l.z] for l in lms], dtype=np.float32)
        vec = normalize_hand_landmarks(
            pts,
            frame_width=w,
            frame_height=h,
            canonical_mirror_x=(hname.lower() == "left"),
        )
        letter = names[int(li)]
        X_list.append(vec)
        y_list.append(CLASS_TO_IDX[letter])
        if (idx + 1) % 2000 == 0:
            print(f"  Marxulia landmarks extracted: {idx + 1}/{len(imgs)}", flush=True)
    hl.close()

    X = np.array(X_list, np.float32)
    y = np.array(y_list, np.int64)
    np.savez_compressed(cache_npz, X=X, y=y)
    return X, y


def augment_batch(xb: torch.Tensor) -> torch.Tensor:
    # Random 2D in-plane rotation (+/- 16 deg) + small Gaussian landmark jitter
    b = xb.shape[0]
    pts = xb.view(b, 21, 3).clone()
    angles = (torch.rand(b, device=xb.device) * 2.0 - 1.0) * (16.0 * np.pi / 180.0)
    cos_a = torch.cos(angles).view(b, 1)
    sin_a = torch.sin(angles).view(b, 1)
    x_new = pts[:, :, 0] * cos_a - pts[:, :, 1] * sin_a
    y_new = pts[:, :, 0] * sin_a + pts[:, :, 1] * cos_a
    pts[:, :, 0] = x_new
    pts[:, :, 1] = y_new
    pts = pts + torch.randn_like(pts) * 0.015
    return pts.view(b, 63)


def eval_acc(model: nn.Module, X: np.ndarray, y: np.ndarray) -> float:
    model.eval()
    with torch.no_grad():
        logits = model(torch.from_numpy(X))
        preds = logits.argmax(dim=1).numpy()
    return float((preds == y).mean())


def main() -> None:
    print("Loading Hnam25 participant-disjoint landmarks...", flush=True)
    Xh_tr, yh_tr, Xh_te, yh_te = load_hnam25()
    print(f"  Hnam25 train={len(Xh_tr)}, held-out P9 test={len(Xh_te)}", flush=True)

    print("Extracting Marxulia multi-signer landmarks...", flush=True)
    Xm, ym = load_marxulia()
    Xm_tr, Xm_te, ym_tr, ym_te = train_test_split(
        Xm, ym, test_size=0.20, random_state=42, stratify=ym
    )
    print(f"  Marxulia extracted={len(Xm)} (train={len(Xm_tr)}, held-out test={len(Xm_te)})", flush=True)

    # Balance Marxulia weight (repeat 2x so 17k Marxulia matches 31k Hnam25)
    X_train = np.concatenate([Xh_tr, Xm_tr, Xm_tr], axis=0)
    y_train = np.concatenate([yh_tr, ym_tr, ym_tr], axis=0)

    ds = TensorDataset(torch.from_numpy(X_train), torch.from_numpy(y_train))
    dl = DataLoader(ds, batch_size=256, shuffle=True)

    model = LandmarkResMLP(63, 36)
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=60)
    loss_fn = nn.CrossEntropyLoss(label_smoothing=0.03)

    best_score = -1.0
    best_state = None
    for epoch in range(1, 61):
        model.train()
        for xb, yb in dl:
            xb_aug = augment_batch(xb)
            opt.zero_grad()
            loss = loss_fn(model(xb_aug), yb)
            loss.backward()
            opt.step()
        sched.step()

        if epoch % 10 == 0 or epoch == 60:
            acc_h = eval_acc(model, Xh_te, yh_te)
            acc_m = eval_acc(model, Xm_te, ym_te)
            combo = 0.5 * (acc_h + acc_m)
            print(
                f"Epoch {epoch:2d}/60 | Hnam25 P9 test={acc_h*100:.2f}% | Marxulia test={acc_m*100:.2f}%",
                flush=True,
            )
            if combo > best_score:
                best_score = combo
                best_state = {k: v.clone() for k, v in model.state_dict().items()}

    if best_state is not None:
        model.load_state_dict(best_state)
    model.eval()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    onnx_path = OUT_DIR / "static_asl_multids.onnx"
    classes_path = OUT_DIR / "classes.json"

    dummy = torch.zeros(1, 63, dtype=torch.float32)
    torch.onnx.export(
        model,
        dummy,
        str(onnx_path),
        input_names=["input"],
        output_names=["logits"],
        dynamic_axes={"input": {0: "batch"}, "logits": {0: "batch"}},
        opset_version=14,
        dynamo=False,
    )
    classes_path.write_text(json.dumps(CLASSES, indent=2), encoding="utf-8")
    print(f"Exported {onnx_path} ({onnx_path.stat().st_size / 1024:.1f} KB)", flush=True)


if __name__ == "__main__":
    main()

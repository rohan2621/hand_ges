"""
Optional Lightweight Custom Landmark Classifier Training Pipeline.
Allows users or developers to record/collect normalized MediaPipe hand landmarks
(.npz samples) and export a custom ONNX classifier compatible with ModelRegistry.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np


def train_nearest_centroid_or_mlp(dataset_npz: Path, output_dir: Path) -> None:
    """
    Example offline trainer scaffold for custom landmark datasets.
    Expects an .npz file containing:
      - X: float32 array of shape (N, 63) wrist-centered palm-normalized landmarks
      - y: int64 class indices (N,)
      - classes: list of class names
    Requires PyTorch + onnx only when training a custom neural network.
    """
    try:
        import torch
        import torch.nn as nn
    except ImportError as exc:
        raise RuntimeError(
            "PyTorch is not installed in the lean runtime environment. "
            "Install CPU PyTorch (`pip install torch --index-url https://download.pytorch.org/whl/cpu`) "
            "to run custom landmark training."
        ) from exc

    data = np.load(dataset_npz, allow_pickle=True)
    X = data["X"].astype(np.float32)
    y = data["y"].astype(np.int64)
    classes = [str(c) for c in data["classes"].tolist()]

    model = nn.Sequential(
        nn.Linear(63, 128),
        nn.BatchNorm1d(128),
        nn.ReLU(),
        nn.Dropout(0.2),
        nn.Linear(128, 64),
        nn.ReLU(),
        nn.Linear(64, len(classes)),
    )

    optimizer = torch.optim.AdamW(model.parameters(), lr=1e-3)
    loss_fn = nn.CrossEntropyLoss()
    xt = torch.from_numpy(X)
    yt = torch.from_numpy(y)

    model.train()
    for _epoch in range(60):
        optimizer.zero_grad()
        logits = model(xt)
        loss = loss_fn(logits, yt)
        loss.backward()
        optimizer.step()

    model.eval()
    output_dir.mkdir(parents=True, exist_ok=True)
    onnx_path = output_dir / "custom_static_asl.onnx"
    classes_path = output_dir / "custom_classes.json"

    dummy = torch.zeros(1, 63, dtype=torch.float32)
    torch.onnx.export(
        model,
        dummy,
        str(onnx_path),
        input_names=["input"],
        output_names=["logits"],
        dynamic_axes={"input": {0: "batch"}, "logits": {0: "batch"}},
        opset_version=14,
    )
    classes_path.write_text(json.dumps(classes, indent=2), encoding="utf-8")
    print(f"Exported custom ONNX model to {onnx_path}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train a lightweight custom ASL landmark ONNX model.")
    parser.add_argument("--dataset", type=Path, required=True, help="Path to .npz landmark dataset")
    parser.add_argument("--out", type=Path, default=Path("model_weights/custom_static"), help="Output directory")
    args = parser.parse_args()
    train_nearest_centroid_or_mlp(args.dataset, args.out)

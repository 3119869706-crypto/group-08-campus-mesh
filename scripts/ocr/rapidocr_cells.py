#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""OCR individual timetable cells with RapidOCR (PaddleOCR ONNX models).

Node detects green course cells, then sends the image and cell boxes here.
This helper only prints one JSON object to stdout; diagnostics go to stderr.
"""
import base64
import io
import json
import sys

from PIL import Image
from rapidocr_onnxruntime import RapidOCR


def main() -> None:
    payload = json.load(sys.stdin)
    image = Image.open(io.BytesIO(base64.b64decode(payload["image"]))).convert("RGB")
    cells = payload.get("cells", [])
    engine = RapidOCR()
    results = []
    for cell in cells:
        x = int(cell["x"])
        y = int(cell["y"])
        w = int(cell["width"])
        h = int(cell["height"])
        crop = image.crop((x, y, x + w, y + h))
        # The course text is small; 3x upscale is important for Chinese characters.
        crop = crop.resize((max(1, w * 3), max(1, h * 3)), Image.Resampling.LANCZOS)
        try:
            output, _ = engine(crop)
            lines = [item[1] for item in output] if output else []
            results.append("\n".join(line for line in lines if line))
        except Exception:
            results.append("")
    json.dump({"results": results}, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()

"""Makes worn copies of figures: heavily compressed, scanned a little crooked, and photographed in uneven light.
usage: python fixtures/looks.py OUTDIR FIGURE.png...   (needs numpy and opencv)"""
import sys
from pathlib import Path

import cv2
import numpy as np

out, files = Path(sys.argv[1]), sys.argv[2:]
out.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(4)


def jpeg(im, quality):
    return cv2.imdecode(cv2.imencode(".jpg", np.clip(im, 0, 255).astype("uint8"), [cv2.IMWRITE_JPEG_QUALITY, quality])[1], 1)


for f in files:
    im, name = cv2.imread(f), Path(f).stem
    page = cv2.copyMakeBorder(im, 30, 30, 30, 30, cv2.BORDER_CONSTANT, value=(250, 250, 250))
    h, w = page.shape[:2]
    turn = cv2.getRotationMatrix2D((w / 2, h / 2), 0.6, 1)
    scan = cv2.warpAffine(page, turn, (w, h), borderValue=(250, 250, 250)).astype(float)
    scan = cv2.GaussianBlur(scan, (0, 0), 0.7) * [0.97, 0.985, 1.0] + rng.normal(0, 4, page.shape)
    lens = cv2.getPerspectiveTransform(np.float32([[0, 0], [w, 0], [w, h], [0, h]]), np.float32([[14, 10], [w - 8, 2], [w - 2, h - 12], [4, h - 3]]))
    photo = cv2.warpPerspective(page, lens, (w, h), borderValue=(90, 100, 110)).astype(float)
    y, x = np.mgrid[0:h, 0:w]
    light = 1.0 - 0.22 * (x / w) - 0.10 * (y / h)
    photo = cv2.GaussianBlur(photo, (0, 0), 0.9) * light[..., None] * [0.90, 0.96, 1.0] + rng.normal(0, 5, page.shape)
    for look, copy in {"jpeg": jpeg(im, 35), "scan": jpeg(scan, 75), "photo": jpeg(photo, 80)}.items():
        cv2.imwrite(str(out / f"{name}-{look}.png"), copy)

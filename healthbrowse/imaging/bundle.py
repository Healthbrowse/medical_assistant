"""Pinned MONAI Model Zoo inference inside a MONAI Deploy application graph."""
import hashlib
import os
from pathlib import Path
from functools import lru_cache
import torch
import numpy as np
from monai.bundle import ConfigParser
from monai.deploy.core import Application, Operator

BUNDLE = "spleen_ct_segmentation"
VERSION = "0.6.1"
REVISION = "8c4da75225ff7cb30292729dd704cceccae5413c"
HASHES = {"configs/inference.json": "c450895205c6a04cdd7eb511a8aa0ee144ecc36199a77a0da45b3bfd2cffb17f",
          "models/model.pt": "502c312893994ec071a85c4f2e7d83a43f7789969faa73dae62f1291177f50fe"}


@lru_cache(maxsize=1)
def load_bundle():
    folder = Path(os.environ.get("MONAI_BUNDLE_DIR", "/opt/bundle"))
    for name, expected in HASHES.items():
        if hashlib.sha256((folder/name).read_bytes()).hexdigest() != expected:
            raise RuntimeError("Bundle integrity check failed")
    parser = ConfigParser()
    parser.read_config(str(folder/"configs/inference.json"))
    network = parser.get_parsed_content("network_def").eval()
    weights = torch.load(folder/"models/model.pt", map_location="cpu", weights_only=True)
    network.load_state_dict(weights)
    parser["inferer#sw_batch_size"] = 1
    return network, parser.get_parsed_content("preprocessing"), parser.get_parsed_content("inferer")


class SpleenVolume(Operator):
    def compute(self, op_input, op_output, context):
        network, preprocess, infer = load_bundle()
        image = preprocess({"image": str(self.path)})["image"]
        with torch.inference_mode():
            mask = infer(image.unsqueeze(0), network).argmax(1)
        # Voxel count and determinant refer to the same resampled prediction grid.
        voxel_ml = abs(float(np.linalg.det(image.affine.cpu().numpy()[:3,:3]))) / 1000
        self.result = {"kind": "spleen_ct", "bundle": BUNDLE, "version": VERSION,
                       "volumeMl": round(float(mask.count_nonzero())*voxel_ml, 3)}


class SpleenApp(Application):
    def compose(self):
        self.operator = SpleenVolume()
        self.add_operator(self.operator)


def run_study(path):
    app = SpleenApp(path=__file__)
    app.operator.path = path
    app.run(input=str(path.parent), output=str(path.parent), workdir=str(path.parent), model=str(path.parent/"unused-model"))
    return app.operator.result

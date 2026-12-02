"""Run only when building the private service, never during a file upload."""
from hashlib import sha256
from pathlib import Path
import os
from urllib.request import urlopen
from bundle import HASHES, REVISION

root = Path(os.environ.get("MONAI_BUNDLE_DIR", "/opt/bundle"))
artifacts = {
    **HASHES,
    "LICENSE": "c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4",
    "docs/data_license.txt": "590f0866b9561554a3fbb857ddcea9835eb7b80f104a5d926c2502fd86790163",
}
for name, digest in artifacts.items():
    target = root/name
    target.parent.mkdir(parents=True, exist_ok=True)
    url = f"https://huggingface.co/MONAI/spleen_ct_segmentation/resolve/{REVISION}/{name}"
    with urlopen(url, timeout=120) as stream:
        raw = stream.read(25_000_001)
    if sha256(raw).hexdigest() != digest:
        raise SystemExit("Unexpected bundle digest")
    target.write_bytes(raw)

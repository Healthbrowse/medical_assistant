"""Private HTTP adapter for credential OCR and a CPU MONAI Deploy application."""
import asyncio
import hmac
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
import nibabel as nib
from documents import read_document, license_fields, report_features
from volumes import sanitized_volume

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
capacity = asyncio.Semaphore(1)
ERROR = {"error": "Private research request could not be processed."}


def process(path, raw, mime, study):
    if path == "license":
        text, _ = read_document(raw, mime, True)
        return {"parsed": True, "fields": license_fields(text)}
    if mime in ("application/pdf", "image/png", "image/jpeg"):
        return report_features(raw, mime)
    if study != "abdominal-ct" or mime not in ("application/dicom", "application/zip", "application/nifti"):
        raise ValueError("Unsupported study or representation")
    if mime == "application/dicom":
        import pydicom
        import io
        from volumes import PRIVATE_TAGS
        ds = pydicom.dcmread(io.BytesIO(raw), stop_before_pixels=True)
        if (ds.Modality != "CT" or ds.SOPClassUID != "1.2.840.10008.5.1.4.1.1.2" or
                ds.get("PatientIdentityRemoved") != "YES" or ds.get("BurnedInAnnotation") != "NO" or
                any(e.tag.is_private or ((e.keyword in PRIVATE_TAGS or e.VR == "PN") and e.value) for e in ds.iterall())):
            raise ValueError("Unsupported slice")
        return {"kind": "ct_slice"}
    from bundle import run_study
    image = sanitized_volume(raw, "dicom" if mime == "application/zip" else "nifti")
    with TemporaryDirectory(prefix="study-") as temp:
        filename = Path(temp)/"volume.nii"
        nib.save(image, filename)
        return run_study(filename)


@app.post("/{operation}")
async def handle(operation: str, request: Request):
    token = os.environ.get("MONAI_SERVICE_TOKEN", "")
    if not token or not hmac.compare_digest(request.headers.get("authorization", "").encode(), ("Bearer "+token).encode()):
        return JSONResponse(ERROR, 403)
    if operation not in ("license", "study"):
        return JSONResponse(ERROR, 404)
    if capacity.locked():
        return JSONResponse(ERROR, 429)
    limit = (4 if operation == "license" else 24)*1024*1024
    async with capacity:
        raw = bytearray()
        async for chunk in request.stream():
            if len(raw)+len(chunk) > limit:
                return JSONResponse(ERROR, 413)
            raw.extend(chunk)
        try:
            data = await asyncio.to_thread(process, operation, bytes(raw), request.headers.get("content-type"), request.headers.get("x-study"))
            return JSONResponse(data, headers={"Cache-Control": "no-store"})
        except (OSError, ValueError, KeyError, AttributeError):
            return JSONResponse(ERROR, 422)
        except Exception:
            # Parser errors may contain identifiable metadata. Never log inputs or exceptions.
            return JSONResponse(ERROR, 503)

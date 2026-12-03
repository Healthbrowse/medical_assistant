"""Convert only a bounded 3D abdominal CT volume into a fresh image without source headers."""
import gzip
import io
import zipfile
import nibabel as nib
import numpy as np
import pydicom

MAX_BYTES = 64 * 1024 * 1024
MAX_VOXELS = 12_000_000
PRIVATE_TAGS = {"PatientName", "PatientID", "PatientBirthDate", "AccessionNumber", "InstitutionName",
                "ReferringPhysicianName", "StudyID", "OtherPatientIDs", "PatientAddress"}


def bounded(stream, limit=MAX_BYTES):
    raw = stream.read(limit + 1)
    if len(raw) > limit:
        raise ValueError("Expanded file too large")
    return raw


def check_shape(shape):
    if len(shape) != 3 or min(shape) < 2 or max(shape) > 1024 or int(np.prod(shape, dtype=object)) > MAX_VOXELS:
        raise ValueError("Unsupported volume shape")


def dicom_volume(raw):
    if not raw.startswith(b"PK"):
        raise ValueError("Supply a ZIP containing a complete classic CT series")
    slices = []
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        files = [f for f in archive.infolist() if not f.is_dir()]
        if not 2 <= len(files) <= 1024 or sum(f.file_size for f in files) > MAX_BYTES:
            raise ValueError("Invalid series size")
        expanded = 0
        for file in files:
            with archive.open(file) as stream:
                part = bounded(stream, MAX_BYTES - expanded)
            expanded += len(part)
            ds = pydicom.dcmread(io.BytesIO(part))
            if (ds.Modality != "CT" or ds.SOPClassUID != "1.2.840.10008.5.1.4.1.1.2" or
                    ds.get("PatientIdentityRemoved") != "YES" or ds.get("BurnedInAnnotation") != "NO" or
                    any(e.tag.is_private or ((e.keyword in PRIVATE_TAGS or e.VR == "PN") and e.value) for e in ds.iterall())):
                raise ValueError("Unsupported or identifiable DICOM")
            if (ds.file_meta.TransferSyntaxUID.is_compressed or ds.get("NumberOfFrames", 1) != 1 or
                    ds.SamplesPerPixel != 1 or ds.BitsAllocated != 16 or ds.Rows*ds.Columns*len(files) > MAX_VOXELS):
                raise ValueError("Unsupported CT encoding")
            slices.append(ds)
    first = slices[0]
    ori = np.array(first.ImageOrientationPatient, dtype=float).reshape(2, 3)
    normal = np.cross(*ori)
    spacing = np.array(first.PixelSpacing, dtype=float)
    if not np.allclose(ori @ ori.T, np.eye(2), atol=1e-4) or np.min(spacing) <= 0:
        raise ValueError("Invalid CT orientation")
    for ds in slices:
        if (ds.SeriesInstanceUID != first.SeriesInstanceUID or ds.FrameOfReferenceUID != first.FrameOfReferenceUID
                or ds.Rows != first.Rows or ds.Columns != first.Columns or not np.allclose(ds.PixelSpacing, spacing)
                or not np.allclose(ds.ImageOrientationPatient, ori.flatten(), atol=1e-4)):
            raise ValueError("Inconsistent geometry")
    slices.sort(key=lambda ds: float(normal @ np.array(ds.ImagePositionPatient, dtype=float)))
    positions = np.array([ds.ImagePositionPatient for ds in slices], dtype=float)
    steps = np.diff(positions, axis=0)
    if steps[0] @ normal < 0.1 or not np.allclose(steps, steps[0], atol=0.05):
        raise ValueError("Irregular or missing CT slices")
    pixels = np.stack([ds.pixel_array.astype(np.float32)*float(ds.RescaleSlope)+float(ds.RescaleIntercept) for ds in slices], axis=-1)
    affine = np.eye(4)
    affine[:3, :3] = np.column_stack((ori[1]*spacing[0], ori[0]*spacing[1], steps[0]))
    affine[:3, 3] = positions[0]
    return nib.Nifti1Image(pixels, np.diag([-1., -1., 1., 1.]) @ affine)


def sanitized_volume(raw, kind):
    if kind == "dicom":
        image = dicom_volume(raw)
    else:
        if raw.startswith(b"\x1f\x8b"):
            with gzip.GzipFile(fileobj=io.BytesIO(raw)) as stream:
                raw = bounded(stream)
        if len(raw) < 352 or raw[344:348] != b"n+1\x00" or raw[348:352] != bytes(4):
            raise ValueError("Only single-file NIfTI-1 without extensions")
        header = nib.Nifti1Header.from_fileobj(io.BytesIO(raw))
        check_shape(header.get_data_shape())
        if header.get_xyzt_units()[0] != "mm" or (not int(header["qform_code"]) and not int(header["sform_code"])):
            raise ValueError("Physical units and orientation required")
        if any(bytes(header[key]).strip(b"\0 ") for key in ("descrip", "aux_file", "db_name", "intent_name")):
            raise ValueError("Remove identifying header text")
        if header.get_data_dtype().kind not in "ifu" or header.get_data_dtype().itemsize > 4:
            raise ValueError("Unsupported voxel data")
        image = nib.Nifti1Image.from_bytes(raw)
    check_shape(image.shape)
    affine = image.affine
    sizes = nib.affines.voxel_sizes(affine)
    if not np.isfinite(affine).all() or min(sizes) < .1 or max(sizes) > 10 or abs(np.linalg.det(affine[:3,:3])) < .001:
        raise ValueError("Invalid physical geometry")
    if np.prod(np.ceil(np.array(image.shape)*sizes/1.5)) > MAX_VOXELS:
        raise ValueError("Resampled volume too large")
    data = image.get_fdata(dtype=np.float32)
    if not np.isfinite(data).all():
        raise ValueError("Non-finite intensity")
    clean = nib.Nifti1Image(data, affine)
    clean.header.set_xyzt_units("mm")
    return clean

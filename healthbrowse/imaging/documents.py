"""Private decoding. Only editable license fields or allowlisted report features leave this process."""
import io
import re
import subprocess
from PIL import Image
import pypdfium2 as pdfium

MAX_PIXELS = 16_000_000
FORMATS = {"image/jpeg": "JPEG", "image/png": "PNG"}
IDENTIFIERS = re.compile(r"\b(?:patient\s*(?:name|id)|date of birth|mrn|social security|accession number)\s*[:#]\s*\S|[\w.+-]+@[\w.-]+\.\w+", re.I)


def ocr(image):
    data = io.BytesIO()
    image.convert("RGB").save(data, format="PNG")
    run = subprocess.run(["tesseract", "stdin", "stdout", "-l", "eng", "--psm", "6"],
                         input=data.getvalue(), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                         timeout=16, check=True)
    return run.stdout.decode("utf-8", "replace")[:16000]


def read_document(raw, mime, license_scan=False):
    if mime in FORMATS:
        with Image.open(io.BytesIO(raw)) as image:
            if image.format != FORMATS[mime] or image.width * image.height > MAX_PIXELS or getattr(image, "n_frames", 1) != 1:
                raise ValueError("Unsupported raster")
            if not license_scan and image.getexif():
                raise ValueError("Remove photographic metadata")
            image.thumbnail((2200, 2200))
            return ocr(image), 1
    if mime != "application/pdf" or not raw.startswith(b"%PDF-"):
        raise ValueError("Unsupported document")
    with pdfium.PdfDocument(raw) as pdf:
        if not 1 <= len(pdf) <= (4 if license_scan else 12):
            raise ValueError("Page limit")
        parts = []
        for page in pdf:
            textpage = page.get_textpage()
            try:
                text = textpage.get_text_bounded()[:16000]
            finally:
                textpage.close()
            if len(text.strip()) < 25:
                width, height = page.get_size()
                if min(width, height) <= 0:
                    raise ValueError("Invalid page")
                bitmap = page.render(scale=min(2, 2000 / max(width, height)))
                try:
                    text = ocr(bitmap.to_pil())
                finally:
                    bitmap.close()
            parts.append(text)
            page.close()
        return "\n".join(parts), len(pdf)


def license_fields(text):
    lines = [" ".join(line.split()) for line in text.splitlines() if line.strip()]
    patterns = {
        "fullName": r"(?:full registered name|registered (?:professional )?name|full name|name)(?: of (?:doctor|practitioner))?",
        "authority": r"(?:issuing (?:authority|board|council)|licensing authority(?: and jurisdiction)?|jurisdiction|board|council)",
        "registration": r"(?:professional registration|registration|licen[sc]e|NPI|GMC|NMC|medical council)(?:\s*(?:number|no\.?|ID|#))?"
    }
    result = {}
    for name, label in patterns.items():
        for i, line in enumerate(lines):
            match = re.match(r"^" + label + r"\s*(?:[:#–-]\s*|$)(.*)$", line, re.I)
            if match:
                value = match[1].strip() or (lines[i+1] if i+1 < len(lines) else "")
                if name != "registration" or re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 /.-]{1,63}", value) and re.search(r"\d", value):
                    result[name] = value[:120]
                    break
    if not result.get("registration"):
        for line in lines:
            number = re.match(r"^(?:GMC|NMC|NPI|registration|licen[sc]e)\s+(?:no\.?\s*)?([A-Za-z]{0,8}[-/]?\d[A-Za-z0-9/-]{2,})$", line, re.I)
            if number:
                result["registration"] = number[1]
                break
    if not result.get("fullName"):
        result["fullName"] = next((s for s in lines if re.fullmatch(r"Dr\.?\s+[A-Z][\w’'.-]+(?: [A-Z][\w’'.-]+){1,4}", s)), "")
    if not result.get("authority"):
        result["authority"] = next((s[:120] for s in lines if re.search(r"(?:medical (?:board|council)|board of medicine|council of physicians)", s, re.I)), "")
    return result


def report_features(raw, mime):
    text, pages = read_document(raw, mime)
    if IDENTIFIERS.search(text):
        raise ValueError("Identifying text")
    # No quotes, names, dates, images, diagnoses or document text in this response.
    return {"kind": "report" if mime == "application/pdf" else "raster", "pages": pages,
            "terms": [term for term in ("spleen", "abdomen", "CT", "MRI", "ultrasound") if re.search(r"\b"+term+r"\b", text, re.I)]}

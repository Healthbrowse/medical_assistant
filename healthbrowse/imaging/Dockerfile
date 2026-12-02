FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 MONAI_BUNDLE_DIR=/opt/bundle OMP_NUM_THREADS=2 MKL_NUM_THREADS=2 HOME=/tmp
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng libgomp1 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.8.0+cpu && pip install --no-cache-dir -r requirements.txt
COPY bundle.py download_bundle.py ./
RUN python download_bundle.py
COPY service.py documents.py volumes.py ./
USER 65532:65532
CMD ["uvicorn","service:app","--host","0.0.0.0","--port","8080","--no-access-log","--workers","1"]

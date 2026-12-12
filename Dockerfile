FROM node:22-bookworm-slim AS frontend
WORKDIR /build
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/index.html frontend/tsconfig.json ./
COPY frontend/src ./src
COPY frontend/public ./public
RUN npm run build

FROM python:3.13-slim-bookworm AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 dragon \
    && install -d -o dragon -g dragon /data
WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app ./app
COPY backend/scripts ./scripts
COPY --from=frontend /build/dist /app/frontend/dist
ENV DRAGON_MVP_DATA=/data/mvp PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 \
    OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1
USER dragon
EXPOSE 8000
CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]

FROM runtime AS model
USER root
ARG DRAGON_TORCH_VARIANT=cpu
COPY backend/requirements-model.txt /tmp/requirements-model.txt
RUN python -m venv /opt/model-venv \
    && /opt/model-venv/bin/python -m pip install --no-cache-dir \
        --index-url "https://download.pytorch.org/whl/${DRAGON_TORCH_VARIANT}" torch==2.11.0 torchvision==0.26.0 \
    && /opt/model-venv/bin/python -m pip install --no-cache-dir -r /tmp/requirements-model.txt
COPY --chmod=755 backend/scripts/run_yolo11n_pose /usr/local/bin/run-yolo11n-pose
COPY model /opt/dragon-model
ENV YOLO_CONFIG_DIR=/tmp/ultralytics PYTHONPATH=/app/backend
# 放最後：每個 commit 只有這一層不同，不影響上面的快取
ARG DRAGON_COMMIT=unknown
ENV DRAGON_COMMIT=$DRAGON_COMMIT
USER dragon

FROM runtime AS web

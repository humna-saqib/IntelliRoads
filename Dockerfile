# Two images from one file: "app" (FastAPI, SUMO, DDQN) and "web" (Nginx with the built dashboard).
FROM node:22-alpine AS frontend
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM ubuntu:24.04 AS app
# Python 3.12, and the system libraries that the SUMO program needs.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates python3 python3-venv \
      libx11-6 libxext6 libxrender1 libgl1 libexpat1 libfontconfig1 libgomp1 \
 && rm -rf /var/lib/apt/lists/* \
 && python3 -m venv /venv
ENV PATH=/venv/bin:$PATH
# CPU only PyTorch: the default package also downloads very large GPU files.
RUN pip install --no-cache-dir torch==2.16.0 --index-url https://download.pytorch.org/whl/cpu
WORKDIR /app
COPY backend/requirements.txt ./
RUN grep -vE '^(--extra-index-url|torch|pytest|httpx|traci|sumolib)' requirements.txt > server.txt \
 && pip install --no-cache-dir -r server.txt eclipse-sumo==1.18.0 traci==1.18.0 sumolib==1.18.0
# For the SUMO view (sumo-gui on a virtual screen). A separate step after the large
# Python packages, so an update of a running server does not download those again.
RUN apt-get update \
 && apt-get install -y --no-install-recommends xvfb libglx-mesa0 libgl1-mesa-dri \
 && rm -rf /var/lib/apt/lists/*
COPY backend/ ./
COPY deploy/prune_data.py ./
# The project's traffic stops after one hour. The live site needs it to keep coming.
RUN sed -i 's/end="3600"/end="31536000"/g' sumo/routes/intelliroads.rou.xml \
 && sed -i 's/<end value="3600"\/>/<end value="31536000"\/>/' sumo/config/intelliroads.sumocfg \
 && useradd --system --uid 10001 app && mkdir /state /app/logs && chown app /state /app/logs \
 && mkdir -p /tmp/.X11-unix && chmod 1777 /tmp/.X11-unix
ENV SUMO_HOME=/venv/lib/python3.12/site-packages/sumo \
    SUMO_USE_GUI=0 \
    INTELLIROADS_DATA_DIR=/state \
    PYTHONDONTWRITEBYTECODE=1
USER app
EXPOSE 8000
CMD ["sh", "-c", "python prune_data.py & exec uvicorn app.main:app --host 0.0.0.0 --port 8000"]

FROM nginx:1.27-alpine AS web
COPY --from=frontend /src/dist /usr/share/nginx/html
# Compress once at build time, so nginx does not spend time on it for each visit.
RUN find /usr/share/nginx/html -type f \( -name '*.js' -o -name '*.css' -o -name '*.svg' -o -name '*.html' \) -size +1k -exec gzip -9 -k {} +
COPY deploy/nginx/ /etc/intelliroads/
CMD ["sh", "/etc/intelliroads/start.sh"]

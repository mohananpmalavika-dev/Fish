FROM node:24-slim

WORKDIR /app

RUN apt-get update && \
    apt-get install -y --no-install-recommends git ca-certificates ffmpeg python3 python3-pip && \
    git config --global url."https://github.com/".insteadOf "ssh://git@github.com/" && \
    git config --global url."https://github.com/".insteadOf "git+ssh://git@github.com/" && \
    pip3 install --no-cache-dir --break-system-packages faster-whisper && \
    rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci --omit=dev

COPY scripts ./scripts
RUN python3 scripts/whisper_worker.py --preload

COPY src ./src
COPY public ./public

RUN mkdir -p /app/data

EXPOSE 3000

CMD ["node", "src/server.js"]

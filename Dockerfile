FROM node:22-bookworm-slim

ARG TARGETARCH

RUN apt-get update \
  && apt-get install -y --no-install-recommends fontconfig libgomp1 ca-certificates openssl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev \
  && npm cache clean --force \
  && rm -rf node_modules/onnxruntime-node/bin/napi-v3/darwin node_modules/onnxruntime-node/bin/napi-v3/win32 \
  && if [ "$TARGETARCH" = "arm64" ]; then rm -rf node_modules/onnxruntime-node/bin/napi-v3/linux/x64; else rm -rf node_modules/onnxruntime-node/bin/napi-v3/linux/arm64; fi \
  && rm -f node_modules/onnxruntime-node/bin/napi-v3/linux/*/libonnxruntime_providers_cuda.so \
           node_modules/onnxruntime-node/bin/napi-v3/linux/*/libonnxruntime_providers_tensorrt.so

COPY prisma ./prisma
RUN DATABASE_URL="mysql://build:build@127.0.0.1:3306/build" npx prisma generate

COPY src ./src
COPY assets ./assets

RUN mkdir -p /usr/share/fonts/truetype/jmk \
  && cp assets/fonts/*.ttf /usr/share/fonts/truetype/jmk/ \
  && fc-cache -f

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]

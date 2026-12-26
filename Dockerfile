FROM node:24-alpine

# IN_DOCKER: the container only sees its own network address, so the server must not show it as the LAN address.
ENV IN_DOCKER=1 PROVIDER=gemini TTS_CACHE_DIR=/data/tts

WORKDIR /app
COPY LICENSE package.json server.js ./
COPY lib ./lib
COPY public ./public

# A new named volume copies this owner, so the non-root user can write to it.
RUN mkdir -p /data/tts && chown -R node:node /data

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:3000/api/health"]
CMD ["node", "server.js"]

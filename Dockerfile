FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
RUN mkdir data && chown node data
USER node
ENV HOST=0.0.0.0 SECURE_COOKIES=1 TRUST_PROXY=1 DATA_DIR=/app/data
VOLUME /app/data
EXPOSE 4310
CMD ["node", "src/server.js"]

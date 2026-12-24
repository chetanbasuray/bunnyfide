FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY data/*.json ./data/
COPY public ./public
RUN mkdir -p store && chown node store
USER node
ENV DB=/app/store/record.db
CMD ["node", "src/server.js"]

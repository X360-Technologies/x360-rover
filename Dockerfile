# Image name: x360ai/rover
FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
COPY packages ./packages
COPY tsconfig.base.json ./
COPY THIRD_PARTY_NOTICES ./
RUN npm install && npm run build -w @x360ai/rover-core && npm run build -w @x360ai/rover
ENV PATH="/app/packages/cli/dist:${PATH}"
WORKDIR /work
ENTRYPOINT ["node", "/app/packages/cli/dist/cli.js"]
CMD ["--help"]

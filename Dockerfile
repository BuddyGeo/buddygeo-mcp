FROM node:22-alpine

WORKDIR /app

COPY package.json LICENSE README.md ./
COPY bin/ ./bin/

RUN chmod +x /app/bin/buddygeo-mcp.mjs

USER node

ENTRYPOINT ["node", "/app/bin/buddygeo-mcp.mjs"]

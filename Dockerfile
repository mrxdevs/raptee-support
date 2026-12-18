FROM public.ecr.aws/docker/library/node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package*.json ./
RUN npm ci
RUN node -e "fetch('https://truststore.pki.rds.amazonaws.com/ap-south-1/ap-south-1-bundle.pem').then(async r=>{if(!r.ok)throw Error('RDS CA unavailable');const pem=await r.text();new (require('crypto').X509Certificate)(pem);require('fs').writeFileSync('/app/rds.pem',pem)})"
COPY . .
RUN npm run build

FROM public.ecr.aws/docker/library/node:24-bookworm-slim AS runtime
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build /app/rds.pem ./rds.pem
USER node
EXPOSE 3000
CMD ["node","server.js"]

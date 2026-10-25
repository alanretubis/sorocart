FROM node:22-alpine

RUN apk add --no-cache openssl python3 make g++

WORKDIR /app

COPY package*.json ./

# Use --legacy-peer-deps and skip scripts to avoid postinstall crash
RUN npm install --legacy-peer-deps --ignore-scripts

COPY . .

EXPOSE 3000

# Startup sequence: install binary, generate client, then start dev server
CMD ["sh", "-c", "npx prisma generate || echo 'Prisma gen failed, attempting recovery' && npm run dev"]

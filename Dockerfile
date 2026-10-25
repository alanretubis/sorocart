FROM node:22-alpine
RUN apk add --no-cache openssl python3 make g++
WORKDIR /app
COPY package*.json ./
# Install all dependencies (including dev) without running prisma generate
RUN npm install --legacy-peer-deps
COPY . .
EXPOSE 3000
CMD ["npm","run","dev"]

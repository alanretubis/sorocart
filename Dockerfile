FROM node:22-alpine
RUN apk add --no-cache openssl python3 make g++
WORKDIR /app
COPY package*.json ./
RUN npm install --legacy-peer-deps && npx prisma generate || true
COPY . .
EXPOSE 3000
CMD ["npm","run","dev"]

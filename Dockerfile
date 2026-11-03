FROM node:22-alpine
RUN apk add --no-cache openssl python3 make g++
WORKDIR /app
COPY package*.json ./
RUN npm install --legacy-peer-deps
COPY . .
RUN npx prisma generate
EXPOSE 3000
CMD ["sh", "-c", "until npx prisma db push --skip-generate; do echo 'Waiting for database...'; sleep 2; done; npm run dev"]

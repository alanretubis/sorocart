FROM node:20-alpine

RUN apk add --no-cache openssl python3 make g++

WORKDIR /app

COPY package*.json ./

# Install dependencies without running postinstall scripts
RUN npm install --legacy-peer-deps --ignore-scripts

COPY . .

EXPOSE 3000

# Try to generate prisma, but don't crash the container if it fails
CMD ["sh", "-c", "npx prisma generate || echo 'Prisma generate failed, continuing anyway' && npm run dev"]

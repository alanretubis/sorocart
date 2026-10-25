FROM node:22-alpine

RUN apk add --no-cache openssl python3 make g++

WORKDIR /app

COPY package*.json ./

# Use legacy-peer-deps and ignore scripts to prevent build-time crashes
RUN npm install --legacy-peer-deps --ignore-scripts

COPY . .

EXPOSE 3000

# START SEQUENCE: 
# 1. Install the Prisma binary explicitly
# 2. Generate the client
# 3. Start dev server
CMD ["sh", "-c", "npx prisma generate || echo 'Prisma generate failed' && npm run dev"]

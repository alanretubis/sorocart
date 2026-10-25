FROM node:22-alpine

# Install build tools
RUN apk add --no-cache openssl python3 make g++

WORKDIR /app

COPY package*.json ./

# Install all dependencies (including dev) and generate Prisma client
RUN npm install --legacy-peer-deps --ignore-scripts     && npx prisma generate || true

COPY . .

EXPOSE 3000

# Start development server (fast, no build step needed)
CMD ["npm", "run", "dev"]

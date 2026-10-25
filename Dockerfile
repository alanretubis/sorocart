FROM node:20-alpine

RUN apk add --no-cache openssl python3 make g++

WORKDIR /app

# Only copy package files to keep the image lean
COPY package*.json ./

# Install dependencies
RUN npm install --legacy-peer-deps

# Copy the rest of the app
COPY . .

EXPOSE 3000

# Use 'dev' mode instead of 'start' (which requires a build)
CMD ["npm", "run", "dev"]

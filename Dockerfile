FROM node:20-alpine

# Install build dependencies for native modules
RUN apk add --no-cache python3 make g++

WORKDIR /app

COPY package*.json ./

# Use --legacy-peer-deps to ignore peer dependency conflicts 
# and --network-timeout to prevent network-related failures
RUN npm install --legacy-peer-deps --network-timeout=100000

COPY . .

RUN npm run build

EXPOSE 3000

CMD ["npm", "start"]

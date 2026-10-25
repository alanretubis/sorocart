FROM node:20-alpine

# Install basic build tools for Prisma
RUN apk add --no-cache openssl

WORKDIR /app

# Copy package files
COPY package*.json ./

# We remove the 'RUN npm install' from the build phase
# and instead rely on the volumes to provide node_modules 
# or run it as part of the entrypoint.

COPY . .

EXPOSE 3000

# Use a shell script to ensure dependencies are there before starting
CMD ["sh", "-c", "npm install --legacy-peer-deps && npm run build && npm start"]

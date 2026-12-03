FROM node:24

# Pick up OS security fixes newer than the base image (the image is rebuilt weekly).
RUN apt-get update && apt-get -y upgrade && rm -rf /var/lib/apt/lists/*

WORKDIR /app

RUN corepack enable

COPY .gitignore package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

EXPOSE 5000

# Run as the unprivileged user from the node base image, not root.
USER node
CMD ["node", "dist/index.js"]

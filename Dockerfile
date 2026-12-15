# LifeTree OS 同步版 · 容器镜像
# 构建（在本目录）：docker build -t lifetree:2.0.0 .
# 镜像里只有程序：没有账户、数据或密钥。数据目录由外部卷挂载，配置和密钥在运行时提供。
FROM node:24-alpine

# tini 作为 1 号进程转发信号。Node 自己当 1 号进程时不响应 SIGTERM，每次停止都要等到超时被强杀。
RUN apk add --no-cache tini

ENV NODE_ENV=production
WORKDIR /app/server

# 先装依赖：package*.json 不变时这一层直接复用
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server/server.mjs ./
COPY public /app/public

# 以非 root 用户运行（node，uid 1000）；data 是持久卷的挂载点
RUN mkdir data && chown node:node data
USER node

# 监听地址沿用程序默认的 127.0.0.1。在 Kubernetes 里由 Deployment 设置 HOST=0.0.0.0，
# 并且只通过 ClusterIP Service + Ingress 对外，见 k8s/lifetree.yaml。
EXPOSE 8787
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "server.mjs"]

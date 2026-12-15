# LifeTree OS V2.0 · 同步版

用户名 + 密码登录，数据保存在你自己的服务器上，并在登录的设备之间同步。功能与本地版（`LifeTree_OS_V1`，V1.7）相同：目标导图、个人日程、21 天习惯、成长仪表盘、数据中心、定期复盘、AI 成长助手。

两个版本的区别：

| | 本地版 `LifeTree_OS_V1` | 同步版（本目录） |
|---|---|---|
| 数据位置 | 只在当前浏览器 | 服务器 + 每个浏览器一份副本 |
| 登录 | 设备级锁屏 | 服务器账户，任何设备同一组用户名和密码 |
| 跨设备 | 手动导出 / 导入 | 自动同步 |
| 运行方式 | 直接打开网页文件 | 需要运行 `server/` 里的 Node 服务 |

## 目录

- `public/`：网页文件。公开内容，不含任何用户数据。
- `server/server.mjs`：服务端。一个进程提供网页、登录、同步和 AI 转发。
- `server/config.example.json`：配置模板。复制为 `config.json` 后填写（可选）。
- `server/data/`：运行后生成，账户与全部数据都在这里。备份这个目录即可。
- `Dockerfile`、`k8s/`：用 Kubernetes 部署时才需要，见「用 Kubernetes 部署（k3s）」。
- `.agents/`：开发笔记与测试，不必上传到服务器。

## 在本机试用

```
cd server
npm install
node server.mjs
```

打开 `http://127.0.0.1:8787`。第一次会显示「创建账户」，注册码在终端输出里，也在 `server/data/setup-code.txt`。

## 部署到云服务器

需要：Node 18 或更高、一个域名、HTTPS。想用 Kubernetes 部署，跳到下一节。

1. 把 `public/` 和 `server/` 上传到服务器，例如 `/opt/lifetree/`。
2. 安装依赖并启动：
   ```
   cd /opt/lifetree/server
   npm install --omit=dev
   node server.mjs
   ```
   服务只监听 `127.0.0.1:8787`，公网无法直接访问这个端口。
3. 用反向代理提供 HTTPS。Caddy 最省事，会自动申请证书：
   ```
   lifetree.example.com {
     reverse_proxy 127.0.0.1:8787
   }
   ```
   nginx 需要显式传递三个头：
   ```
   server {
     listen 443 ssl;
     server_name lifetree.example.com;
     ssl_certificate     /path/fullchain.pem;
     ssl_certificate_key /path/privkey.pem;
     client_max_body_size 20m;
     location / {
       proxy_pass http://127.0.0.1:8787;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $remote_addr;
       proxy_set_header X-Forwarded-Proto $scheme;
       proxy_buffering off;
     }
   }
   server { listen 80; server_name lifetree.example.com; return 301 https://$host$request_uri; }
   ```
   防火墙只需开放 80 和 443。
4. 打开 `https://lifetree.example.com`，用注册码创建账户。创建后注册自动关闭。
5. 让服务常驻。systemd 示例（`/etc/systemd/system/lifetree.service`）：
   ```
   [Unit]
   Description=LifeTree OS
   After=network.target

   [Service]
   WorkingDirectory=/opt/lifetree/server
   ExecStart=/usr/bin/node server.mjs
   Restart=on-failure
   User=lifetree

   [Install]
   WantedBy=multi-user.target
   ```
   `systemctl enable --now lifetree`。注册码可用 `journalctl -u lifetree -n 20` 查看。

如果登录时提示「跨站请求被拒绝」，说明反向代理没有传递原始 `Host` 头；提示「拒绝了来自远程的非 HTTPS 请求」，说明没有传 `X-Forwarded-Proto` 或访问用的是 `http://`。

## 用 Kubernetes 部署（k3s）

单用户应用用不着 Kubernetes，这一节是为了练手。只求省事的话，上一节的 Caddy + systemd 更简单，对机器的要求也更低。

做法：在一台服务器上安装 [k3s](https://docs.k3s.io/)。单节点的 k3s 就是一个完整的集群，自带 Traefik（入口）、local-path（本地存储）和 CoreDNS。应用作为一个 Deployment 运行，数据放在持久卷里，[cert-manager](https://cert-manager.io/) 向 Let's Encrypt 申请并续期证书。

```
浏览器 ─ 443 ─▶ Traefik（k3s 自带）─▶ Service lifetree（ClusterIP）─▶ Pod lifetree ─▶ 持久卷（账户与数据）
```

| 文件 | 内容 |
|---|---|
| `Dockerfile`、`.dockerignore` | 把 `server/` 和 `public/` 打成镜像 |
| `k8s/lifetree.yaml` | Namespace、ConfigMap（配置）、PersistentVolumeClaim（数据卷）、Deployment、Service |
| `k8s/cluster-issuer.yaml` | Let's Encrypt 证书签发者 |
| `k8s/ingress.yaml` | 域名与 HTTPS 入口 |
| `k8s/traefik-real-ip.yaml` | 可选，见「让登录限流按真实 IP 计数」 |

验证情况：这些步骤还没有在真实集群上执行过，编写时手边没有 Docker 和 Kubernetes。已经核对的部分：

- 全部清单通过了 Kubernetes 1.35 和 cert-manager 1.21.3 的严格 schema 校验（字段名写错会被查出来）。
- 按 Dockerfile 的步骤在本机搭出同样的目录结构，代码目录设为只读，用 Node 24 启动成功，只往 `data/` 里写文件。三套测试在 Node 24 上全部通过。
- `server.test.mjs` 第 12 组读取清单里的配置，模拟集群网络下的请求：来自 pod 网段的 Traefik、kubelet 探针、伪造转发头的外部来源。

每一步后面都有检查命令。输出与描述不符时，先看本节末尾的「排错」。

约定：`<服务器IP>`、`<用户>`（登录服务器的用户名，很多 VPS 默认是 `root`）和 `lifetree.example.com` 换成你自己的。标注「自己电脑」的命令在 Mac 上执行，其余在服务器上执行。

### 0. 准备服务器和域名

**服务器**。k3s 要求服务端节点至少 2 核 CPU、2 GB 内存，并且这个数字不含应用自身的占用（[k3s 文档](https://docs.k3s.io/installation/requirements)）。k3s 官方测试里，单节点运行全部自带组件、一套 Prometheus + Grafana 和一个示例应用时，内存占用约 1.6 GB（[资源测试](https://docs.k3s.io/reference/resource-profiling)）。所以 2 GB 能跑但余量很小，4 GB 比较从容。系统选 Ubuntu 24.04 或更新的 LTS，x86_64 和 arm64 都可以。

2026-12-08 查到的价格，下单前以官网为准：

| 选项 | 配置 | 价格 | 说明 |
|---|---|---|---|
| [RackNerd 4 GB KVM VPS](https://www.racknerd.com/BlackFriday/) | 3 核 / 4 GB / 60 GB SSD | $59.99/年 | 官方称续费同价；美国多个机房；按年预付；控制面板带网络防火墙 |
| [RackNerd 2 GB KVM VPS](https://www.racknerd.com/BlackFriday/) | 2 核 / 2 GB / 35 GB SSD | $35.99/年 | 最便宜，刚好是 k3s 的最低要求 |
| [OVHcloud VPS-1（美国站）](https://us.ovhcloud.com/vps/) | 2 核 / 4 GB / 40 GB NVMe | $4.54/月起 | 含每日自动备份；起步价对应的合约期在下单页确认 |
| [Hetzner CX23](https://www.hetzner.com/cloud/cost-optimized/) | 2 核 / 4 GB / 40 GB NVMe | €5.99/月，不含税 | 仅欧洲机房；官网当天显示无货 |

机房选离你近的。放在中国大陆的服务器要先给域名备案，而且通常连不上 OpenAI 和 Anthropic 的接口，也拉不到 Docker Hub 上的镜像，这份教程不适用。

**域名**。[Cloudflare Registrar](https://pricing.registrar.cloudflare.com/) 按成本价出售，注册和续费同价：`.fyi` $5.20/年，`.link` $7.20/年，`.cc` $8.00/年，`.com` $11.17/年。避开首年便宜、续费贵的后缀，同一张价目表里 `.online` 首年 $4.99，续费 $27.70。已经有域名的话加一个子域名即可，不用再买。

### 1. 域名解析

在域名的 DNS 管理页添加一条 A 记录，指向服务器 IP。可以用整个域名，也可以用子域名，例如 `lifetree.你的域名`。用 Cloudflare 的话，代理状态选「仅 DNS」（灰色云朵），本教程按直连服务器来写。

```
dig +short lifetree.example.com      # 自己电脑。输出应为服务器 IP
```

### 2. 服务器基础设置

```
ssh <用户>@<服务器IP>
sudo apt-get update && sudo apt-get -y upgrade
```

**SSH 只允许密钥登录**。便宜的 VPS 多数默认是 root 加密码，放在公网上会被不停地试密码。

```
ssh-copy-id <用户>@<服务器IP>      # 自己电脑。还没有密钥就先运行 ssh-keygen -t ed25519
ssh <用户>@<服务器IP>              # 自己电脑。确认不再询问密码，然后在服务器上继续
echo 'PasswordAuthentication no' | sudo tee /etc/ssh/sshd_config.d/00-no-password.conf
sudo systemctl reload ssh
sudo sshd -T | grep -i '^passwordauthentication'      # 应输出 passwordauthentication no
```

**防火墙：入站只放行 TCP 22、80、443**。k3s 会在 6443（Kubernetes API）、10250（kubelet）等端口上监听，这些端口不能对公网开放。

- 首选云厂商控制台里的防火墙或安全组，它在服务器之外过滤，和 Kubernetes 互不干扰：入站放行 TCP 22、80、443，其余拒绝。22 能限制来源 IP 更好。
- 厂商没有提供时用 ufw。最后两条来自 [k3s 文档](https://docs.k3s.io/installation/requirements)，让 pod 能访问节点：
  ```
  sudo ufw default deny incoming
  sudo ufw default allow outgoing
  sudo ufw allow 22/tcp
  sudo ufw allow 80/tcp
  sudo ufw allow 443/tcp
  sudo ufw allow from 10.42.0.0/16 to any
  sudo ufw allow from 10.43.0.0/16 to any
  sudo ufw enable
  ```

### 3. 安装 k3s

```
curl -sfL https://get.k3s.io | sh -
```

这是 [k3s 官方的安装方式](https://docs.k3s.io/quick-start)。装完后 k3s 作为系统服务运行，并带有 `kubectl`。

让当前用户能使用 kubectl。这个文件是集群管理员凭据，不要外传：

```
mkdir -p ~/.kube
sudo cp /etc/rancher/k3s/k3s.yaml ~/.kube/config
sudo chown "$(id -u):$(id -g)" ~/.kube/config && chmod 600 ~/.kube/config
echo 'export KUBECONFIG=$HOME/.kube/config' >> ~/.bashrc && export KUBECONFIG=$HOME/.kube/config
```

检查：

```
kubectl get nodes                  # STATUS 为 Ready
kubectl get pods -A                # coredns、traefik、local-path-provisioner、metrics-server 为 Running
nc -vz -w 5 <服务器IP> 443         # 自己电脑。应当成功：Traefik 已经在监听，防火墙放行了 443
nc -vz -w 5 <服务器IP> 6443        # 自己电脑。应当连接失败或超时：API 端口没有对公网开放
```

### 4. 构建镜像并导入 k3s

镜像在服务器上构建，然后直接导入 k3s 的容器运行时，不经过镜像仓库。

先在自己电脑上把 `k8s/ingress.yaml` 里的两处 `lifetree.example.com` 换成你的域名。清单以自己电脑上的为准：以后要改配置，都是在本地改、重新上传、再 `kubectl apply`。直接在服务器上改的内容会被下一次上传覆盖。

```
sudo apt-get install -y docker.io rsync
```

```
# 自己电脑，在 LifeTree_OS_V2_Sync 的上一级目录
rsync -av --exclude node_modules --exclude server/data --exclude server/config.json --exclude .agents --exclude .DS_Store \
  LifeTree_OS_V2_Sync/ <用户>@<服务器IP>:lifetree/
```

```
cd ~/lifetree
sudo docker build -t lifetree:2.0.0 .
sudo docker save lifetree:2.0.0 | sudo k3s ctr -n k8s.io images import -
sudo k3s crictl images | grep lifetree       # 应看到 docker.io/library/lifetree 和标签 2.0.0
```

构建时如果出现 legacy builder 的弃用提示，可以忽略。

### 5. 部署应用

从这一步起，命令都在服务器的 `~/lifetree` 目录里执行。

```
kubectl apply -f k8s/lifetree.yaml
kubectl -n lifetree get pods -w           # 等到 READY 1/1、STATUS Running，按 Ctrl+C 退出
kubectl -n lifetree logs deploy/lifetree
```

日志里有一次性注册码，第 7 步要用。日志里「正在监听非本机地址」的警告在这里是预期的：容器内监听 0.0.0.0，对外只有 Ingress 这一条路。

把数据卷的回收策略改成保留。local-path 默认是删除 PVC 就删除数据，改完后即使误删了 PVC 或 namespace，数据目录也还留在节点磁盘上（[Kubernetes 文档](https://kubernetes.io/docs/tasks/administer-cluster/change-pv-reclaim-policy/)）：

```
kubectl patch pv "$(kubectl -n lifetree get pvc lifetree-data -o jsonpath='{.spec.volumeName}')" \
  -p '{"spec":{"persistentVolumeReclaimPolicy":"Retain"}}'
kubectl get pv                            # RECLAIM POLICY 一列应为 Retain
```

### 6. 开启 HTTPS

安装 cert-manager。编写时的版本是 v1.21.3，新版本号见[安装文档](https://cert-manager.io/docs/installation/kubectl/)：

```
kubectl apply -f https://github.com/cert-manager/cert-manager/releases/download/v1.21.3/cert-manager.yaml
kubectl -n cert-manager rollout status deploy/cert-manager-webhook
kubectl apply -f k8s/cluster-issuer.yaml
kubectl get clusterissuer letsencrypt        # READY 为 True
```

第三条如果报 webhook 相关的错误，等半分钟再执行一次。

然后应用入口。Let's Encrypt 对失败的申请有次数限制，所以先确认第 1 步的解析已经生效，并且 `k8s/ingress.yaml` 里已经是你的域名：

```
grep -n 'host' k8s/ingress.yaml              # 两处都应是你的域名，不是 lifetree.example.com
kubectl apply -f k8s/ingress.yaml
kubectl -n lifetree get certificate -w       # 一两分钟内 READY 变为 True，按 Ctrl+C 退出
```

### 7. 验证，然后创建账户

先确认未登录的人拿不到数据，再创建账户和导入数据。在自己电脑上：

```
curl -i https://lifetree.example.com/api/data                             # 应为 401，正文含 "error":"unauthorized"
curl -s -o /dev/null -w '%{http_code}\n' http://lifetree.example.com/     # 应为 404：80 端口上没有这个站点
```

两条都符合后，打开 `https://lifetree.example.com`，用第 5 步的注册码创建账户。创建后注册自动关闭。迁移本地版的数据见「从本地版迁移」。

### 8. 配置 AI（可选）

密钥放进 Secret，不写进任何文件：

```
read -rsp 'API key: ' K; echo
kubectl -n lifetree create secret generic lifetree-ai --from-literal=OPENAI_API_KEY="$K"; unset K
kubectl -n lifetree rollout restart deploy/lifetree
kubectl -n lifetree rollout status deploy/lifetree
kubectl -n lifetree logs deploy/lifetree | grep AI        # 应显示 AI：openai · gpt-4o-mini
```

用 Claude 时把变量名换成 `ANTHROPIC_API_KEY`，并把 `k8s/lifetree.yaml` 里 ConfigMap 的 `"provider"` 改成 `"anthropic"`，上传后 `kubectl apply -f k8s/lifetree.yaml` 并重启。模型和 `about` 也在这个 ConfigMap 里改。配置只在启动时读取，改完都要 `rollout restart`。

### 日常操作

```
kubectl -n lifetree get pods,svc,ingress,pvc,certificate     # 总览
kubectl -n lifetree logs deploy/lifetree -f                   # 日志
kubectl -n lifetree rollout restart deploy/lifetree           # 重启
kubectl top pod -n lifetree                                   # 内存与 CPU 占用
```

**更新版本**

1. 在自己电脑上：按下文「更新版本」修改 `public/sw.js` 里的 `CACHE` 名称，并把 `k8s/lifetree.yaml` 里的 `image:` 换成新标签，例如 `lifetree:2.0.1`。
2. 重做第 4 步的上传、构建和导入，构建和导入时用同一个新标签。
3. 在服务器上：
   ```
   kubectl apply -f k8s/lifetree.yaml
   kubectl -n lifetree rollout status deploy/lifetree
   ```

新版本有问题时，`kubectl -n lifetree rollout undo deploy/lifetree` 回到上一个镜像。数据在卷里，更新和回退都不会动它。

**备份**。在自己电脑上运行，把整个数据目录打包拉回来：

```
ssh <用户>@<服务器IP> 'KUBECONFIG=$HOME/.kube/config kubectl -n lifetree exec deploy/lifetree -- tar czf - -C /app/server data' > lifetree-$(date +%F).tgz
tar tzf lifetree-$(date +%F).tgz | head       # 应列出 data/users.json、data/docs/ 等
```

包里有密码哈希和登录签名密钥，按机密文件保管。恢复时解开备份包，在应用的「数据设置」里「覆盖导入」其中的文件：回到某一天用 `data/backups/<账户id>/<日期>.json`，换服务器用 `data/docs/<账户id>.json`。

**忘记密码**

```
kubectl -n lifetree exec -it deploy/lifetree -- node server.mjs passwd 你的用户名
kubectl -n lifetree rollout restart deploy/lifetree
```

**在自己电脑上用 kubectl**。API 端口不对公网开放，所以走 SSH 隧道。先安装 kubectl，例如 `brew install kubectl`：

```
mkdir -p ~/.kube && scp <用户>@<服务器IP>:.kube/config ~/.kube/lifetree.yaml && chmod 600 ~/.kube/lifetree.yaml
ssh -N -L 6443:127.0.0.1:6443 <用户>@<服务器IP>       # 保持这个窗口开着，另开一个终端继续
export KUBECONFIG=~/.kube/lifetree.yaml
kubectl get nodes
```

**升级与卸载**。升级 k3s 是重新运行第 3 步的安装命令（[文档](https://docs.k3s.io/upgrades/manual)）。`/usr/local/bin/k3s-uninstall.sh` 会删除整个集群，包括数据卷里的数据（[文档](https://docs.k3s.io/installation/uninstall)），运行前先备份。

### 让登录限流按真实 IP 计数（可选）

应用对登录失败做两层限流：按用户名，按来源 IP。在默认设置下，进入集群的连接到达 Traefik 之前可能被改写成集群内部地址，所有访客在应用看来是同一个 IP。这时登录和按用户名的限流照常工作，但「每个 IP 15 分钟 10 次失败」变成全站合计：有人在外面反复试密码时，你在新设备上登录也会被暂时拒绝，已登录的设备不受影响。

让 Traefik 的 Service 保留来源地址：

```
kubectl apply -f k8s/traefik-real-ip.yaml
kubectl -n kube-system get svc traefik -o jsonpath='{.spec.externalTrafficPolicy}{"\n"}'      # 几十秒后应输出 Local
```

依据是 Kubernetes 的 `externalTrafficPolicy: Local` 和 [k3s 文档](https://docs.k3s.io/networking/networking-services)。k3s 文档同时提醒：服务器的公网 IP 经过 NAT 时（部分公有云如此），不要给节点设置 `node-external-ip`，否则来源地址保留不下来。

### 安全边界

- 对公网开放的只有 22（SSH）、80 和 443（Traefik）。80 上只有证书验证用的临时路径，站点本身只在 443。
- 应用的 Service 是 ClusterIP，没有 NodePort 和 hostPort。不要为了调试把它改成 NodePort。临时访问用 `kubectl -n lifetree port-forward svc/lifetree 8787:80`，它只监听本机。
- Kubernetes API（6443）不对公网开放，远程管理走 SSH 隧道。
- 应用把整个 pod 网段当作可信的反向代理，所以这个集群里不要运行你不信任的工作负载。
- AI 密钥在 Secret 里。k3s 默认不加密 Secret，它以明文存在节点磁盘上只有 root 可读的数据库里。

### 排错

| 现象 | 原因与处理 |
|---|---|
| Pod 是 `ErrImageNeverPull` | 节点上没有这个镜像，或标签和 `k8s/lifetree.yaml` 里的不一致。用 `sudo k3s crictl images` 查看，再执行一次第 4 步的 `docker save ... \| sudo k3s ctr ... import -` |
| Pod 一直 `Pending` | `kubectl -n lifetree describe pod -l app=lifetree` 看 Events。PVC 在 Pod 调度前显示 Pending 是正常的 |
| Pod 是 `CrashLoopBackOff` | `kubectl -n lifetree logs deploy/lifetree --previous` 看启动报错 |
| 证书一直不是 Ready | `kubectl -n lifetree describe certificate lifetree-tls` 和 `kubectl -n lifetree get challenges`。常见原因：域名没有解析到这台服务器，80 端口没有放行，Cloudflare 开了代理 |
| 浏览器提示证书不受信任 | 证书还没有签发下来，Traefik 在用自带的临时证书。等证书 Ready |
| 打开网站是 `404 page not found` | 用的是 `http://`，或 Ingress 里的域名和访问的域名不一致 |
| `502` 或 `503` | Pod 没有就绪。`kubectl -n lifetree get pods` |
| 提示「拒绝了来自远程的非 HTTPS 请求」（`https_required`） | 应用没有把 Traefik 当作可信代理。`kubectl get nodes -o jsonpath='{.items[0].spec.podCIDR}'` 查看 pod 网段，不在 `10.42.0.0/16` 内就改 ConfigMap 里的 `trustProxy`，apply 后重启 |
| 登录提示「尝试次数过多」 | 触发了登录限流。按 IP 的限流 15 分钟后恢复，按用户名的 1 小时后恢复。见「让登录限流按真实 IP 计数」 |

## 更新版本

替换 `public/` 和 `server/server.mjs` 后，修改 `public/sw.js` 里的 `CACHE` 名称并重启服务。已打开的页面会在右下角提示刷新。`server/data/` 和 `server/config.json` 不要覆盖。

## 配置（可选）

`cp config.example.json config.json`，按需修改后重启服务。建议 `chmod 600 config.json`。

| 项 | 默认 | 说明 |
|---|---|---|
| `host` / `port` | `127.0.0.1` / `8787` | 监听地址。保持本机地址，由反向代理对外 |
| `allowInsecureHttp` | `false` | 设为 `true` 才允许远程用明文 HTTP 登录。密码和数据会被窃听，不建议 |
| `trustProxy` | `loopback` | 信任哪些地址发来的 `X-Forwarded-*` 头。反向代理不在本机时才需要改，例如 Kubernetes 里加上 pod 网段 |
| `backupDays` | `30` | 保留最近多少份每日历史副本。每份是一整份数据，调大会多占磁盘 |
| `ai.provider` | `openai` | `openai`（ChatGPT）或 `anthropic`（Claude） |
| `ai.apiKey` | 空 | 也可以用环境变量 `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` |
| `ai.model` | 空 | 留空用默认：`gpt-4o-mini` / `claude-3-5-haiku-latest` |
| `ai.about` | 空 | 关于你的一段话，会放进 AI 的系统提示词 |
| `ai.maxTokens` | `1500` | 单次回答的最大长度 |

AI 密钥只在服务器上。浏览器把请求发给本站的 `/api/ai`（需要登录），由服务器加上密钥转发。

## 安全说明

部署到公网后，任何人都能打开登录页并尝试密码。登录成功就能读写全部数据并调用 AI。密码没有复杂度要求，所以请用一句较长的口令；弱密码等于数据公开。

服务端已做的防护：

- 数据、改密码、AI 接口都要求有效登录，未登录返回 401。
- 登录失败限流：每个 IP 15 分钟 10 次，每个用户名 1 小时 30 次。限流只能减慢猜测，挡不住弱密码。
- 密码用 scrypt 加随机盐保存，不存明文。
- 登录状态是签名的 HttpOnly cookie，HTTPS 下带 Secure，有效期 365 天并每天续期。
- 来自远程的明文 HTTP 请求被拒绝；跨站的写请求被拒绝；响应带内容安全策略等安全头。
- 首个账户需要服务器上的一次性注册码，之后不再开放注册。

会话、限流、安全头分别由 `cookie-session`、`express-rate-limit`、`helmet` 负责，都是 Express 生态里长期维护的库。请定期在 `server/` 下运行 `npm audit` 和 `npm update`。

想进一步降低风险，可以不暴露到公网：让各设备通过 VPN（如 Tailscale、WireGuard）访问服务器，其余不变。

## 同步如何工作

- 每个浏览器保留一份副本，所有操作先改副本，所以离线也能用。
- 修改后约 1.5 秒自动上传。打开页面、切回标签页时以及每分钟会检查服务器上有没有更新。
- 服务器给数据记版本号。上传时如果服务器已有更新的版本，浏览器先合并再上传。
- 合并规则按记录进行：同一条记录取最后修改的一方；删除晚于修改则删除。所以两台设备改了不同的任务，都会保留；在一台设备上删除的东西，不会被另一台带回来。

需要知道的边界：

- 两台设备在互相看不到对方修改的情况下改了同一条记录，后修改的覆盖先修改的。先后按设备时间判断，设备时间严重不准会影响结果。
- 修改后 1.5 秒内就关闭页面，这次修改会留在本机，下次在这台设备上打开时才上传。
- 表单打开或正在输入时，不会并入服务器上的更新，关闭后补上。
- 浏览器副本存在 localStorage 里，上限约 5 MB。存满时会提示，修改仍会上传，但离线时无法保存。
- 退出登录会清除这个浏览器里的副本。修改密码会让其他设备全部退出。
- 服务端是单进程设计，不要同时运行两个实例指向同一个数据目录。

## 备份与恢复

- 你的数据本身永久保存，没有过期时间：当前数据在 `server/data/docs/<账户id>.json`，服务器从不自动删除它。
- 「30」指的是历史副本的数量：服务器在每个有修改的日子、数据第一次被改动前留一份当时的完整副本，放在 `server/data/backups/<账户id>/日期.json`，只保留最近 30 份，更早的副本会被删除。它的用途是误删或误改后回到前几天的状态。想保留更久，在 `config.json` 里把 `backupDays` 调大。
- 数据能保存多久取决于服务器磁盘。请另外定期把整个 `server/data/` 打包到服务器之外，例如每天 `tar czf lifetree-$(date +%F).tgz -C /opt/lifetree/server data`。
- 恢复某天的数据：取出那天的备份文件，在应用的「数据设置」里选「覆盖导入」导入它。导入结果会同步到所有设备。
- 应用里的「导出 JSON 备份」仍然可用，是额外的一份。

## 从本地版迁移

在本地版的「数据设置」里导出 JSON，然后在同步版登录后「覆盖导入」。数据会上传到服务器。

## 忘记密码

在服务器上运行，然后重启服务：

```
cd /opt/lifetree/server
node server.mjs passwd 你的用户名
```

所有设备需要用新密码重新登录。用 Kubernetes 部署的，命令见该节的「日常操作」。

## 测试

```
node .agents/tests/server.test.mjs   # 服务端：登录门、注册码、限流、同步接口、AI 转发
node .agents/tests/sync.test.js      # 两台设备的同步场景与合并规则
node .agents/tests/smoke.js          # 全部功能，跑在真实服务端上
```

以上测试都在本机完成，在 Node 18 和 Node 24 上都通过，反向代理用请求头模拟。还没有在真实的云服务器、nginx 或 Caddy、Kubernetes 集群、以及 iPhone / iPad 上验证过。

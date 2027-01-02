# 后端中继（Go）实现文档

- 关联需求：`docs/prd-remote-control.md` §4.3
- 目录：`relay/`（独立 Go module，不加入根 npm 构建）
- 技术栈：Go 1.25 + `github.com/gorilla/websocket` + 标准库；Docker + Caddy 部署到香港 VPS

## 1. 目标

实现 OmpBuddy 远程控制中继：桌面 agent 出站注册房间，Android client 出站连接；中继只按 `connId` 转发 Noise 密文二进制帧，不解析、不落盘、无数据库/Redis。单进程、内存占用低（目标 < 256 MB），可在 4 核 8 GB / 4 Mbps VPS 上与 Caddy 同机运行。

## 2. 文件清单

```text
relay/
  go.mod
  go.sum
  main.go            # 环境变量读取、http.Server、优雅退出
  server.go          # 路由 /healthz /v1/agent /v1/client/{token}、WS 升级、读写泵
  hub.go             # 房间表、connId 路由、顶替、关闭、限流
  protocol.go        # 控制消息、二进制帧编解码、token/hash 校验
  limits.go          # 令牌桶/每 IP 连接限速、队列上限
  server_test.go     # httptest + gorilla 客户端端到端测试
  hub_test.go        # 房间/路由/顶替/限流单测
  Dockerfile
  docker-compose.yml
  Caddyfile
  .env.example
  README.md
```

## 3. 配置（环境变量）

| 变量 | 默认 | 说明 |
|---|---|---|
| `RELAY_ADDR` | `:8787` | 监听地址（容器内 `:8787`；本机测试可 `127.0.0.1:8787`） |
| `RELAY_REGISTRATION_KEY` | 空 | 非空时 agent 注册必须带相同 `key`（常量时间比较） |
| `RELAY_MAX_FRAME_BYTES` | `262144` | 单条 WS 消息上限（含 connId 帧头） |
| `RELAY_MAX_CLIENTS_PER_ROOM` | `8` | 每房间 client 上限 |
| `RELAY_MAX_ROOMS` | `10000` | 全局房间上限 |
| `RELAY_MAX_QUEUE_FRAMES` | `64` | 每连接待发帧上限 |
| `RELAY_MAX_QUEUE_BYTES` | `1048576` | 每连接待发字节上限 |
| `RELAY_PING_INTERVAL` | `20s` | 服务端 WS ping 间隔 |
| `RELAY_PONG_TIMEOUT` | `60s` | 读超时/pong 超时 |
| `RELAY_REGISTER_TIMEOUT` | `10s` | agent 首帧注册超时 |
| `RELAY_CLIENT_RATE_LIMIT` | `60` | 每 IP 每分钟新建 client 连接上限（0 关闭） |
| `RELAY_AGENT_RATE_LIMIT` | `60` | 每 IP 每分钟新建 agent 连接上限（0 关闭） |
| `RELAY_TRUST_PROXY` | `0` | 为 1 时从 `X-Forwarded-For` 取客户端 IP（Caddy 反代时启用） |

配置校验：数值必须为正；非法启动即退出并打印清晰错误（不打印密钥值）。

## 4. 端点与协议（必须与 PRD §4.3 一致）

### 4.1 `GET /healthz`

返回 `200 application/json`：`{"ok":true,"version":"1.0.0","proto":1}`。无鉴权、无敏感信息。

### 4.2 `WSS /v1/agent?th=<sha256_hex(room)>`

1. 校验 `th`：64 位小写 hex（`^[0-9a-f]{64}$`）；否则 HTTP 400 / 关闭码 4002。
2. 升级 WS；设置 `ReadLimit = RELAY_MAX_FRAME_BYTES`；10 秒内读取首个文本帧 `{"t":"register","proto":1,"key":"..."}`。
3. 校验 `proto === 1`；若配置 `RELAY_REGISTRATION_KEY`，用 `subtle.ConstantTimeCompare` 比较；失败关闭 4003。
4. `hub.AttachAgent(th, conn)`：若已有 agent，先关闭旧连接（4000，reason `replaced`），等待旧连接清理不误删新连接（比较指针/连接 ID）；回复 `{"t":"registered","proto":1}`。
5. 循环读帧：
   - 文本控制帧（`ReadMessage` 类型 `TextMessage`）：解析 `{t:"drop",connId,reason?}` → 关闭对应 client（4003，reason 默认 `dropped`）并移除；`{t:"ping"}` → 发送 `{"t":"pong"}`；其他忽略。
   - 二进制帧：解析 `0x01 | len | connId | payload`；校验 len 1..64、payload 非空；connId 必须属于当前房间；转发到 client 的发送队列（`TryEnqueue` 失败则关闭 client 1013）。帧总长已由 ReadLimit 限制。
6. 断开：`hub.DetachAgent(th, conn)`；若当前仍是该 agent，则关闭房间所有 client（1012）并删除房间；通知不泄漏 token。

### 4.3 `WSS /v1/client/{token}`

1. 校验 token：43 字符 base64url 无 padding，解码后 32 字节；非法 HTTP 404。
2. `roomHash = hex(sha256(token))`；`hub.LookupAgent(roomHash)` 不存在 → HTTP 503（JSON 错误体 `{"error":"agent_offline"}`）。
3. 检查房间 client 数量；满 → HTTP 503 `{"error":"room_full"}`；每 IP 限速超限 → HTTP 429 `{"error":"rate_limited"}`。
4. 升级 WS；`connId = base64url.RawURLEncoding(16 随机字节)`；`hub.AttachClient(roomHash, connId, conn)`；先给 client 发文本 `{"t":"ready","connId":"..."}`，再通知 agent `{"t":"open","connId":"..."}`。
5. 循环读帧：
   - 二进制帧：解析 `0x01 | len | connId | payload`；connId 必须等于本连接 connId，否则关闭 1008；转发到 agent 发送队列（失败关闭 client 1012）。
   - 文本帧：忽略（client 不发送控制消息）；非法 JSON 不处理。
6. 断开：`hub.DetachClient(roomHash, connId)`；通知 agent `{"t":"close","connId":"..."}`。

### 4.4 连接与并发模型

- 每个 WS 连接一个 `peer`：`send chan outbound`（有界）、`done chan struct{}`、关闭一次 `sync.Once`、统计队列字节数（原子或 hub 锁内）。
- `writePump`：唯一写者；处理 `send`、ping ticker、`done`；写超时 10s；写失败关闭连接。
- `readPump`：设置读超时 `PONG_TIMEOUT`，`SetPongHandler` 刷新；读取循环；退出时调用 `Close` 并触发清理。
- `peer.Close(code, reason)` 幂等：关闭 `done`，设置 close frame，关闭底层连接；不直接并发写。
- 队列溢出策略：`TryEnqueue(msg)` 检查帧数与字节上限；超限返回 false，调用方关闭慢接收方。
- 房间表 `map[roomHash]*room`，`sync.RWMutex`；`room{agent *peer, clients map[connId]*peer}`。所有关闭/删除操作避免死锁（锁内只做 map 操作与收集待关闭连接，锁外关闭）。
- 限速：每 IP 简单滑动窗口/令牌桶（时间戳切片或计数器 + 每分钟窗口），分别作用于新建 agent 与 client 连接；全局房间数受 `RELAY_MAX_ROOMS` 限制；测试可注入时钟或小窗口。

### 4.5 日志

- 使用标准 `log`；只记录事件类型与短 ID（如 `room=abcd1234` 取 hash 前 8 位、`conn=...`），不记录完整 token、query、register key、二进制内容。
- 错误日志不包含用户消息。

## 5. 部署文件

### 5.1 Dockerfile

- 多阶段：`golang:1.25-alpine` 构建（`CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/relay .`）→ `gcr.io/distroless/static-debian12:nonroot`（或 `alpine:3.20` 非 root 用户）；`EXPOSE 8787`；`ENTRYPOINT ["/relay"]`。
- 若网络拉取 distroless 慢可用 `alpine:3.20` + `adduser -D -u 10001`。

### 5.2 docker-compose.yml + Caddyfile

```yaml
services:
  relay:
    build: .
    restart: unless-stopped
    environment:
      RELAY_ADDR: ":8787"
      RELAY_REGISTRATION_KEY: "${RELAY_REGISTRATION_KEY:-}"
      RELAY_TRUST_PROXY: "1"
      RELAY_MAX_ROOMS: "10000"
      RELAY_AGENT_RATE_LIMIT: "60"
    expose: ["8787"]
  caddy:
    image: caddy:2-alpine
    restart: unless-stopped
    depends_on: [relay]
    ports: ["80:80", "443:443"]
    environment:
      RELAY_DOMAIN: "${RELAY_DOMAIN}"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config
volumes:
  caddy_data:
  caddy_config:
```

Caddyfile：

```caddy
{$RELAY_DOMAIN} {
  log {
    output discard
  }
  reverse_proxy relay:8787 {
    flush_interval -1
  }
}
```

`.env.example` 包含 `RELAY_DOMAIN=relay.example.com`、`RELAY_REGISTRATION_KEY=`（注释说明用 `openssl rand -hex 24` 生成）、可选上限变量。README 写明：DNS A 记录、开放 80/443、`docker compose up -d --build`、`curl https://<domain>/healthz`、桌面端填写 `wss://<domain>` 与注册密钥。

## 6. 测试与验收

必须实现并运行 `go test ./...`：

1. `TestHealthz`：GET `/healthz` 返回 200 + proto 1。
2. `TestAgentClientForwarding`：agent 注册；client 连接收到 `ready`；agent 收到 `open`；双向发送二进制帧（带 connId）逐字节一致；client 断开 agent 收到 `close`。
3. `TestRegistrationKey`：配置 key 后错误 key 关闭 4003；正确 key 成功。
4. `TestInvalidToken`：非法 token 404；不存在房间 503。
5. `TestAgentReplaced`：第二个 agent 同 th 连接，旧连接关闭 4000，新连接收到 `registered`；旧连接断开不影响新 agent 的 client。
6. `TestAgentDisconnectClosesClients`：agent 断开，client 收到 1012/关闭。
7. `TestClientLimit`：达到 `RELAY_MAX_CLIENTS_PER_ROOM` 后新 client 被拒。
8. `TestDropControl`：agent 发 `{t:"drop",connId}`，对应 client 被关闭，其他 client 不受影响。
9. `TestFrameValidation`：错误帧头、connId 不匹配、超长帧被关闭。
10. `TestSlowClientDisconnected`：不读数据的 client 触发队列溢出被关闭（可用小队列配置）。
11. `TestRateLimit`：超过每 IP 限制返回 429（可注入短窗口）。
12. 并发：`go test -race ./...` 通过（如环境支持）。

额外验证：`go vet ./...`、`go build ./...`；若本机有 Docker，`docker compose config` 校验；无 Docker 时在 README 说明未本机构建。

## 7. 交付边界

- 只新增 `relay/` 与文档；不修改桌面/Android 代码。
- 不实现消息存储、账号体系、TURN、推送、HTTP 隧道。
- 中继不解析 Noise 载荷；不要尝试解密。

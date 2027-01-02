# OmpBuddy 远程控制中继（Go）

单进程、无状态的内存中继：桌面 agent 出站注册房间，Android client 出站连接，中继只校验并按 `connId` 转发 Noise 密文二进制帧，不解析载荷、不落盘、无数据库/Redis。协议契约见 `docs/prd-remote-control.md` §4.3，实现说明见 `docs/impl-remote-relay.md`。

## 开源与密钥

中继代码完全开源（本目录），不包含任何密钥或固定域名配置。`RELAY_REGISTRATION_KEY` 是部署方在 `.env` / 环境变量中设置的门禁共享密钥，仅用于阻止任意 agent 注册，不是消息加密密钥（端到端加密在桌面与手机之间完成，中继无法解密）。桌面端内置默认官方中继地址 `wss://ompbdc.atoken.tech`，用户可在设置页改为任意自部署地址。官方桌面构建在打包时通过 `OB_OFFICIAL_REMOTE_REGISTRATION_KEY`（或本地 gitignored 的 `.env.official`）注入官方密钥；开源源码本身不包含密钥，自部署中继地址不会收到官方密钥。

## 端点

| 端点 | 说明 |
|---|---|
| `GET /healthz` | `200 application/json`：`{"ok":true,"version":"1.0.0","proto":1}` |
| `GET /v1/agent?th=<sha256_hex(room)>` | 桌面 agent WebSocket；升级后 `RELAY_REGISTER_TIMEOUT` 内发送 `{"t":"register","proto":1,"key":"..."}` |
| `GET /v1/client/<room>` | Android client WebSocket；`<room>` 为 43 字符 base64url（32 字节） |

Agent 注册前校验 `th`（64 位小写 hex，否则 HTTP 400）、每 IP 新建 agent 连接限速（超限 HTTP 429 `{"error":"rate_limited"}`）、`proto === 1`（否则关闭 4002）、`RELAY_REGISTRATION_KEY`（常量时间比较，否则关闭 4003）。同一 `th` 新连接顶替旧连接（旧连接关闭 4000，reason `replaced`；房间内旧 client 同时以 1012 `agent_replaced` 关闭）。新房间超过 `RELAY_MAX_ROOMS` 时关闭 1013 `too_many_rooms`。收到 `{"t":"ping"}` 回 `{"t":"pong"}`；收到 `{"t":"drop","connId":"...","reason":"..."}` 以 4003 关闭对应 client（reason 默认 `dropped`）。

Client 校验顺序：token 非法 HTTP 404 → agent 不在线 HTTP 503 `{"error":"agent_offline"}` → 房间已满 HTTP 503 `{"error":"room_full"}` → 每 IP 新建连接限速 HTTP 429 `{"error":"rate_limited"}`。升级后中继先给 client 发 `{"t":"ready","connId":"..."}`，再通知 agent `{"t":"open","connId":"..."}`；断开时通知 agent `{"t":"close","connId":"..."}`。agent 断开时以 1012 关闭该房间全部 client 并删除房间。

二进制帧格式（两端消息逐字节转发，中继不修改内容）：

```text
byte 0        : 0x01
byte 1        : connId 长度（1..64）
bytes 2..     : connId ASCII
剩余字节      : Noise 握手/传输消息（非空）
```

关闭码：`4000` 顶替、`4002` 参数/注册非法、`4003` 鉴权失败/被 drop、`1002` 非法帧、`1008` connId 不匹配或未知、`1012` agent 断开/服务重启、`1013` 过载/慢客户端。超过 `RELAY_MAX_FRAME_BYTES` 的 WS 消息由 gorilla/websocket 以 `1009` 关闭。

发送队列：每连接有界队列，上限 `RELAY_MAX_QUEUE_FRAMES` 帧或 `RELAY_MAX_QUEUE_BYTES` 字节；溢出时 agent→client 转发以 1013 关闭慢 client，client→agent 转发以 1012 关闭 client。每连接独立 writer goroutine，服务端每 `RELAY_PING_INTERVAL` 发 ping，`RELAY_PONG_TIMEOUT` 内无 pong 断开。

日志只包含事件与短 ID（room hash 前 8 位、connId 前 8 位），不记录完整 token、注册密钥、query 或二进制载荷。

## 配置（环境变量）

| 变量 | 默认 | 说明 |
|---|---|---|
| `RELAY_ADDR` | `:8787` | 监听地址 |
| `RELAY_REGISTRATION_KEY` | 空 | 非空时 agent 注册必须带相同 `key`（常量时间比较） |
| `RELAY_MAX_FRAME_BYTES` | `262144` | 单条 WS 消息上限（含 connId 帧头） |
| `RELAY_MAX_CLIENTS_PER_ROOM` | `8` | 每房间 client 上限 |
| `RELAY_MAX_ROOMS` | `10000` | 全局房间上限（新 agent 注册超限关闭 1013） |
| `RELAY_MAX_QUEUE_FRAMES` | `64` | 每连接待发帧上限 |
| `RELAY_MAX_QUEUE_BYTES` | `1048576` | 每连接待发字节上限 |
| `RELAY_PING_INTERVAL` | `20s` | 服务端 WS ping 间隔 |
| `RELAY_PONG_TIMEOUT` | `60s` | 读超时/pong 超时 |
| `RELAY_REGISTER_TIMEOUT` | `10s` | agent 首帧注册超时 |
| `RELAY_CLIENT_RATE_LIMIT` | `60` | 每 IP 每分钟新建 client 连接上限（0 关闭；滑动窗口，进程内存计数） |
| `RELAY_AGENT_RATE_LIMIT` | `60` | 每 IP 每分钟新建 agent 连接上限（0 关闭；滑动窗口，进程内存计数） |
| `RELAY_TRUST_PROXY` | `0` | 为 `1` 时从 `X-Forwarded-For` 第一个地址取客户端 IP（Caddy 反代时启用） |

所有数值必须为正（`RELAY_CLIENT_RATE_LIMIT` 与 `RELAY_AGENT_RATE_LIMIT` 允许 0）；非法配置启动即退出并打印变量名，不打印密钥值。

## 本地开发

```bash
cd relay
go test ./...        # 端到端 + 单元测试
go vet ./...
go build ./...
# 可选（需要 CGO 与 C 编译器）：go test -race ./...
RELAY_ADDR=127.0.0.1:8787 RELAY_REGISTRATION_KEY=devkey go run .
curl http://127.0.0.1:8787/healthz
```

当前 Windows 开发机未安装 gcc，`go test -race ./...` 需要 CGO，因此本机未运行；在带 C 编译器的 Linux/macOS 环境可执行。

## 部署（Docker Compose + Caddy）

1. 将域名（如 `relay.example.com`）的 DNS A 记录指向 VPS，开放 80/443 端口。
2. 在 VPS 的 `relay/` 目录：

   ```bash
   cp .env.example .env
   # 编辑 .env：设置 RELAY_DOMAIN；用 openssl rand -hex 24 生成 RELAY_REGISTRATION_KEY
   docker compose up -d --build
   curl https://relay.example.com/healthz
   ```

3. 桌面端「远程控制」填写中继地址 `wss://relay.example.com` 与相同的注册密钥（官方默认地址 `wss://ompbdc.atoken.tech` 已内置，可覆盖为自部署地址）。

Caddy 负责自动 TLS 与 WebSocket 反代（`flush_interval -1`），访问日志丢弃（`output discard`）；relay 不对公网暴露端口，仅 compose 内网 `expose: 8787`。

Docker 镜像构建需要拉取 `golang:1.25-alpine` 与 `gcr.io/distroless/static-debian12:nonroot`；若当前开发机未安装或未启动 Docker，可跳过本地镜像构建，在部署主机执行 `docker compose up -d --build` 即可。`.env.example` 中的可选上限变量会由 `docker-compose.yml` 传入容器，未设置时使用默认值。

本机验证说明：当前开发机 Docker daemon 未启动，已执行 `docker compose config` 校验 compose YAML，未在本机构建镜像；Go 侧已执行 `go test ./...`、`go vet ./...`、`go build ./...`。

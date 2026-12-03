# 德州扑克 Online

WebSocket 多人联机德州扑克，服务端权威架构。

## 快速启动

```bash
# 1. 安装依赖
npm install

# 2. 启动服务
npm start

# 3. 打开浏览器
# http://localhost:3000
```

多个浏览器标签页/设备打开同一地址即可联机。

外接桌游统一通过房间号下方「其他游戏」的封面进入。封面等比铺满图片区，超出部分沿边裁切。顶部工具栏保留给大厅功能。奥丁沿用 `COMPANION_*` 配置。`PORCELAIN_UPSTREAM=http://127.0.0.1:3082` 启用独立的 `/porcelain/` 工坊大厅。大厅可从 `PORCELAIN_BRIDGE_KEY_FILE` 指定的私有文件读取密钥，或直接使用 `PORCELAIN_BRIDGE_KEY`，值须与御瓷工坊服务的 `PORCELAIN_BRIDGE_KEY` 一致。奥丁封面来自 [Feuerland Spiele 官方游戏页面](https://www.feuerland-spiele.de/spiele/ein-fest-fuer-odin/)。

### 用 QQ 邮箱发送注册验证码

在新版 QQ 邮箱网页版进入「设置 → 账号与安全 → 安全设置」，开启 IMAP/SMTP 服务，按页面提示完成验证并生成授权码。由部署者在大厅服务的私有环境配置中设置下列值。 [新版菜单路径](https://help.aliyun.com/zh/model-studio/connector/qq-mail) · [腾讯邮箱配置说明](https://cloud.tencent.com/document/product/1270/55456)

```dotenv
POKER_REGISTRATION_MODE=email
POKER_REGISTRATION_ORIGIN=https://大厅域名
POKER_SMTP_HOST=smtp.qq.com
POKER_SMTP_PORT=465
POKER_SMTP_USER=发件QQ邮箱@qq.com
POKER_SMTP_PASSWORD=QQ邮箱生成的SMTP授权码
```

发件地址默认与 SMTP 登录邮箱相同。可设置 `POKER_REGISTRATION_EMAILS` 为逗号分隔的好友邮箱名单，将新账号注册限于这些邮箱。注册、绑定和找回密码共用每来源 IP 60 秒的发信间隔，刷新页面可看到剩余时间。同一邮箱只允许绑定一个账号，邮箱地址不区分大小写。原有账号继续用用户名和密码登录，未绑定邮箱的玩家可通过主页提示输入当前密码和邮箱验证码完成绑定。登录页「忘记密码？」使用已绑定的邮箱重设密码，并使原来的登录失效。账号可同时进入大厅内的扑克和奥丁。

在 PM2 上可令 `POKER_REGISTRATION_CONFIG_FILE` 指向服务账号专用的私有 JSON 文件，文件以相同的环境变量名为键保存注册配置。文件设置优先于进程环境，PM2 只需保存文件路径。HTTPS 由本机回环反向代理终止的部署可设置 `POKER_TRUST_LOCAL_PROXY=1`，代理需覆盖 `X-Forwarded-Proto` 和 `X-Real-IP` 请求头。旧 HTTP 大厅的注册页会给出 HTTPS 注册链接，已有账号可以继续从旧入口登录。

线上从 HTTPS 大厅地址注册，本地测试可以使用回环 HTTP 地址。验证码 10 分钟有效，重发间隔 60 秒，连续 5 次填错后需要重新发送。重启服务后，尚未用掉的验证码需要重新获取。

加注增量达到 500 时，金色光带从行动座位沿桌边绕行。全下触发红金双向光带和独立音效；音效跟随静音开关，开启减少动态效果时桌沿显示静态高亮。

经典牌桌可用右上角的换装按钮更换牌背和宠物。第二版机械牌桌的默认牌背是暖棕斜纹，玩家在大厅装备的其他牌背照常显示。

单人测试可创建房间，点击 **添加人机**，再点击 **开始游戏**。每次添加一个，最多八人同桌。人机有注跟注、无注过牌，筹码不足时跟到全下；全下或弃牌模式遵循该模式规则。

正式纪念票仅在全真人对局中触发。只要本手有人机参与，结算就使用普通票据。

主页顶部和局内都可打开收藏柜。点开一张小票后，可将它置顶到四个陈列位之一。置顶状态随账号保存，取消置顶或移除票据会释放对应位置。

用 `jujku` 登录后，在 **创建房间 → 公开房间** 列表可以看到 **LAYOUT** 和 **MECH-LAB** 两个本地测试房。LAYOUT 可预览加注和全下特效。MECH-LAB 的工程师调试台可试验机械互动、九人和双人布局、牌型灯柱、人机弃牌、读秒、底池结算和纪念小票。试验小票仅保存在当前浏览器的独立收藏柜中，手机通过局域网 HTTP 打开时也可以打印和查看。

在工程师调试台的 **纪念票主题** 选择皇家同花顺、同花顺、四条或超大底注，即可直接打印样票。相同主题也会出现在收藏柜缩略图和展开重温的小票上。

翻牌前亮牌统一显示「一对」或「高牌」。赢家摊牌或主动亮牌后，座位铭牌会保留本手牌型，直到下一手开始。

点击其他玩家的铭牌可以发送局内表情。表情先飞向对方铭牌，再在铭牌上播放命中动画并伴随音效，连续发送的每个表情都会完整播放。表情定义在 `server/emotionCatalog.js`，管理员可在后台「局内表情」中调整价格、魅力、排序和上下架。每位玩家可连续发送 8 个，之后每秒恢复 4 个。动画在 `public/js/emotionRigs.js`，用到的 SVG 部件在 `public/assets/emotions/<id>/`。

## 本地测试

安装开发依赖并准备好 Chrome 后，运行 `npm test`。测试会在本机随机端口启动独立服务，账号、商品和日志都写入临时目录，结束后自动清理。浏览器默认使用已安装的 Google Chrome，可用 `POKER_BROWSER` 指定其他 Chrome 或 Chromium 可执行文件的完整路径。

| 命令 | 覆盖范围 |
| --- | --- |
| `npm run test:unit` | 直接验证牌局引擎、边池、账号、商店与局内表情规则 |
| `npm run test:network` | 通过 WebSocket 验证管理权限、房间生命周期、行动轮转和表情限流 |
| `npm run test:browser` | 检查公共牌复用、宠物异步加载和四种窗口尺寸的筹码布局、宠物遮挡、单人建房与人机对局，以及连续表情动画 |
| `npm run test:screenshots` | 可选的双人对局截图，保存到 `tests/screenshots/` 供人工检查 |

`npm test` 依次运行前三组。仅运行规则或联网测试时，无需安装浏览器。

## 项目结构

```
dezhoupuke/
├── server/                     # 服务端
│   ├── index.js                # 入口：组装模块，启动服务
│   ├── http.js                 # HTTP 静态文件服务
│   ├── ws.js                   # WebSocket 连接管理（心跳、断线）
│   ├── handlers/               # WebSocket 消息处理器
│   │   ├── auth.js             # 用户认证（注册/登录/token）
│   │   ├── room.js             # 房间管理（创建/加入/观战/离开）
│   │   ├── game.js             # 游戏操作（行动/下一手）
│   │   └── misc.js             # 其他（排行榜）
│   ├── stats.js                # 玩家统计追踪
│   ├── room.js                 # Room + RoomRegistry 类
│   ├── game.js                 # 德州扑克游戏引擎
│   ├── userStore.js            # 用户数据持久化（JSON 文件，节流异步写入）
│   ├── catalogStore.js         # 商店、盲盒、表情等可后台管理的目录
│   ├── emotionCatalog.js       # 局内表情定义（价格、魅力）
│   ├── gameLogger.js           # 牌局日志（对接统一 logger）
│   └── logger.js               # 统一日志模块（按日期轮转写入 data/logs/）
├── public/                     # 前端
│   ├── index.html              # HTML 骨架
│   ├── css/                    # 样式文件
│   │   ├── base.css            # CSS 变量、重置、通用样式
│   │   ├── lobby.css           # 大厅、房间、认证 UI
│   │   ├── table.css           # 牌桌、座位、卡片、动画
│   │   ├── action.css          # 操作面板、音效开关、互动
│   │   ├── components.css      # 头像、排行榜、成就、弹窗
│   │   ├── responsive.css      # 移动端适配
│   │   ├── extras.css          # 头像选择、场景切换、操作记录
│   │   ├── mechanical-table.css # 第二版桌面牌桌
│   │   └── mechanical-controls.css # 机械操作台和桌面功能键
│   ├── assets/cardbacks/       # 图片牌背资源（onepiece、cute 等主题）
│   ├── assets/emotions/        # 局内表情 SVG 部件与面板图标
│   └── js/                     # JavaScript 模块
│       ├── net.js              # WebSocket 网络层
│       ├── ui.js               # UI 工具函数、全局变量
│       ├── sfx.js              # 音效系统（Web Audio API）
│       ├── emotionFx.js        # 局内表情 Canvas 特效层
│       ├── emotionRigs.js      # 五个局内表情的动画
│       ├── lobby.js            # 大厅功能（筹码动画、互动面板、头像）
│       ├── extras.js           # 场景选择、粒子效果、牌型评估
│       ├── game.js             # 游戏渲染（座位、社区牌、状态）
│       ├── mechanical-arm-rig.js # 逆向运动学、连杆造型与双层软投影
│       ├── mechanical-arm-presets.js # 动作阶段、节拍和硬件反馈
│       ├── mechanical-arm-actions.js # 动作队列、挂载物和释放交接
│       ├── mechanical-reels.js # 余额、局数和操作台金额的机械滚轮
│       ├── mechanical-payout.js # 派奖筹码的磁吸轨迹和节拍
│       ├── mechanical-notice.js # 发牌机顶部通知铭牌与升降时序
│       ├── mechanical-interactions.js # 机械互动选单、库存显示和动作反馈
│       ├── mechanical-hole-shows.js # 底牌确认入口及后台翻牌动作
│       ├── mechanical-table.js # 牌桌事件、筹码动画、单手结算
│       ├── actions.js          # 操作面板（加注、弃牌）
│       ├── handlers.js         # WebSocket 事件处理
│       ├── controls.js         # 按钮交互、计时器、结算
│       └── app.js              # 应用入口、自动连接
├── tests/                      # 测试文件
│   ├── unit/                   # 单元测试
│   ├── integration/            # 集成测试
│   ├── e2e/                    # 端到端测试
│   ├── tools/                  # 模拟工具
│   └── screenshots/            # 测试截图
├── tools/                      # 素材生成脚本
├── data/                       # 运行时数据（用户数据、牌局日志）
├── nginx/                      # Nginx 配置
├── Dockerfile
├── docker-compose.yml
├── docker-compose.prod.yml
├── deploy.sh                   # Docker 部署脚本
├── auto-deploy.sh              # 自动部署脚本（git pull + pm2 restart）
├── package.json
└── README.md
```

## 架构设计

### 服务端权威

所有游戏逻辑运行在服务端，客户端只负责渲染和发送操作指令。这防止了客户端作弊。

### 通信协议

**Client → Server:**
| 消息类型 | 数据 | 说明 |
|---------|------|------|
| `user:requestRegistrationCode` | `{ email }` | 请求发送注册验证码（邮箱模式） |
| `user:register` | `{ username, password, email?, code? }` | 注册。邮箱模式要求邮箱和验证码 |
| `user:requestEmailBindingCode` | `{ email, password }` | 已登录的玩家请求绑定验证码 |
| `user:bindEmail` | `{ email, password, code }` | 使用当前密码和验证码绑定邮箱 |
| `user:requestRecoveryCode` | `{ email }` | 请求密码重设验证码 |
| `user:resetPassword` | `{ email, code, password }` | 验证后替换原密码并注销旧会话 |
| `user:login` | `{ username, password }` | 登录 |
| `user:tokenLogin` | `{ token }` | Token 登录 |
| `user:profile` | - | 获取个人资料 |
| `user:setAvatar` | `{ avatar, color }` | 设置头像（15 款机械插画 ID 或 18 个经典 emoji） |
| `user:setCardBack` | `{ id }` | 装备已拥有牌背，机械桌对局及结算期间不可更换 |
| `shop:buyCardBack` | `{ id }` | 使用金币购买牌背 |
| `room:create` | `{ gameMode, tableStyle }` | 创建房间，样式为 `classic`（默认）或 `mechanical` |
| `room:join` | `{ code }` | 加入经典房间。机械房间的新访客直接进入牌桌观战 |
| `room:spectate` | `{ code }` | 观战 |
| `room:sit` | `{}` | 机械牌桌观战者点击空位后入座，中途入座从下一手开始拿牌 |
| `room:leave` | - | 离开房间 |
| `room:start` | - | 房主开始游戏 |
| `room:ready` | `{ ready }` | 准备/取消 |
| `room:list` | - | 获取在线房间列表 |
| `room:interact` | `{ targetId, emotionId }` | 发送局内表情（限流，超出时返回 `room:error`） |
| `room:mechanicalInteract` | `{ targetId, actionId }` | 机械桌在座玩家发送付费互动 |
| `game:action` | `{ action, amount, turnDeadline? }` | 执行操作（fold/check/call/raise/allin），机械桌附带当前回合的时限标记 |
| `game:cardsReady` | `{ id }` | 机械桌当前批次的卡牌已完成落位，回传 `game:state.cardGate.id` |
| `game:showHand` | `{ show }` | 经典桌未摊牌获胜后选择是否展示手牌 |
| `game:revealHole` | `{ handNum, slot }` | 机械桌在局玩家每手自愿公开一张底牌，`slot` 为 0 或 1 |
| `archive:list` | `{ after? }` | 分页读取本人收藏的纪念小票 |
| `archive:remove` | `{ id }` | 从本人收藏柜移除指定小票 |
| `game:receiptReady` | `{ receiptId }` | 机械桌结算单已展示，回传 `game:handEnd.receiptId` |
| `game:receiptShowHand` | `{ receiptId }` | 在当前机械桌结算单上公开自己的两张手牌 |
| `game:nextHand` | `{ receiptId? }` | 房主跳过等待，机械桌回传对应的结算单编号 |
| `stats:get` | `{ sortBy, limit }` | 获取排行榜 |

**Server → Client:**
| 消息类型 | 说明 |
|---------|------|
| `user:loggedIn.dailyCheckIn` | Optional daily check-in reward payload on the first account login of each day |
| `user:registrationCodeResult` | 验证码发送结果，含可选的剩余冷却毫秒数 `retryAfterMs` |
| `user:registered` | 注册成功 |
| `user:emailBindingCodeResult`、`user:recoveryCodeResult` | 发信请求结果和可选的 `retryAfterMs` |
| `user:emailBindingResult` | 绑定成功返回 `profile`，否则返回 `message` |
| `user:passwordResetResult` | 重设成功返回 `username`，否则返回 `message` |
| `user:loggedIn` | 登录成功 |
| `user:profile` | 个人资料 |
| `user:avatarUpdated` | 头像已更新 |
| `user:cardBackUpdated` | 牌背已更新 |
| `shop:purchaseResult` | 牌背购买成功 |
| `user:achievement` | 成就解锁 |
| `user:error` | 用户错误 |
| `room:created` | 房间创建成功 |
| `room:joined` | 已进入房间或完成入座，`isSpectator` 表示当前身份 |
| `room:state` | 房间状态 |
| `room:players` | 玩家列表更新 |
| `room:scoreboard` | 计分板 |
| `room:gameStarted` | 游戏开始 |
| `room:interact` | 局内表情：`{ fromId, toId, emotion, targetCharm }` |
| `room:mechanicalInteractionState` | 仅发给本人，包含冷却总时长、剩余时间和动作价格。发送后由 `user:profileUpdated` 同步库存和账号金币 |
| `room:mechanicalInteract` | 广播已受理的机械动作，包含目标席位和动作 ID |
| `room:error` | 房间错误 |
| `room:left` | 已离开房间 |
| `room:destroyed` | 房间已解散 |
| `room:list` | 房间列表 |
| `game:state` | 游戏状态（按玩家过滤手牌）。机械桌仅向本人发送 `myChips`，顺序为 `[100, 50, 20, 10, 5, 1]`。`turn` 包含行动者及剩余时间，`cardGate` 包含本批发牌确认号 `id` 和公共牌起始索引 `boardFrom`（底牌批次为 `null`） |
| `game:yourTurn` | 轮到你操作 |
| `game:actionLog` | 操作记录，加注事件的 `raiseBy` 为本次抬高的注额，超时事件带 `timedOut: true` |
| `game:handStart` | 新一手开始 |
| `game:showdown` | 摊牌 |
| `game:showHandOption` | 经典桌通知未摊牌获胜者可选择展示手牌 |
| `game:holeShown` | 宣告本手已亮单张底牌。公开牌面与 `shownHoleIndex` 随过滤后的牌局状态同步 |
| `game:holeRevealDenied` | 亮牌请求被拒绝，仅回给发起玩家 |
| `archive:earned` | 仅向符合条件的本人发送纪念小票数据 |
| `archive:list` / `archive:removed` | 返回本人档案列表或移除结果 |
| `game:handShown` | 玩家已公开手牌，机械桌附 `receiptId` 和 `hand` 更新结算单 |
| `game:handEnd` | 本手结束，机械桌附带 `receiptId` 和可自愿展示手牌的 `showHandPlayerIds` |
| `game:waitingForNext` | 等待下一手，机械桌附带结算单编号、服务端截止时间和剩余毫秒数 |
| `game:receipt` | 恢复当前结算单和下一手的计时状态，单独向本人恢复 `myChips` |
| `stats:leaderboard` | 排行榜数据 |

### 房间系统

- 6位随机房间号，易于分享
- 经典牌桌支持 2~8 人，机械牌桌支持 2~9 人。创建时选「第二版 · 机械牌桌」，等候室会显示已占和总席位，例如 `1/9 席`。
- 房主可开始游戏
- 断线自动检测，15分钟超时自动断开
- 支持断线重连
- 空房间自动清理

### 游戏引擎

- 完整德州扑克规则：翻牌前 → 翻牌 → 转牌 → 河牌 → 摊牌
- 支持 5 种模式：经典、急速、短牌、高额、All-in/Fold
- 完整的牌型评估：高牌到皇家同花顺
- 支持 All-in 和边池
- 自动发牌、自动轮转
- 机械桌由服务端给每次行动分配 30 秒，超时可过牌时自动过牌，否则自动弃牌

## 部署

《菲雅的沼泽》从「其他游戏」进入，也可直接打开 `/feya/` 的邀请或单人入口。主大厅设置 `FEYA_UPSTREAM=http://127.0.0.1:4186` 和 `FEYA_BRIDGE_KEY_FILE`。菲雅独立服务设置 `FEYA_BASE=/feya` 和版本目录外的 `FEYA_DATA_DIR`。房间仍使用菲雅自己的席位凭证。

### 本地开发

```bash
npm run dev   # 使用 --watch 自动重启
```

### 生产部署

```bash
# 设置端口
PORT=8080 npm start

# 使用 PM2 守护进程
npm install -g pm2
pm2 start server/index.js --name poker-online
pm2 save
```

### Docker 部署

```bash
docker compose up -d --build
```

### 自动部署

本项目的自动部署只更新主牌桌 `poker-online`。4000 端口牌桌独立维护。

```bash
# 单次检查更新并部署
bash auto-deploy.sh

# 持续监测模式（每60秒检查一次）
bash auto-deploy.sh --watch
```

## 日志系统

服务端日志统一写入 `data/logs/server-YYYY-MM-DD.log`，每天自动新建文件，保留最近 7 天。格式为 JSONL（每行一条 JSON），方便 `grep`/`jq` 过滤。

### 日志级别

| 级别 | 含义 |
|------|------|
| `DEBUG` | 牌局详细过程（每个行动、阶段切换） |
| `INFO` | 常规运营事件（登录、创建房间、每手结果） |
| `WARN` | 需要关注的异常（断线、心跳超时、认证失败） |
| `ERROR` | 需要排查的错误（存储失败、计分板失衡、运行时异常） |

可通过环境变量 `LOG_LEVEL` 控制最低写入级别（默认 `DEBUG`）。

### 日志分类（category）与事件（event）

**AUTH — 认证**
| event | level | 说明 |
|-------|-------|------|
| `user_register` | INFO | 用户注册成功 |
| `user_login` | INFO | 密码登录成功 |
| `user_token_login` | INFO | Token 自动登录成功 |
| `auth_fail` | WARN | 登录/Token 校验失败 |

**ROOM — 房间**
| event | level | 说明 |
|-------|-------|------|
| `room_create` | INFO | 创建房间 |
| `player_join` | INFO | 玩家加入房间 |
| `player_leave` | INFO | 玩家主动离开 |
| `player_disconnect` | WARN | 玩家断线，等待重连 |
| `player_reconnect` | INFO | 玩家重连成功 |
| `scoreboard_imbalance` | ERROR | 计分板盈亏总和不为零 |

**GAME — 牌局**
| event | level | 说明 |
|-------|-------|------|
| `hand_start` | INFO | 一手牌开始（含座位、盲注配置） |
| `hand_action` | DEBUG | 玩家行动（弃牌/过牌/跟注/加注/All-in） |
| `hand_phase` | DEBUG | 阶段切换（翻牌/转牌/河牌/摊牌，含公共牌、底池） |
| `hand_end` | INFO | 一手牌结束（含赢家、底池分配） |

**NET — 网络**
| event | level | 说明 |
|-------|-------|------|
| `heartbeat_timeout` | WARN | 心跳超时，强制断开连接 |

**SYS — 系统**
| event | level | 说明 |
|-------|-------|------|
| `server_start` | INFO | 服务器启动 |
| `ws_error` | ERROR | WebSocket 连接异常 |
| `userstore_load_fail` | ERROR | 用户数据文件加载失败 |
| `userstore_save_fail` | ERROR | 用户数据文件保存失败 |

### 常用查询示例

```bash
# 查看今天所有 WARN/ERROR
grep -E '"level":"(WARN|ERROR)"' data/logs/server-$(date +%F).log | jq .

# 查某房间的所有事件
grep '"roomCode":"ABCD"' data/logs/server-$(date +%F).log | jq .

# 查计分板失衡记录
grep '"event":"scoreboard_imbalance"' data/logs/server-$(date +%F).log | jq .

# 查某手牌的完整过程（handNum=5）
grep '"handNum":5' data/logs/server-$(date +%F).log | jq .

# 查某玩家的所有断线记录
grep '"event":"player_disconnect"' data/logs/server-$(date +%F).log | jq .
```

## 技术栈

- **后端**: Node.js + ws (WebSocket)
- **前端**: 原生 HTML/CSS/JavaScript（无框架、无构建工具）
- **持久化**: JSON 文件存储
- **音效**: Web Audio API 合成
- **部署**: Docker / PM2 / Nginx 反向代理

## 房间样式

创建房间时可以选择第一版经典牌桌或第二版机械牌桌。机械牌桌面向桌面，三段 SVG 机械臂负责发牌、弃牌回收，Canvas 筹码随服务端的本轮下注与底池状态散开、堆叠和收池。各玩家的视角都把自己的座位放在桌底，并保持顺时针座次。机械桌使用 1432 × 832 的固定舞台，窗口先收窄留白，空间不足时整座舞台等比缩小。主操作台和自动跟注盒底沿对齐，窗口窄到两者会重叠时，舞台整体移到自动跟注盒上方。点阵背景铺满窗口，退出、自动跟注和右上角功能键保持屏幕原尺寸。手机点击加入、观战或开始游戏时会尝试进入全屏，并在全屏后请求锁定横屏。右上角可手动切换全屏。竖屏时显示横握引导，横屏后主舞台按动态视口和安全区等比缩放。加注滑杆使用扩大后的触控区，拖动仍按 10 单位吸附。右上角控制座的操作记录和计分板沿双导柱向左推出，切换时先收回当前抽屉，再推出另一扇。操作记录按牌局阶段分段并自动滚到最新条目，计分板显示在座玩家的本场净盈亏。

机械桌计分板在房间存续期间保留退出玩家的名字和累计净盈亏。同一账号重新加入该房间后继续累计原记录。

电脑版在操作台右侧显示本人实存的筹码，叠成中间高、四周低的山丘状。自己下注时，筹码从储备堆飞到桌上的下注区，赢池时飞回储备堆。手机端只绘制桌面各席下注堆和底池，自己的下注从卡座飞出，赢池时筹码飞向头像。其他玩家的下注始终从各自卡座飞出。右上角的「我的筹码」抽屉在手机和电脑上都可用，横排显示 1、5、10、20、50、100 六种面值与实时剩余枚数，仅本人可见。

个人储备、各席下注和底池的每摞筹码沿高度轻微左右错位，整体保持直立。当一堆达到 24 枚时，有余量的 1、5、10 面值筹码可抽出最多六枚，单独放在前缘或斜靠在堆边。空间窄时减少或省去散筹码。单席下注筹码多时，逐渐拆成更多矮摞向桌内横向铺开。这些筹码同样参与下注、收池和派奖。

全屏、横屏锁定、竖屏引导和安全区适配仅用于第二版机械牌桌。第一版经典牌桌沿用原来的手机布局和触摸行为。通过房间号进入时，如果浏览器在确认房间类型前收回了点击授权，可以在第二版的准备、开始游戏或全屏键上重新触发。

第二版手机横屏会在进入全屏和完成旋转时重新测量可视区域。操作台占桌宽的 90%，上排数字窗、滑槽和快捷键等高，跟注或过牌文字与金额并排。操作台紧贴底部卡座，卡座省去庄家和大小盲三联灯条。底池滚轮加高，左下角自动跟注盒缩小。结算小票抽出后在安全区内等比放大，最多为原展示尺寸的 1.5 倍。自己的收藏柜和右侧其他抽屉使用同一套滑轨与开关规则。手机按可用空间等比缩小整个收藏柜，首屏展示原有的两行两列置顶票，普通档案仍可滚动查看。打开收藏柜时可继续操作牌桌。点对手头像进入访客收藏柜后，可先看对方展示的票据，再点「全部」浏览完整档案。轮到自己行动时，访客收藏柜自动收起。

机械桌的通知从发牌机顶沿背后升起，普通提示亮翠绿灯，结算亮暖金灯，警告亮琥珀红灯。铭牌停留约 2.5 秒，期间收到新通知会先回落半截再换字，最后缩回顶沿遮罩内。

桌下的机械操作台常驻，玩家等待、弃牌或全下后会锁定。轮到行动时，可拖动刻度滑杆或按最小、半池、满池快捷键，再用下注或加注键提交。滑杆从合法最低额起每 10 筹码定格，右端限位对应精确的全下额。加注额由只读滚轮显示；黄色按钮下方的小滚轮显示实际跟注额，过牌时滚回四个零。左下角的自动巡航控制盒用拨片开关联动指示灯和安全滑门。上限由机械滚轮显示，每次按键增减一个大盲注，可长按连调。上限为 0 时仅自动过牌，服务器确认自动操作后灯珠闪烁两次。

公共牌上方的四角铆钉底池铭牌内嵌滚轮，显示本手总额。铭牌底沿固定在公共牌区上方，发牌机与公共牌之间新增 64 像素的纵向空间，供底池筹码自然堆叠。大底池沿公共牌上方往两侧铺开，重叠时盖在各席下注筹码前方，机械臂绘制在筹码上方。底池与各席下注均按实际面值和枚数绘制，高出桌沿的筹码与越过桌边的阴影会完整显示。下注确认后，本次新增的筹码从卡座舌片错峰弹出，先散开再聚进原下注堆。换轮时等这批筹码落位后再播收池动画，牌局照常推进。五张公共牌按翻牌、转牌、河牌分为 3+1+1，直接落在桌布上。摊牌时，赢家成牌用到的公共牌本身亮起暖金细边。九段磨砂玻璃灯柱位于牌桌左侧卡座之外，随主舞台一起缩放，只用自己的手牌和已亮出的公共牌评估牌力。两根亮银立柱由三道黄铜抱箍连接。底座三格 24 像素分体翻页窗显示牌型，翻完后每格以单个字形对齐折缝，两字牌型显示在右侧两格。没牌时灯柱仍在桌边，九格灯熄灭，三个字窗留空。同花顺点满九段，皇家同花顺还会触发金色扫光和顶灯脉冲。行动倒计时沿头像框内侧的深炭灰圆角方槽顺时针消退，3.75 像素的翠绿灯带带有跟随光点。最后五秒切换为琥珀红光，与座位指示灯同步快闪。超时弃牌由原有机械臂队列回收。下注、收筹码和滑杆棘轮音效均由 Web Audio 合成，并由右上角音效开关控制。

机械臂为每位玩家送一次底牌，途中只显示一张，放到手牌区中央后两张牌向左右滑开。公共牌仍逐张发放。每批底牌展开或公共牌落位后，由在线玩家端确认。服务端收到确认后才启动行动倒计时、推进下一批全下公共牌或结算。弃牌逐张回收，当前下注轮可马上交给下一位玩家。若弃牌回收排在下一批发牌之前，机械臂按原有队列顺序处理。后台标签页和减少动态效果模式直接落位，断线玩家退出本批等待，未收到确认的批次有服务端时限。结算小票等待最后一枚底池筹码落袋后进入走纸阶段。

本手未弃牌且尚未摊牌时，可免费自愿亮出一张底牌。鼠标悬停或触屏轻点后，点击牌顶的机械眼睛键确认。机械臂在后台拎起并翻面。自己视角的已亮牌向桌心前移，牌顶显示青灯「已亮」铭牌；对手视角用完整牌面和细高光边表示已公开。本手只可亮一次，公开后不可撤回。下注和倒计时照常运行。

第二版获胜或参与摊牌并成四条、同花顺、皇家同花顺，或单手净赢至少 2,000 时，小票会自动存入账号收藏柜。牌局结算票落定后盖金章，点「存入收藏柜」飞入右上角档案抽屉。大厅也能打开收藏柜，按时间倒序查看、重温或移除票据。归档保留本人底牌、公共牌及每位玩家盈亏。

第二版点击其他在桌玩家的卡座，双导柱按键翼朝桌外滑出，可发送丢飞、烧焦或敲桌。每日签到各补 1 个，先用对应库存，用完后分别从账号扣 20、30、10 金币。互动和商城共用账号金币余额，牌局筹码和底池单独结算。成功发送后所有目标和动作共用 30 秒冷却，按键覆有斜纹锁片，底栏显示冷却进度。丢飞时，机械臂拔出头像、反向蓄力并在挥臂中段松爪。头像继承松爪速度和旋转，在桌布上连续反弹，撞到护栏时折回。停稳后冒出眩晕星星，机械臂沿停下的角度夹回原卡槽。烧焦会从桌面内侧蓄能后射向头像，焦痕限定在头像内。互动排在发牌等牌桌任务之后，结束时头像和手牌复位。

筹码面值为 1、5、10、20、50、100。默认 2000 开局发放 85 枚：100 面值 10 枚、50 面值 10 枚、20 面值 12 枚、10 面值 15 枚、5 面值 18 枚、1 面值 20 枚。服务器维护玩家的私有库存。下注先从库存中找能凑齐的组合，找不到才拆换大面值。收池保留桌上的筹码，派奖和退款从底池扣出相应面值，余额库存随牌局延续。其他档位按各自的起始金额配筹。

牌桌只展示本轮下注和底池的筹码，金额标签可查看桌面筹码明细。机械桌关闭表情互动和座位宠物。手牌使用收牌玩家的牌背，公共牌翻开前使用自己装备的牌背，观战视角沿用默认牌背。机械臂在吐牌前确定牌背，直到卡牌落位都沿用该牌背。每手结束后，底座下方步进吐出接近出纸口宽度的结算小票，机械臂夹住纸边抽离，小票随后移到桌面中央放大。小票列出总底池、公共牌、已公开手牌、牌型和每位玩家的实际净输赢。在线玩家的小票展示完成后，票尾统一倒计时 20 秒。房主可提前开始下一手，其他玩家在同一位置看到等待提示。进入下一手时随即收起小票。隐藏页面和减少动态效果模式直接展示票据，重新连接会恢复当前小票和剩余时间。

机械牌桌始终保留九个卡座。居中的发牌机两侧各一席，左右桌沿各两席，底部三席，自己固定在底部正中。新访客直接观战，发牌机铭牌提示「点击空位入桌」。中途点击空位后，该席在全桌显示灰色头像且没有手牌，下一手自动参赛。桌上玩家的铭牌按顺序提示「某某进入观战」和「某某入桌」。空位显示凹槽、暗滚轮及熄灭的灯牌，入座后显示头像、姓名和筹码余额。头像下方的浅暖灰嵌入灯条将 D、SB、BB 排在同一条凹槽里，按当前身份独立点亮。连接舌片朝向桌心，手牌贴着舌片落位，下注筹码在各席手牌旁错位堆叠，顶部左右席的筹码向两侧摆放。大额下注保留多摞筹码的高低变化和完整软投影。筹码堆交叠时，桌面位置靠下的筹码堆显示在前方。牌与筹码交错时优先显示筹码。轮到行动时亮绿灯，收池时亮暖金灯。余额使用至少五位独立滚轮，扣款向下滚动，进账向上滚动。结算时由外圈到内圈依次剥离每摞堆顶，把桌面上的底池筹码逐枚送至收款座位。筹码越多，吸收持续越久，后半程发射逐渐加快。余额随实际命中更新，在最后一枚命中时开始卡位，最终显示服务端余额。系统的减少动态效果设置会跳过飞行动画和滚动。

弃牌玩家和未摊牌获胜的玩家可在结算小票底部点击“展示手牌”，按钮位于下一手按钮左侧。点击后，自己的两张手牌会出现在所有人的小票上，重连时也会保留。未选择展示的手牌保持隐藏，下一手倒计时继续运行。

机械臂通过 `arm.enqueue(name, task)` 或 `arm.enqueue(name, tasks)` 调度发手牌、翻公共牌、弃牌和拉取结算小票。任务提供桌面坐标或坐标回调，可附加 DOM 道具以及抓取、携带、释放和落地回调。预设组合取物、摆出、刹停、悬停和释放，并指定底座灯色、仓门和平滑归位参数。底座仓室带滑轨和出牌滚轮，机械臂的连杆和轴承投影随伸展距离和抬升调整。`MechanicalArmPresets.giftExample` 演示悬停和轻抛落地，可注册到独立的控制器验证扩展接口。

肩部滑台沿整条导轨跟进。三节刚性大臂套筒和液压活塞沿轴滑移，双连杆读取两端偏心销轴，肘部夹角硬限位为 25–155°。腕部有 32 像素的独立双光轴行程，用于直线抽牌、放牌和塞牌。出仓牌、公共牌和自己的手牌使用同一尺寸。发牌口用约 140 毫秒吐出约 57% 的牌身，夹爪夹住露出的牌边后抽离。发公共牌和自己的手牌时，末端夹爪在松爪前沿腕轴带牌翻面，花色始终对齐牌面中心。发向对手的牌背面朝上，松爪后用约 150 毫秒缩到展示尺寸。对手的弃牌在夹离座位后恢复标准尺寸，正对碎牌口插入约六成再松爪。出仓和回收的卡牌均从槽口下唇边上方经过，在深色缝隙的中线处裁切。碎牌口继续卷入直至吞没牌身，前后每张独立处理。机械臂在队列清空后折回圆角底座的托架。底座上层集成局数滚轮、阶段翻页牌和盲注铭牌。

## 3D Seat Pets

- Pet models live in `public/assets/pets/models/`, previews in `public/assets/pets/previews/`, and the Kenney CC0 license is kept at `public/assets/pets/License.txt`.
- The frontend uses local Three.js `0.184.0` from `/vendor/three/...`; `public/js/pets3d.js` renders equipped pets as a WebGL overlay on the existing DOM table.
- Player profiles store `ownedPets` and `equippedPet`; public profiles and `game:state.players[]` expose `pet`.
- `user:setPet { id }` equips an owned pet, and `id: ""` unequips.
- `shop:buyBlindBox { id: "pet-blindbox" }` costs 1000 coins, draws only unowned pets, returns `rewardType: "pet"` and `petId`, and does not auto-equip.

## 主题牌背盲盒

- 精品牌背拆分为两个 1000 金币盲盒：`onepiece-cardback-blindbox` 包含 15 张海贼王主题牌背，`cute-cardback-blindbox` 包含 9 张可爱水果动物风牌背。
- 24 张精品牌背不公开单独售卖，也不会进入普通牌背盲盒；玩家已经拥有的牌背不受影响。
- 每个主题盲盒只从自己奖池中尚未拥有的牌背等概率抽取，不会重复；对应奖池全部集齐后不能继续购买。
- 管理员后台的“盲盒管理”支持新增盲盒、选择牌背奖池并从奖池中指定封面、修改价格和排序，并通过“上架”状态控制商城展示。
- 点击盲盒可查看更大的牌背预览、完整奖池、拥有状态和收集进度。

## Road Map

- [x] 基础德州扑克（经典/急速/短牌/高额/All-in 模式）
- [x] 用户注册、登录、Token 自动登录
- [x] 房间系统（创建/加入/观战/断线重连）
- [x] 头像选择、成就系统、排行榜
- [x] 送礼更新保留当前公共牌，离开牌桌后停止宠物动画
- [x] 玩家座位旁的筹码堆显示本轮累计下注，换轮后清空
- [x] 默认象牙白横向圆角牌桌，支持场景主题切换和自定义桌面图片
- [x] 操作记录、计分板
- [ ] 玩家个人数据统计（胜率、手数、收支曲线）
- [ ] 房间内聊天（文字 + 快捷表情）
- [ ] 锦标赛模式（多桌淘汰赛）
- [ ] 牌局回放（手牌历史回顾）
- [ ] AI 机器人（单人练习模式）
- [ ] 多桌同时游戏

# OmpBuddy 会话加载小尾巴（Loading Tips）复刻方案

- 状态：P1 + P2 全部实施完成，含代码审查修复；typecheck ✅ / 全量测试 228 用例全过 ✅ / build ✅ / dev 启动冒烟 ✅ / 真实应用 CDP 交互验收 14 项全过 ✅
- 来源：对 WorkBuddy 桌面版 5.13.2（`C:\Program Files\WorkBuddy\versions\5.13.2`）逆向调研
- 范围：在 chat 会话的流式状态行复刻 WorkBuddy 的「俚语小尾巴」——思考中随机轮换的俚语/提示语；含 7 种界面语言的池回退与 UI 翻译；不改 vendored omp 内核与 RPC 协议
- 关联代码（新增/修改）：`src/lib/loadingTips.ts`（新增）、`src/components/LoadingTip.tsx`（新增）、`src/components/ChatView.tsx`、`src/App.tsx`、`src/components/SettingsModal.tsx`、`src/types.ts`、`electron/store.ts`、`src/styles/app.css`、`src/locales/*.ts`（7 个）、`tests/loading-tips.test.cjs`（新增）
- 语料基线：`docs/assets/loading-tips/*.txt`（自 WorkBuddy 提取的原始文案池，见 §2.1）

---

## 1. 背景与目标

WorkBuddy 在会话流式响应期间，于状态行（`已处理 3m42s · 已消耗 ◇ 0`）尾部展示一条浅灰小字文案，内容从「无厘头俚语 + 产品使用提示」混合池中随机抽取、每 10 秒轮换一条，例如：

> 从自动化模板里开始你的第一个自动化任务吧

这类「小尾巴」能显著缓解长任务等待的焦虑感，是低成本高感知的拟人化细节。

目标：**在 OmpBuddy 的 `正在处理… 03:42` 状态行尾部复刻同款机制**——随机、轮换、可关闭、跟随界面语言、遵循现有主题变量。

非目标：

- 不在已完成态展示小尾巴（WorkBuddy 仅在 streaming 中展示）；
- 不改 SettingsStore / electron 主进程（偏好存 localStorage 即可）；
- 不引入 WorkBuddy 的企业版屏蔽逻辑（OmpBuddy 无企业账号体系），仅保留等价的「用户关闭」开关。

## 2. WorkBuddy 原版调研（逆向结论）

### 2.1 文案池

池定义在 renderer chunk `src-DZoAYze2.js`（中文以 `\uXXXX` 转义存储，需解码后按 `.split(sep)` 切分）。共 4 个池：

| 变量 | 语言 | 分隔符 | 条数 | 内容风格 |
|---|---|---|---|---|
| `wo` | 中文 | `.` | 146 | 思考中俚语/状态（信息梳头中 → CPU 已起飞，风扇在劝它冷静 → 正在用脑过度，已申请工伤） |
| `To` | 中文 | `.` | 131 | 产品使用提示（不确定需求怎么说？… → 从自动化模板里… → 专业判断请人工复核，我的输出仅供参考） |
| `So` | 英文 | `.` | 79 | 思考中俚语/状态 |
| `Co` | 英文 | `(` | 111 | 产品使用提示 |

提取后的原始语料已存至本项目：

- `docs/assets/loading-tips/zh-slang-pool.txt`（146 条）
- `docs/assets/loading-tips/zh-tip-pool.txt`（131 条）
- `docs/assets/loading-tips/en-slang-pool.txt`（78 条）
- `docs/assets/loading-tips/en-tip-pool.txt`（110 条）

合并逻辑（反编译还原）：

```js
function getLoadingTips(locale) {
  return normalizeLocale(locale) === 'en'
    ? withBrandName([...So, ...Co])   // 英文 189 条
    : withBrandName([...wo, ...To]);  // 中文 277 条
}
```

- `normalizeLocale`：仅区分 en 前缀语言 vs 其它（zh 系全走中文池，zh-TW 无独立翻译）。
- `withBrandName`：读取 `document.body[data-product-name]`，把文案里的 `WorkBuddy` 替换为品牌名（白标机制；OmpBuddy 复刻时可简化为构建期直接写死 `OmpBuddy`）。

### 2.2 组件与轮换逻辑

组件 `LoadingTip`（同 chunk 内，导出符号 `Ct`），关键行为：

```js
function pickNextTip(tips, current) {
  if (tips.length === 0) return '';
  if (tips.length === 1) return tips[0];
  let i = tips[Math.floor(Math.random() * tips.length)];
  if (i === current) i = tips[(tips.indexOf(i) + 1) % tips.length]; // 重摇避免连续重复
  return i;
}

function LoadingTip({ tips, tipDismissLabel, onTipDismiss,
                      initialDelayMs = 4000, rotationIntervalMs = 10000,
                      divider = '|', placement = 'inline' /* | 'trailing' */ }) {
  // 1) 挂载后先静默 initialDelayMs(4s) —— 等待前期不展示；
  // 2) 4s 后 pickNextTip 随机出第一条，之后每 rotationIntervalMs(10s) 轮换一次；
  // 3) hover / focus 时暂停轮换（用户正在阅读）；
  // 4) 每次轮换以 key={tick} 重挂 tip 文本节点，触发 0.32s fade-in；
  // 5) tip === null（前 4s 或池为空）时整块返回 null；
  // 6) DOM：<span.tipPhrase><span.tipDivider>{divider}</span><span.tipText key>{tip}</span>
  //        {dismissLabel && <button.tipDismissButton>{label}</button>}</span>
}
```

外层 `Loading` 组件（`assistant-message` 容器）将 `loadingText` + 加载点 + `LoadingTip` 组成一行。会话页 `ConversationStreamingFooter`（`use-claw-control-H3hrHcU7.js`）的接入形态：

```jsx
<div className="conversation-streaming-footer">
  <LoadingText text={已处理 {duration}} />
  <CreditUsage credit={n} variant="loading" />   {/* 已消耗 ◇ N */}
  {tips.length > 0 && (
    <LoadingTip tips={tips} divider="|" placement="trailing"
                tipDismissLabel={t('chat.loadingTips.dismiss') /* 不再显示 */}
                onTipDismiss={dismissLoadingTips} />
  )}
</div>
```

### 2.3 偏好与开关

模块 `loading-tips-preference-Dssy18jl.js`：

- 关闭状态存 `localStorage`：`workbuddy.loadingTips.dismissed:<uid>`（`"1"` = 关闭），并有跨窗口 `storage` 事件 + `CustomEvent('workbuddy-loading-tips-preference-change')` 同步；
- 企业账号（`enterpriseId` 非空）强制不展示；
- 展示判定：`!enterprise && !dismissed && tips.length > 0`；
- 设置页项：`设置 > 个性化 > 欢迎语`（`settings.personalization.loadingTips` = 欢迎语，描述「当对话加载较慢时，用一句问候陪你等待。」；企业版描述「企业版不支持加载欢迎语。」）。

### 2.4 样式（还原自 CSS chunk）

```css
/* tip 容器：随主题弱化色 */
.tipPhrase { display:inline-flex; align-items:center; gap:8px; min-width:0;
             margin-left:8px; font-size:15px; line-height:1.75;
             color:var(--cb-text-disabled,#0000004d); }
/* 分隔符 */
.tipDivider { color:var(--cb-border,#d0d0d0); user-select:none; flex-shrink:0; }
/* 文本：ellipsis + fade-in */
.tipText { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
           opacity:0; animation:.32s ease-out forwards cb-tip-fade-in; }
/* 关闭按钮：hover / focus-within 才出现 */
.tipDismissButton { opacity:0; pointer-events:none; border:0; background:none;
                    color:var(--cb-text-secondary,#0000008c); cursor:pointer;
                    margin-left:auto; transition:opacity .16s ease-out,color .16s ease-out; }
.tipPhrase:hover .tipDismissButton, .tipPhrase:focus-within .tipDismissButton
  { opacity:1; pointer-events:auto; }
@keyframes cb-tip-fade-in { 0% {opacity:0} /* → 1 */ }
```

`placement="trailing"` 时容器 `flex:0 auto; margin-left:0`，并受外层 `.conversation-streaming-footer > .cb-loading-tip--trailing { flex:auto; min-width:0; max-width:100%; overflow:hidden }` 约束（窄面板下截断省略）。

## 3. OmpBuddy 复刻设计

> 修订说明（评审结论）：本项目支持 7 种界面语言（zh-CN / zh-TW / en / ja / ko / ru / ar），文案池与 UI 文案的语言策略按 §3.5 执行（P2 已为 zh-TW 建立专门繁化池）；「欢迎语」开关走 settings.json 持久化（§3.6），替代原方案中 localStorage 方案，关闭后可在设置中重新开启。

### 3.1 数据层：`src/lib/loadingTips.ts`（新增）

内联四个数组，内容取自 `docs/assets/loading-tips/*.txt` 并完成三步清洗：

| 池 | 来源 | 清洗后条数 | 说明 |
|---|---|---|---|
| `ZH_SLANG` | zh-slang-pool.txt（146） | 146 | 全部保留；6 条含 `WorkBuddy` 替换为 `OmpBuddy` |
| `ZH_TIPS` | zh-tip-pool.txt（131） | 70 | 删除 WorkBuddy 专属能力（Ask/Craft 模式、个性化回复风格、腾讯文档/乐享、小程序推送、积分/消耗、技能/PPT 海报、自动新起会话、@ 引用——Composer 无 @ 支持），同类合并去重（连接器类 18→3），按 OmpBuddy 现有能力改写措辞（规划模式、分组、归档、自动化、MCP、`/` 命令、记忆中心均存在） |
| `ZH_TW_SLANG` | ZH_SLANG 逐条转写 | 146 | P2 新增。台湾用语人工转写而非机械繁化：术语本地化（信息→資訊、缓存→快取、加载→載入、死机→當機、堵车→塞車、外卖→外送、回复→回覆、脑回路→腦迴路、质检→品管、脚手架→鷹架），少数大陆梗改写（搭子→夥伴、领导→老闆、我嘞个豆→哇塞、码字→打字、干活→做事/開工） |
| `ZH_TW_TIPS` | ZH_TIPS 逐条转写 | 70 | P2 新增。同上规则：设置→設定、项目→專案、分组→群組、文件夹→資料夾、批量→批次、归档→封存、访问→存取、自定义→自訂、保存→儲存、支持→支援、响应→回應、数据→資料、计划→計畫、周期→週期 |
| `EN_SLANG` | en-slang-pool.txt（79） | 79 | 全部保留；5 条品牌替换 |
| `EN_TIPS` | en-tip-pool.txt（110） | 70 | 与中文池逐一对应裁剪（另删 QQ 邮箱连接器、微信/企业微信远程遥控等腾讯专属项） |

合并后池规模：zh-CN 216 条、zh-TW 216 条、英文 149 条。导出 API（纯函数，无存储副作用，便于测试）：

```ts
import { getLanguage, type AppLanguage } from "./i18n";

export function getLoadingTips(lang?: AppLanguage): string[]; // 池按 §3.5 语言规则二选一
export function pickNextTip(tips: string[], current?: string | null): string;
```

存储逻辑不入本模块：开关状态由 `Settings.loadingTips`（§3.6）承载。

### 3.2 组件层：`src/components/LoadingTip.tsx`（新增）

```tsx
interface LoadingTipProps {
  tips: string[];
  divider?: string;            // 默认 "·"（对齐 OmpBuddy 现有 "· 耗时" 的视觉语言）
  initialDelayMs?: number;     // 默认 4000
  rotationIntervalMs?: number; // 默认 10000
  onDismiss?: () => void;      // 传入才渲染关闭按钮；去向由父级决定（§3.6 = 保存设置）
}
```

行为逐条对齐 §2.2：静默 4s → 随机首条（重摇防连续重复）→ 10s 轮换 → hover/focus 暂停 → key 重挂触发 fade-in → 空池/静默期返回 `null`；已关闭（父级不再渲染）或 `tips` 为空时不启动定时器。实现为纯 hooks 展示组件，不新增依赖。

### 3.3 样式：`src/styles/app.css` 追加

```css
.loading-tip { display:inline-flex; align-items:center; gap:8px; min-width:0;
               margin-inline-start:8px; color:var(--wb-text-placeholder); }
.loading-tip-divider { color:var(--wb-border-strong); user-select:none; flex-shrink:0; }
.loading-tip-text { min-width:0; overflow:hidden; text-overflow:ellipsis;
                    white-space:nowrap; opacity:0; font-size:12px; line-height:18px;
                    animation:loading-tip-fade-in .32s ease-out forwards; }
.loading-tip-dismiss { appearance:none; border:0; background:none; padding:0; cursor:pointer;
                       color:var(--wb-text-secondary); opacity:0; pointer-events:none;
                       margin-inline-start:8px; white-space:nowrap; font:inherit; font-size:12px;
                       transition:opacity .16s ease-out,color .16s ease-out; }
.loading-tip:hover .loading-tip-dismiss,
.loading-tip:focus-within .loading-tip-dismiss { opacity:1; pointer-events:auto; }
.loading-tip:hover .loading-tip-dismiss:hover { color:var(--wb-text-strong); }
@keyframes loading-tip-fade-in { from { opacity:0 } to { opacity:1 } }
```

- 颜色全部走 `src/styles/themes.css` 既有语义变量，明暗主题自动适配；
- 字号 12px 对齐 `.msg-assistant-status`（WorkBuddy 原版 15px 是其字号体系，不照抄）；
- `margin-inline-start` 用逻辑属性，ar（RTL）下方向自动翻转，分隔符仍显示在文本前侧（flex 顺序随 `dir` 翻转）。

### 3.4 集成点：`src/components/ChatView.tsx` 与 `src/App.tsx`

ChatView 新增两个 props：`loadingTipsEnabled: boolean`、`onDisableLoadingTips?: () => void`。在 `msg-assistant-status` 的 streaming 分支追加（约 :1142）：

```tsx
{running && streaming ? (
  <>
    <Loader2 size={12} className="spin" />
    <span>{t("正在处理…")}{" "}{formatClock(elapsedMs)}</span>
    {loadingTipsEnabled && (
      <LoadingTip tips={loadingTips} onDismiss={onDisableLoadingTips} />
    )}
  </>
) : ...}
```

- `loadingTips = useMemo(() => getLoadingTips(), [])`：语言切换经应用重载生效，挂载期取一次即可；
- 展示条件即现有分支条件（`running && streaming`），完成后回落到 `已完成`；
- `正在思考…`（`assistant-typing` 行，等待首个 token 阶段）同样接入 `LoadingTip`，行为一致；
- App 侧 `loadingTipsEnabled={settings?.loadingTips !== false}`，`onDisableLoadingTips` 走 §3.6 的保存链路；
- `BackgroundTaskPanel`（后台任务展开卡片）在头部下方追加一行 `LoadingTip`（props：`tips/tipsEnabled/onDismissTip`），收起态 pill 不展示，避免宽度抖动。

### 3.5 多语言（i18n）

池的语言映射（P2 起三池路由）：

| 界面语言 | 文案池 | 说明 |
|---|---|---|
| zh-CN | 中文池（216 条） | 原生 |
| zh-TW | 专门繁体池（216 条） | 台湾用语人工转写 + 术语本地化（§3.1），与 zh-CN 池条目一一对应 |
| en / ja / ko / ru / ar | 英文池（149 条） | WorkBuddy 对非 zh 语言同样回退英文池 |

UI 字符串全量走 i18n，新增 3 个键（zh-CN.ts 为键源，`Messages = Record<MessageKey, …>` 类型约束会强制其余 6 个语言文件补齐，缺失即 typecheck 失败）：

| 键 | zh-CN | zh-TW | en | ja | ko | ru | ar |
|---|---|---|---|---|---|---|---|
| `欢迎语` | 欢迎语 | 歡迎語 | Greeting | ウェルカムメッセージ | 인사말 | Приветствие | رسالة ترحيب |
| `当对话加载较慢时，用一句问候陪你等待。` | 同键 | 當對話載入較慢時，用一句問候陪你等待。 | When a reply is slow, a short greeting keeps you company while you wait. | 応答に時間がかかるとき、一言の挨拶が待ち時間をやさしく埋めます。 | 응답이 느릴 때 한마디 인사가 기다림을 대신합니다. | Когда ответ задерживается, короткое приветствие скрашивает ожидание. | عندما يستغرق الرد بعض الوقت، ترافقك عبارة ترحيب أثناء الانتظار. |
| `不再显示` | 同键 | 不再顯示 | Don't show again | 今後表示しない | 다시 표시하지 않음 | Больше не показывать | عدم العرض مجددًا |

RTL：ar 下容器 flex 方向随 `dir` 自动翻转，样式使用逻辑属性（§3.3）。

### 3.6 设置持久化：「欢迎语」开关（settings.json）

复用既有设置链路（替代 WorkBuddy 的 localStorage dismissed 语义，二者等价且可再开启）：

1. **类型双侧同步**：`src/types.ts` 的 `Settings` 与 `electron/store.ts` 的 `OmpBuddySettings` 各加 `loadingTips?: boolean;`（默认 `true`，normalize 时非布尔值归一为 `true`）；
2. **设置页**：`SettingsModal` general 节新增一行开关（复用 `nt-switch` 样式，与语言/工作目录行同级）：标签「欢迎语」，描述「当对话加载较慢时，用一句问候陪你等待。」，随 保存设置 走 `onSave` 全量写入；
3. **小尾巴上的「不再显示」**：`ChatView` 的 `onDisableLoadingTips` → App 侧乐观更新 `settings.loadingTips=false` → `api.saveSettings({ loadingTips: false })`（对齐主题保存的乐观/回滚模式），失败时回滚并即时隐藏；
4. 重新开启：设置 > 通用 > 欢迎语 打开即可。

### 3.7 测试：`tests/loading-tips.test.cjs`（新增）

沿用现有 `loadRendererModule`（`ts.transpileModule` + `./i18n` stub）模式，stub 的 `getLanguage` 可切换：

1. `pickNextTip`：空池返回 `''`；单条返回该条；多条不与 current 连续重复；多次抽样可覆盖所有条目；
2. `getLoadingTips`：zh-CN / zh-TW 各返回专属池、en/ja/ko/ru/ar 返回英文池；池内无空串、无重复条目；
3. 语料完整性：三个池均不含 `WorkBuddy` 残留、不含已知裁剪关键词（简繁双形态：腾讯/騰訊、小程序/小程式、个性化/個人化、积分/點數、连接器/連接器、海报/海報、乐享/樂享等——已统一为 MCP 措辞）；zh-TW 池额外做简体字形质检（设/应/归/载/记/据/单/复/冲/输/专/变/条/内 等简化字不得出现）；
4. 组件生命周期（`tests/loading-tip-component.test.cjs`，jsdom + 假计时器，8 用例）：静默期不渲染 → 首条出现（含分隔符与关闭按钮）→ 轮换且不与上一条重复 → 悬停暂停/移出恢复 → 点击关闭触发回调并隐藏且计时器清空 → 空池永不渲染 → 无 onDismiss 不渲染按钮 → 非正 rotationIntervalMs 保持隐藏 → 卸载后无计时器泄漏；
5. 真实应用交互验收（CDP 驱动 dev 页面，14 项全过）：bridge 存在、静默期、出现、文案来自池、分隔符、按钮本地化（不再显示）、主题色生效（非透明）、轮换、悬停暂停、移出恢复、关闭回调、关闭后隐藏、多个轮换窗口后仍隐藏、测试挂载清理干净。

### 3.8 验收清单

- [ ] 发起一轮较长回复：状态行前 4s 无小尾巴，之后出现随机一条，10s 换一条；等待首个 token（正在思考…）与后台任务展开卡片同样出现；（核心行为已由组件测试 8 用例 + CDP 交互验收 14 项覆盖，此条为人工体验复核）
- [ ] 鼠标悬停小尾巴时停止轮换，并浮现「不再显示」；点击后本次及后续会话均不再出现，设置 > 通用 > 欢迎语 变为关闭；
- [ ] 设置 > 通用 > 欢迎语 重新开启后恢复展示；
- [ ] 切换 en/ja/ko/ru/ar 显示英文池；zh-TW 显示专门繁体池（台湾用语）；ar 下布局不破（RTL）；
- [ ] 明/暗主题下颜色可读；窄窗口超长文案截断省略不换行；
- [x] `npm run typecheck`、`npm test` 通过（vendor 安装后 220 用例全过、0 跳过）；
- [x] `npm run dev` 启动冒烟：主进程正常拉起、窗口 `OmpBuddy` 正常显示（WorkBuddy 沙箱环境下需 `env -u ELECTRON_RUN_AS_NODE -u NODE_OPTIONS npm run dev`，见附录备注）。

## 4. 分期与风险

| 阶段 | 内容 |
|---|---|
| P1 | §3.1–3.8 全量：数据 + 组件 + 样式 + ChatView/App 接入 + 设置开关 + 测试（已完成） |
| P2 | zh-TW 专门繁化池（216 条，人工转写 + 术语本地化，已完成）；`正在思考…` 行接入（已完成）；`BackgroundTaskPanel` 展开卡片接入（已完成） |

风险与对策：

- **文案合规**：俚语池含网络梗（"我嘞个豆"、"主打一个认真"），风格偏轻佻；已按 WorkBuddy 原样保留（zh-TW 池中个别大陆梗已本地化改写），如需收敛仅替换语料即可（结构不受影响）。
- **WorkBuddy 专属提示残留**：§3.1 清洗已完成并写入测试断言（简繁双语禁词扫描），后续补语料需同步维护。
- **zh-TW 转写质量**：逐条人工转写并经测试字形质检兜底；个别梗为贴近台湾语境做了改写（见 §3.1），如需更地道的表达可在语料层继续打磨，不影响机制。
- **体积**：三语池约 +30KB（未压缩）renderer 体积，可忽略；如介意可按语言动态 import，暂无必要。
- **定时器**：仅 streaming 期间存在 1 个 interval，unmount/dismiss 即清理，无常驻开销。

## 附：WorkBuddy 内部实现索引（供后续对照）

| 项 | 位置（5.13.2 安装目录） |
|---|---|
| 文案池 + getLoadingTips + LoadingTip/Loading 组件 | `resources/app.asar` → `renderer/assets/src-DZoAYze2.js`（池变量 `wo/To/So/Co`，导出符号 `xt`=getLoadingTips、`Ct`=LoadingTip） |
| 会话流式页脚 | `renderer/assets/use-claw-control-H3hrHcU7.js` → `ConversationStreamingFooter`（divider `|`、placement trailing、`chat.loadingTips.dismiss`） |
| 项目任务流式页脚 | `renderer/assets/project-detail-page-CT81ypRh.js` → `StreamingFooter`（divider `·`） |
| 偏好逻辑 | `renderer/assets/loading-tips-preference-Dssy18jl.js`（`workbuddy.loadingTips.dismissed:<uid>`、企业屏蔽、`shouldShowLoadingTips`） |
| 设置文案 | `renderer/assets/zh-cn-BLpttwtC.js`（`settings.personalization.loadingTips*`、`chat.loadingTips.dismiss`=`不再显示`） |
| 已处理/已消耗 文案键 | `streamingDuration.label`=已处理 {duration}；`creditUsage.loadingPrefix`=已消耗（`i18n-D2fRB2y0.js`） |
| 解码备注 | 各语言文案在 chunk 内以 `\uXXXX` 转义存储，直接 grep 中文不可见，需先解码再按 `.split()` 切池 |

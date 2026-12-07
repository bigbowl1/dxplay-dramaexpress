# DramaExpress 短剧插件 —— DXPlay 使用说明书

一个用于 **DXPlay**（iOS / iPadOS / Apple TV / Mac，App Store 可下载）的短剧站源插件，把 <https://dramaexpress.net> 的英文短剧接入 DXPlay。

- 站点：https://dramaexpress.net
- 插件协议：`catalog@1`（DXPlay 官方社区插件格式）
- 插件 ID：`org.dxsrc.jsm.dramaexpress`
- 版本：1.0.3（封面修复 + 请求失败自动重试 3 次，缓解站点偶发超时导致的 `runtime.script-failed`）
- 内容：31 个分类剧库 + 关键词搜索 + 在线播放（m3u8 / mp4 直连）
- 站点含 `BL & LGBTQ+` 分类，可根据需要在 DXPlay 中隐藏该分类；插件本身不额外索取任何权限。

---

## 一、工作原理（先读懂，排障会容易很多）

```
分类 / 搜索 / 详情  ──HTTP──> dramaexpress.net 页面（JSON-LD + SSR 数据）
播放                ──HTTP──> /api/episode-source/{bookId}/{serial}?lang=en
                              ↓ 返回 descriptor.chain[0].enc（Base64 AES-GCM 密文）
                              ↓ 用内置固定密钥解密（前 12 字节是 nonce）
                              ↓ 得到 m3u8 / mp4 直链 → DXPlay 直接播放
```

关键点：

| 事项 | 说明 |
|---|---|
| 站点防护 | Cloudflare。插件统一带浏览器 UA，**Go/curl 默认 UA 会被 403**，这是本插件最重要的兼容点 |
| 播放鉴权 | API 需带 `Referer` 指向分集页，否则返回 `{"error":"forbidden"}` |
| 播放地址 | 解密后是 `video-v6.mydramawave.com` 的 m3u8 或 `ns-aws-cdn.netshort.com` 的 mp4，**无鉴权、可直接播** |
| 两种源 | 同一站不同剧集来自不同片源（MyDramaWave / NetShort），插件已全部兼容 |
| 分类 | 站点实际上只有英文内容，按 31 个 genre 分类组织 |

---

## 二、安装（三步）

### 第 1 步：把插件文件放到一个能被 App 访问的网址

DXPlay 的插件配置是一个 JSON，里面的 `api` 指向 JS 文件。**相对路径按配置文件的 URL 解析**，所以两个文件必须放在同一个可访问目录。推荐做法：

本插件已托管在公开仓库 **https://github.com/bigbowl1/dxplay-dramaexpress**（main 分支），可直接使用以下 Raw 链接：

```
配置文件：https://raw.githubusercontent.com/bigbowl1/dxplay-dramaexpress/main/dxplay.json
插件脚本：https://raw.githubusercontent.com/bigbowl1/dxplay-dramaexpress/main/dramaexpress.js
```

如需换成自己的托管，步骤是：

1. 新建一个公开仓库（例如 `dxplay-dramaexpress`）；
2. 把本目录里的 **`dramaexpress.js`** 和 **`dxplay.json`** 两个文件上传到仓库根目录；
3. 用 Raw 链接（或任意可直链静态托管）指向 `dxplay.json`。

> 由于 `dxplay.json` 里写的是 `./dramaexpress.js`，而 DXPlay 会相对配置 URL 解析，你**不需要**改 JSON 内容；只要两个文件在同一目录即可。
>
> 国内网络若 `raw.githubusercontent.com` 不稳定，可把两个文件放到任意可直链的静态托管（Cloudflare Pages、自建服务器、Gitee 等），保证 `.js` 返回 `Content-Type: text/javascript` 或 `application/javascript`。

### 第 2 步：在 DXPlay 里导入配置

1. 打开 **DXPlay** → **设置**；
2. 找到 **源管理 / 配置导入**（App 内 Import / 订阅管理入口）；
3. 选择 **从 URL 导入**，粘贴上面的 `dxplay.json` 地址；
4. 确认导入后，源列表里会出现一个名为 **DramaExpress** 的源，`searchable=1`（可搜索）。

> 如果导入的是「默认精选配置」而不是本配置，也不会有这个源——必须用本目录的 `dxplay.json`，或把它合并进你自己的配置（见下文）。

### 第 3 步：合并进已有配置（可选）

如果你已经在用官方精选配置，只需在 `sites` 数组里加一项即可，不影响原有源：

```json
{
  "key": "dramaexpress",
  "name": "DramaExpress",
  "type": 3,
  "api": "https://raw.githubusercontent.com/bigbowl1/dxplay-dramaexpress/main/dramaexpress.js",
  "searchable": 1,
  "quickSearch": 0,
  "filterable": 0,
  "changeable": 0
}
```

`key` 必须与插件 `init()` 收到的 `sourceKey` 一致，否则插件会报 `source-key-missing`——这里固定为 `dramaexpress`。

> DXPlay 官方精选配置的导入地址是
> `https://raw.githubusercontent.com/HomologyAgent/dxsrc/master/dxplay.json`，本插件格式与它完全一致（同样 `type: 3`、`catalog@1`），可以照上面的片段合并进去。

---

## 三、使用

- **首页**：进入 DramaExpress 源 → 首页显示 24 部推荐剧 + 31 个分类。
- **分类**：点分类进入剧库，每页 24 部，可翻页（站点有的分类有多页）。
- **搜索**：在搜索框输入英文关键词，例如 `alpha`、`mermaid`、`revenge`、`CEO`。站点只有英文内容，**中文关键词搜不到**。搜索按剧名匹配，例如首页的《The Mermaid's Tear》用 `Mermaid` 可搜到；《Apex Academy》用 `Apex` 可搜到。
- **播放**：点剧集 → 选集 → 播放。地址是播放时实时解析的，偶尔慢 1–3 秒属正常。

### 31 个分类（按站点顺序）

```
Most Watched / Trending Now / New Releases / Romance & Sweet Love
Revenge & Payback / Rise & Comeback / Hidden Identity / Second Chance & Rebirth
Enemies to Lovers / Marriage & Love / CEO & Billionaire / Rich Family & Elite
Strong Women / Family Drama / Modern Drama / Historical & Period
Fantasy & Supernatural / Powerful Hero / Adored & Pampered / Anime
Mafia / Regret & Too Late / Mystery & Suspense / Dark Romance
Divorce & Remarriage / Reunion / Youth & Campus / Pregnancy & Babies
Harem & Polyamory / System / BL & LGBTQ+
```

---

## 四、故障排查

| 现象 | 原因与处理 |
|---|---|
| 导入后源不显示 / 报「脚本加载失败」 | 检查 `.js` 的直链是否能在浏览器打开；确认返回的是纯文本 JS，不是 HTML 登录页 |
| 报 `dramaexpress.source-key-missing` | 配置里的 `key` 不是 `dramaexpress`，改成一致 |
| 报 `dramaexpress.gcm-unavailable` | DXPlay 版本过旧，不支持 `aesGcmDecrypt`，升级 App |
| 报 `runtime.script-failed` / 详情页打不开 | 多为站点本身抖动（首页能开但搜索/系列页超时）。v1.0.3 起请求失败会自动重试 3 次；若仍失败说明站点当时确实不可用，稍后再试即可 |
| 分类/搜索空白、报 `http-403` | 站点 Cloudflare 拦截。插件已带浏览器 UA，若仍被拦，多为出口 IP 被风控，换网络（4G / 非代理）后重试 |
| 报 `json-invalid` | 站点临时返回维护页或验证页，稍后重试 |
| 有剧集列表但点播放报 `no-play-url` | 播放 API 需要 `Referer`，已内置；若仍失败多为该集源站临时无片，换一集试试 |
| 部分剧显示 `No poster`（无封面） | 站点封面分散在 20 多个 CDN。v1.0.2 起，对 9 个白名单 CDN 自动改走站点图片代理（`/_next/image`，由站点服务器取图转发），并还原 URL 里的 `&amp;` 转义；剩余少数域名（如 tiktokcdn、crazymaplestudios、yourwebnovel）站点代理不支持，仍直连——这类封面能否显示取决于你的网络能否访问该域名，**不影响剧集和播放** |
| 播放卡顿 | m3u8 直连官方 CDN，跨境线路质量取决于你的网络；部分剧是 mp4 直链，一般更稳 |
| 改了脚本没生效 | DXPlay 会缓存插件，删掉源重新导入，或等待缓存过期 |

---

## 五、文件清单

```
dramaexpress-dxplay/
├── dramaexpress.js     # 插件本体（catalog@1，单文件，无依赖）
├── dxplay.json         # 最小导入配置（指向上面的 JS）
└── README.md           # 本说明书
```

---

## 六、验证情况

已在 Node 中模拟 DXPlay 宿主，用真实网络请求逐项实测通过：

```
init ✓  home(31分类/24推荐) ✓  category(第1页/第3页) ✓
search ✓  detail(54集/77集两部剧) ✓
play(dramawave m3u8) ✓  play(netshort mp4) ✓
```

---

## 七、与小果影视模块的区别

- 小果影视（guoapp）用的是私有模块 API（`categories/detail/resolveMedia`），本插件不能直接在小果影视里用。
- 两者解析的是**同一个网站**，播放链路相同（AES-GCM 解密 + 直连），只是外壳协议不同。
- 若你两个 App 都用，站点改版时两边都要同步更新。

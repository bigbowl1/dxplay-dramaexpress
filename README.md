# DramaTip 短剧插件 —— DXPlay 使用说明书

一个用于 **DXPlay**（iOS / iPadOS / Apple TV / Mac，App Store 可下载）的短剧站源插件，把 <https://dramatip.net> 的英文短剧接入 DXPlay。

- 站点：https://dramatip.net
- 插件协议：`catalog@1`（DXPlay 官方社区插件格式）
- 插件 ID：`org.dxsrc.jsm.dramatip`
- 版本：1.0.0
- 内容：31 个分类剧库 + 关键词搜索 + 在线播放（m3u8 直连）
- 站点含 `BL & LGBTQ` 分类，可根据需要在 DXPlay 中隐藏该分类；插件本身不额外索取任何权限。

## 为什么用这个（替代 DramaExpress）

DramaExpress 站点近期间歇性抽风（首页能开、内页频繁超时），DXPlay 请求超时比浏览器短，导致经常报 `Request timed out`。**DramaTip 与 DramaExpress 是同一批短剧片源（MyDramaWave 体系），内容库基本相同，但站点稳定得多**——实测各路由均 200 且响应快（0.4–2 秒）。

---

## 一、工作原理

```
分类 / 搜索 / 详情  ──HTTP──> dramatip.net 页面（JSON-LD + <article> 卡片）
播放                ──HTTP──> GET /series/<slug>/episode-N 页面
                              ↓ 从 SSR 数据提取 "enc":"<base64>"（AES-GCM 密文，前12字节 nonce）
                              ↓ 用内置固定密钥解密得到 m3u8 直链
                              ↓ DXPlay 直接播放
```

| 事项 | 说明 |
|---|---|
| 站点防护 | Cloudflare。插件统一带浏览器 UA，**Go/curl 默认 UA 会被 403** |
| 播放地址 | 从分集页面 SSR 数据提取并解密，无需额外鉴权 API，直连可播 |
| 字幕轨 | 解密结果里的 `.srt` 字幕已自动过滤，只保留视频源 |
| 备用源 | `pl.shortdizilab.com` 的 master 列表有 Cloudflare 拦截，已排到备用位 |
| 封面 | 9 个白名单 CDN 走站点图片代理（`/_next/image`），并还原 URL 里的 `&amp;` 转义 |
| 稳定性 | 请求失败自动重试 3 次，缓解站点偶发抖动 |
| 分类 | 站点只有英文内容，按 31 个 genre 分类组织 |

---

## 二、安装

### 第 1 步：插件已托管

插件已放在你的公开仓库 **https://github.com/bigbowl1/dxplay-dramaexpress**（main 分支），可直接使用以下 Raw 链接：

```
配置文件：https://raw.githubusercontent.com/bigbowl1/dxplay-dramaexpress/main/dxplay.json
插件脚本：https://raw.githubusercontent.com/bigbowl1/dxplay-dramaexpress/main/dramatip.js
```

> 注意：换成 DramaTip 后，配置里的 `api` 应指向 `dramatip.js`。如果想同时保留两个源，见下方「同时用两个源」。

### 第 2 步：在 DXPlay 里导入

1. 打开 **DXPlay** → **设置**；
2. 找到 **源管理 / 配置导入**；
3. 选择 **从 URL 导入**，粘贴上面的 `dxplay.json` 地址；
4. 确认后源列表出现 **DramaTip**，`searchable=1`。

### 第 3 步：同时用两个源（可选）

如果想 DramaTip 和 DramaExpress 都保留（哪个能用用哪个），把配置改成：

```json
{
  "name": "DXPlay · Dramas",
  "sites": [
    {
      "key": "dramatip",
      "name": "DramaTip",
      "type": 3,
      "api": "https://raw.githubusercontent.com/bigbowl1/dxplay-dramaexpress/main/dramatip.js",
      "searchable": 1,
      "quickSearch": 0,
      "filterable": 0,
      "changeable": 0
    },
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
  ]
}
```

`key` 必须与各插件 `init()` 收到的 `sourceKey` 一致（`dramatip` / `dramaexpress`），否则报 `source-key-missing`。

---

## 三、使用

- **首页**：进入 DramaTip 源 → 首页显示 24 部推荐剧 + 31 个分类。
- **分类**：点分类进入剧库，每页 24 部，可翻页。
- **搜索**：输入英文关键词，例如 `love`、`mermaid`、`revenge`、`CEO`。站点只有英文内容，**中文关键词搜不到**。
- **播放**：点剧集 → 选集 → 播放。地址播放时实时从分集页解密获取，偶尔慢 1–3 秒属正常。

### 31 个分类

```
Popular / Trending / New Releases / Romance / Revenge / CEO & Billionaire
Rich Family / Enemies to Lovers / Marriage & Love / Second Chance / Hidden Identity
Rise & Comeback / Strong Women / Family Drama / Modern Drama / Historical / Fantasy
Powerful Hero / Dark Romance / Mafia / Mystery & Suspense / Divorce & Remarriage
Reunion / Regret / Youth & Campus / Pregnancy & Babies / Harem & Polyamory
System / Adored / Anime / BL & LGBTQ
```

---

## 四、故障排查

| 现象 | 原因与处理 |
|---|---|
| 报 `runtime.script-failed` / `Request timed out` | 站点抖动。v1.0.0 已带请求重试 3 次；若仍失败说明站点当时确实不可用，稍后再试 |
| 导入后源不显示 / 报「脚本加载失败」 | 检查 `.js` 直链是否能在浏览器打开；确认返回纯文本 JS 而非 HTML 登录页 |
| 报 `dramatip.source-key-missing` | 配置里的 `key` 不是 `dramatip`，改成一致 |
| 报 `dramatip.gcm-unavailable` | DXPlay 版本过旧，不支持 `aesGcmDecrypt`，升级 App |
| 分类/搜索空白、报 `http-403` | 站点 Cloudflare 拦截。插件已带浏览器 UA，若仍被拦多为出口 IP 被风控，换网络（4G / 非代理）重试 |
| 有剧集列表但点播放报 `no-play-url` | 多为该集源站临时无片，换一集试试 |
| 部分剧显示 `No poster` | 少数封面域名（tiktokcdn 等）站点代理不支持且国内连不通，不影响剧集和播放 |
| 改了脚本没生效 | DXPlay 会缓存插件，删掉源重新导入 |

---

## 五、验证情况

已在 Node 中模拟 DXPlay 宿主，用真实网络请求逐项实测通过：

```
init ✓  home(31分类/24推荐) ✓  category(翻页) ✓
search ✓  detail(63集) ✓  play(m3u8 解密) ✓
```

---

## 六、文件清单

```
dramatip-dxplay/
├── dramatip.js     # 插件本体（catalog@1，单文件，无依赖）
├── dxplay.json     # 最小导入配置
└── README.md       # 本说明书
```

/* global dxplay */
// DramaTip 英文短剧 —— DXPlay catalog@1 插件
// 站点：https://dramatip.net
// 播放链路：
//   分集页 SSR 数据里嵌着加密描述符 "enc":"<base64>"（AES-GCM，前12字节 nonce）
//   用内置固定密钥解密得到 m3u8 直链（带 verify 签名，可直接播放）
// 说明：站点用 Cloudflare，Go/curl 默认 UA 会被 403，这里统一带浏览器 UA。

(() => {
  'use strict';

  const BASE = 'https://dramatip.net';
  const UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 '
    + '(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
  const STREAM_KEY_BASE64 = 'QC6Ir2trghxRAyyyWZEOEFR4GgLhnfQ4A19I3QBlQkc=';

  const CATEGORIES = [
    ['popular', 'Popular'],
    ['trending', 'Trending'],
    ['new-releases', 'New Releases'],
    ['romance', 'Romance'],
    ['revenge', 'Revenge'],
    ['ceo-billionaire', 'CEO & Billionaire'],
    ['rich-family', 'Rich Family'],
    ['enemies-to-lovers', 'Enemies to Lovers'],
    ['marriage-love', 'Marriage & Love'],
    ['second-chance', 'Second Chance'],
    ['hidden-identity', 'Hidden Identity'],
    ['rise-comeback', 'Rise & Comeback'],
    ['strong-women', 'Strong Women'],
    ['family-drama', 'Family Drama'],
    ['modern-drama', 'Modern Drama'],
    ['historical', 'Historical'],
    ['fantasy', 'Fantasy'],
    ['powerful-hero', 'Powerful Hero'],
    ['dark-romance', 'Dark Romance'],
    ['mafia', 'Mafia'],
    ['mystery-suspense', 'Mystery & Suspense'],
    ['divorce-remarriage', 'Divorce & Remarriage'],
    ['reunion', 'Reunion'],
    ['regret', 'Regret'],
    ['youth-campus', 'Youth & Campus'],
    ['pregnancy-babies', 'Pregnancy & Babies'],
    ['harem-polyamory', 'Harem & Polyamory'],
    ['system', 'System'],
    ['adored', 'Adored'],
    ['anime', 'Anime'],
    ['bl-lgbtq', 'BL & LGBTQ'],
  ];

  // 站点 Next.js 图片代理（/_next/image）允许的远程域名。
  // 这些域名的封面改由站点服务器取图再转发，可绕开手机到部分 CDN 连不通的问题。
  const IMAGE_PROXY_HOSTS = [
    'static-v10.mydramawave.com',
    'awscover.netshort.com',
    'akamai-static.shorttv.live',
    'cdnts.kalostv.com',
    'assets.stardusttv.cc',
    'moreshort-image.allstarcluster.com',
    's.shortswave.com',
    'acf.goodshort.com',
    'video-cdn3.cdreader.com',
  ];
  const coverUrl = url => {
    const value = text(url).replace(/&amp;/g, '&').replace(/&#x26;/g, '&').replace(/&#38;/g, '&');
    if (!/^https?:\/\//i.test(value)) return '';
    try {
      const host = new URL(value).hostname.toLowerCase();
      if (IMAGE_PROXY_HOSTS.indexOf(host) >= 0) {
        return BASE + '/_next/image?url=' + encodeURIComponent(value) + '&w=640&q=75';
      }
    } catch (_error) { /* 解析失败则原样返回 */ }
    return value;
  };

  let sourceKey = '';

  const text = value => value === undefined || value === null ? '' : String(value);
  const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const normalize = value => text(value).trim().replace(/\s+/g, ' ');
  const htmlText = value => normalize(String(value || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&'));

  const headers = extra => Object.assign({
    'User-Agent': UA,
    'Accept-Language': 'en-US,en;q=0.9',
  }, extra || {});

  // 站点部分路由偶发超时/抖动，失败时自动重试（最多 3 次）
  const requestOnce = async (url, options) => {
    const response = await dxplay.fetch(Object.assign({
      url,
      method: 'GET',
      headers: headers(),
    }, options || {}));
    if (response.status < 200 || response.status >= 300) {
      throw new Error('dramatip.http-' + response.status);
    }
    return text(response.body);
  };
  const request = async (url, options) => {
    let lastError;
    for (let attempt = 0; attempt < 3; attempt++) {
      try { return await requestOnce(url, options); }
      catch (_error) { lastError = _error; }
    }
    throw lastError || new Error('dramatip.request-failed');
  };

  // 从页面内嵌 JSON-LD 里收集 ItemList（分类列表 / 首页推荐）
  const parseItemList = html => {
    const items = [];
    const seen = {};
    const re = /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g;
    let match;
    while ((match = re.exec(html)) !== null) {
      let data;
      try { data = JSON.parse(match[1].trim()); } catch (_error) { continue; }
      const graph = data && Array.isArray(data['@graph']) ? data['@graph'] : [data];
      for (const node of graph) {
        const entity = node && node.mainEntity;
        if (!entity || !Array.isArray(entity.itemListElement)) continue;
        for (const entry of entity.itemListElement) {
          const found = /^https?:\/\/[^/]+\/series\/([\w-]+)$/.exec(text(entry && entry.url));
          if (!found) continue;
          const id = found[1];
          if (seen[id]) continue;
          seen[id] = true;
          items.push({
            id,
            sourceKey,
            name: normalize(entry.name || id),
            ...(/^https?:/.test(text(entry.image)) ? {poster: coverUrl(entry.image) || text(entry.image)} : {}),
          });
        }
      }
    }
    return items;
  };

  // 从 <article> 卡片解析（搜索页用：JSON-LD 无结果）
  const parseArticles = html => {
    const items = [];
    const seen = {};
    const articleRe = /<article\b[^>]*>([\s\S]*?)<\/article>/g;
    let article;
    while ((article = articleRe.exec(html)) !== null) {
      const block = article[1];
      const link = /<a\b[^>]*href="\/series\/([\w-]+)"[^>]*>/.exec(block);
      if (!link) continue;
      const id = link[1];
      if (seen[id]) continue;
      seen[id] = true;
      const tag = link[0];
      const label = /aria-label="([^"]*)"/.exec(tag) || /title="([^"]*)"/.exec(tag)
        || /<img[^>]*\balt="([^"]*)"/.exec(block);
      const img = /<img\b[^>]*?\bsrcSet="([^"]*)"/.exec(block)
        || /<img\b[^>]*?\bsrc="([^"]*)"/.exec(block);
      let poster = '';
      if (img) {
        const first = img[1].split(',')[0].trim().split(/\s+/)[0];
        if (/^https?:/.test(first)) poster = coverUrl(first) || first;
      }
      const name = normalize(label ? label[1].replace(/&#x27;/g, "'").replace(/&amp;/g, '&') : id) || id;
      items.push({id, sourceKey, name, ...(poster ? {poster} : {})});
    }
    return items;
  };

  const maxPage = (html, prefix) => {
    const re = new RegExp(prefix + '/page/(\\d+)', 'g');
    let result = 1;
    let match;
    while ((match = re.exec(html)) !== null) {
      const value = Number(match[1]);
      if (value > result) result = value;
    }
    return result;
  };

  const pageUrl = (categoryId, page) => {
    const safe = /^[\w-]+$/.test(text(categoryId)) ? text(categoryId) : 'popular';
    return BASE + '/category/' + safe + '/page/' + Math.max(1, Number(page) || 1);
  };

  const listResult = (html, prefix, page) => {
    const fromLd = parseItemList(html);
    const items = fromLd.length ? fromLd : parseArticles(html);
    return {
      page,
      pageCount: items.length && maxPage(html, prefix) > page ? page + 1 : page,
      items,
    };
  };

  // 解密 descriptor 的 enc 字段：Base64 密文，前 12 字节是 GCM nonce
  const decryptAddress = enc => {
    const bytes = dxplay.codec.base64Decode(text(enc));
    if (!bytes || bytes.length <= 12) throw new Error('dramatip.enc-invalid');
    return dxplay.crypto.aesGcmDecrypt({
      keyBase64: STREAM_KEY_BASE64,
      nonceBase64: dxplay.codec.base64Encode(bytes.slice(0, 12)),
      base64: dxplay.codec.base64Encode(bytes.slice(12)),
    });
  };

  // 从分集页 SSR 里提取加密播放描述符（兼容 HTML 转义的 \" 引号）
  const extractDescriptors = html => {
    const re = /\\?"enc\\?":\\?"([A-Za-z0-9+/=]{32,})\\?"/g;
    const seen = {};
    const items = [];
    let match;
    while ((match = re.exec(html)) !== null) {
      const enc = match[1];
      if (seen[enc]) continue;
      seen[enc] = true;
      const tail = html.slice(match.index, match.index + 400);
      const type = /\\?"type\\?":\\?"(\w+)\\?"/.exec(tail);
      items.push({enc, type: type ? type[1] : ''});
    }
    return items;
  };

  dxplay.register({
    id: 'org.dxsrc.jsm.dramatip',
    name: 'DramaTip',
    description: 'DramaTip 英文短剧（31 个分类、搜索、m3u8 直连播放）',
    version: '1.0.1',
    protocol: 'catalog@1',

    async init(input) {
      sourceKey = text(input && input.sourceKey).trim();
      if (!sourceKey) throw new Error('dramatip.source-key-missing');
      if (!dxplay.crypto || typeof dxplay.crypto.aesGcmDecrypt !== 'function') {
        throw new Error('dramatip.gcm-unavailable');
      }
      return {ready: true};
    },

    async home() {
      const categories = CATEGORIES.map(([id, name]) => ({id, name}));
      const featured = parseItemList(await request(BASE + '/series'));
      return {categories, featured};
    },

    async category(input) {
      const page = Math.max(1, Number(input && input.page) || 1);
      const categoryId = text(input && input.categoryId).trim() || 'popular';
      if (!CATEGORIES.some(entry => entry[0] === categoryId)) {
        throw new Error('dramatip.category-invalid');
      }
      const html = await request(pageUrl(categoryId, page));
      return listResult(html, '/category/' + categoryId, page);
    },

    async search(input) {
      const page = Math.max(1, Number(input && input.page) || 1);
      const keyword = normalize(input && input.keyword);
      if (!keyword || page > 1) return {page, pageCount: page, items: []};
      const html = await request(BASE + '/search?q=' + encodeURIComponent(keyword));
      return {page, pageCount: page, items: parseArticles(html)};
    },

    async detail(input) {
      const id = text(input && input.id).trim();
      if (!/^[\w-]+$/.test(id)) throw new Error('dramatip.id-invalid');
      const html = await request(BASE + '/series/' + id);

      let name = '';
      let description = '';
      let poster = '';
      const re = /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g;
      let match;
      while ((match = re.exec(html)) !== null) {
        let data;
        try { data = JSON.parse(match[1].trim()); } catch (_error) { continue; }
        const graph = data && Array.isArray(data['@graph']) ? data['@graph'] : [data];
        for (const node of graph) {
          if (!node || node['@type'] !== 'TVSeries') continue;
          name = normalize((node.name || '').replace(/&#x27;/g, "'")) || name;
          description = normalize(node.description || description);
          poster = /^https?:/.test(text(node.image)) ? (coverUrl(node.image) || text(node.image)) : poster;
          break;
        }
      }
      if (!name) {
        const og = /<meta[^>]*property="og:title"[^>]*content="([^"]*)"/.exec(html)
          || /<meta[^>]*content="([^"]*)"[^>]*property="og:title"/.exec(html);
        name = og ? normalize(og[1].replace(/&#x27;/g, "'").replace(/\s*\|\s*DramaTip\s*$/, '')) : id;
      }
      if (!poster) {
        const ogImg = /<meta[^>]*property="og:image"[^>]*content="([^"]*)"/.exec(html)
          || /<meta[^>]*content="([^"]*)"[^>]*property="og:image"/.exec(html);
        if (ogImg && /^https?:/.test(ogImg[1])) poster = coverUrl(ogImg[1]) || ogImg[1];
      }

      const episodes = [];
      const seen = {};
      const epRe = new RegExp('href="/series/' + id + '/episode-(\\d+)"', 'g');
      while ((match = epRe.exec(html)) !== null) {
        const serial = Number(match[1]);
        if (!serial || seen[serial]) continue;
        seen[serial] = true;
        episodes.push({
          id: String(serial),
          name: '第' + serial + '集',
          playId: JSON.stringify({p: id, s: serial}),
        });
      }
      if (!episodes.length) throw new Error('dramatip.no-episodes');
      // 站点 SSR 把“最近观看”卡片放在列表前面，导致第 1 集链接出现在第 7 集之后。
      // 这里按集数重新升序排列，保证 UI 展示 1,2,3...
      episodes.sort((a, b) => Number(a.id) - Number(b.id));

      return {
        id,
        sourceKey,
        name,
        poster,
        description,
        playGroups: [{id: 'dramatip', name: 'DramaTip', episodes}],
      };
    },

    async play(input) {
      let playId;
      try { playId = JSON.parse(text(input && input.playId)); }
      catch (_error) { throw new Error('dramatip.play-id-invalid'); }
      const serial = Number(playId && playId.s);
      const slug = text(playId && playId.p).trim();
      if (!serial || !/^[\w-]+$/.test(slug)) throw new Error('dramatip.play-id-invalid');
      const episodeUrl = BASE + '/series/' + slug + '/episode-' + serial;
      const html = await request(episodeUrl);
      const chain = extractDescriptors(html);
      const urls = [];
      for (const link of chain) {
        if (link.type && link.type !== 'dramawave' && link.type !== 'hls') continue;
        try {
          const address = decryptAddress(link.enc);
          if (/^https?:\/\//i.test(text(address)) && !/\.srt(\?|$)/i.test(address)) {
            // pl.shortdizilab.com 的 master 播放列表有 Cloudflare 拦截，排后面
            if (address.indexOf('pl.shortdizilab.com') === -1) urls.unshift(text(address));
            else urls.push(text(address));
          }
        } catch (_error) { /* 跳过坏链 */ }
      }
      if (!urls.length) throw new Error('dramatip.no-play-url');
      return {
        sourceKey,
        flag: text(input && input.flag),
        episodeId: text(input && input.episodeId),
        rawUrl: urls[0],
        headers: {'User-Agent': UA},
        parse: false,
      };
    },

    async destroy() {
      sourceKey = '';
    },
  });
})();

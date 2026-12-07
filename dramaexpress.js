/* global dxplay */
// DramaExpress 英文短剧 —— DXPlay catalog@1 插件
// 站点：https://dramaexpress.net
// 播放链路：
//   GET /api/episode-source/{bookId}/{serial}?lang=en  (Referer: 分集页)
//     -> descriptor.chain[0].enc  (Base64 AES-GCM：前12字节 nonce)
//     -> AES-GCM 解密得到 m3u8 / mp4 直链，无鉴权可直接播放
// 说明：站点用 Cloudflare，Go 默认 UA 会被 403，这里统一带浏览器 UA。

(() => {
  'use strict';

  const BASE = 'https://dramaexpress.net';
  const UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 '
    + '(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
  const STREAM_KEY_BASE64 = 'QC6Ir2trghxRAyyyWZEOEFR4GgLhnfQ4A19I3QBlQkc=';

  // 站点 Next.js 图片代理（/_next/image）允许的远程域名。
  // 这些域名的封面改由站点服务器取图再转发，可绕开手机到部分 CDN 连不通的问题。
  // 实测 200 image/* 的域名；不在名单内的域名走代理会返回 400，故保持直连。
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
    // 页面里封面 URL 常带 HTML 转义（&amp; 等），先还原，否则带签名的参数会失效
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

  const CATEGORIES = [
    ['popular', 'Most Watched'],
    ['trending', 'Trending Now'],
    ['new-releases', 'New Releases'],
    ['romance', 'Romance & Sweet Love'],
    ['revenge', 'Revenge & Payback'],
    ['rise-comeback', 'Rise & Comeback'],
    ['hidden-identity', 'Hidden Identity'],
    ['second-chance', 'Second Chance & Rebirth'],
    ['enemies-to-lovers', 'Enemies to Lovers'],
    ['marriage-love', 'Marriage & Love'],
    ['ceo-billionaire', 'CEO & Billionaire'],
    ['rich-family', 'Rich Family & Elite'],
    ['strong-women', 'Strong Women'],
    ['family-drama', 'Family Drama'],
    ['modern-drama', 'Modern Drama'],
    ['historical', 'Historical & Period'],
    ['fantasy', 'Fantasy & Supernatural'],
    ['powerful-hero', 'Powerful Hero'],
    ['adored', 'Adored & Pampered'],
    ['anime', 'Anime'],
    ['mafia', 'Mafia'],
    ['regret', 'Regret & Too Late'],
    ['mystery-suspense', 'Mystery & Suspense'],
    ['dark-romance', 'Dark Romance'],
    ['divorce-remarriage', 'Divorce & Remarriage'],
    ['reunion', 'Reunion'],
    ['youth-campus', 'Youth & Campus'],
    ['pregnancy-babies', 'Pregnancy & Babies'],
    ['harem-polyamory', 'Harem & Polyamory'],
    ['system', 'System'],
    ['bl-lgbtq', 'BL & LGBTQ+'],
  ];

  let sourceKey = '';

  const text = value => value === undefined || value === null ? '' : String(value);
  const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const normalize = value => text(value).trim().replace(/\s+/g, ' ');
  const htmlText = value => normalize(String(value || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&'));

  const headers = extra => Object.assign({
    'User-Agent': UA,
    'Accept-Language': 'en-US,en;q=0.9',
  }, extra || {});

  // 站点部分路由偶发超时/抖动，失败时自动重试（最多 3 次），避免直接报 runtime.script-failed
  const requestOnce = async (url, options) => {
    const response = await dxplay.fetch(Object.assign({
      url,
      method: 'GET',
      headers: headers(),
    }, options || {}));
    if (response.status < 200 || response.status >= 300) {
      throw new Error('dramaexpress.http-' + response.status);
    }
    return text(response.body);
  };
  const request = async (url, options) => {
    let lastError;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await requestOnce(url, options);
      } catch (_error) {
        lastError = _error;
      }
    }
    throw lastError || new Error('dramaexpress.request-failed');
  };

  const requestJson = async (url, options) => {
    const body = await request(url, options);
    try { return JSON.parse(body.replace(/^\uFEFF/, '')); }
    catch (_error) { throw new Error('dramaexpress.json-invalid'); }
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

  // 分类页最大页码（页面里有 /category/<slug>/page/N 链接）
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
    const items = parseItemList(html);
    return {
      page,
      pageCount: items.length && maxPage(html, prefix) > page ? page + 1 : page,
      items,
    };
  };

  // 解密 descriptor 的 enc 字段：Base64 密文，前 12 字节是 GCM nonce
  const decryptAddress = enc => {
    const bytes = dxplay.codec.base64Decode(text(enc));
    if (!bytes || bytes.length <= 12) throw new Error('dramaexpress.enc-invalid');
    return dxplay.crypto.aesGcmDecrypt({
      keyBase64: STREAM_KEY_BASE64,
      nonceBase64: dxplay.codec.base64Encode(bytes.slice(0, 12)),
      base64: dxplay.codec.base64Encode(bytes.slice(12)),
    });
  };

  dxplay.register({
    id: 'org.dxsrc.jsm.dramaexpress',
    name: 'DramaExpress',
    description: 'DramaExpress 英文短剧（31 个分类、搜索、m3u8/mp4 直连播放）',
    version: '1.0.3',
    protocol: 'catalog@1',

    async init(input) {
      sourceKey = text(input && input.sourceKey).trim();
      if (!sourceKey) throw new Error('dramaexpress.source-key-missing');
      if (!dxplay.crypto || typeof dxplay.crypto.aesGcmDecrypt !== 'function') {
        throw new Error('dramaexpress.gcm-unavailable');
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
        throw new Error('dramaexpress.category-invalid');
      }
      const html = await request(pageUrl(categoryId, page));
      return listResult(html, '/category/' + categoryId, page);
    },

    async search(input) {
      const page = Math.max(1, Number(input && input.page) || 1);
      const keyword = normalize(input && input.keyword);
      if (!keyword || page > 1) return {page, pageCount: page, items: []};
      // 站点真实搜索参数是 q（不是 query）；query= 会返回默认推荐页，搜什么都是同一批剧
      const html = await request(BASE + '/search?q=' + encodeURIComponent(keyword));
      // 结果为 SSR 卡片：<article ...><a aria-label="标题" href="/series/slug"><img ... srcSet="封面">
      // 必须限定在 <article> 内：页面前部还有大量推荐剧链接，直接抓所有 /series/ 会抓到推荐剧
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
        const label = /aria-label="([^"]*)"/.exec(tag) || /title="([^"]*)"/.exec(tag);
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
      return {page, pageCount: page, items};
    },

    async detail(input) {
      const id = text(input && input.id).trim();
      if (!/^[\w-]+$/.test(id)) throw new Error('dramaexpress.id-invalid');
      const html = await request(BASE + '/series/' + id);

      let name = '';
      let description = '';
      let poster = '';
      let genre = '';
      const re = /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g;
      let match;
      while ((match = re.exec(html)) !== null) {
        let data;
        try { data = JSON.parse(match[1].trim()); } catch (_error) { continue; }
        const graph = data && Array.isArray(data['@graph']) ? data['@graph'] : [data];
        for (const node of graph) {
          if (!node || node['@type'] !== 'TVSeries') continue;
          name = normalize(node.name || name);
          description = normalize(node.description || description);
          poster = /^https?:/.test(text(node.image)) ? (coverUrl(node.image) || text(node.image)) : poster;
          if (Array.isArray(node.genre) && node.genre.length) genre = node.genre.join(' / ');
          break;
        }
      }
      if (!name) {
        const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html);
        name = h1 ? htmlText(h1[1]) : id;
      }

      // RSC 数据里的 bookId 与分集
      const bookMatch = /\\?"bookId\\?":\\?"([\w-]+)\\?"/.exec(html);
      const bookId = bookMatch ? bookMatch[1] : '';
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
          playId: JSON.stringify({b: bookId, s: serial, p: id}),
        });
      }
      if (!episodes.length) throw new Error('dramaexpress.no-episodes');

      return {
        id,
        sourceKey,
        name,
        poster,
        description: description || genre,
        playGroups: [{id: 'dramaexpress', name: 'DramaExpress', episodes}],
      };
    },

    async play(input) {
      let playId;
      try { playId = JSON.parse(text(input && input.playId)); }
      catch (_error) { throw new Error('dramaexpress.play-id-invalid'); }
      const bookId = text(playId && playId.b).trim();
      const serial = Number(playId && playId.s);
      const slug = text(playId && playId.p).trim();
      if (!bookId || !serial || !/^[\w-]+$/.test(slug)) {
        throw new Error('dramaexpress.play-id-invalid');
      }
      const episodeUrl = BASE + '/series/' + slug + '/episode-' + serial;
      const apiUrl = BASE + '/api/episode-source/' + encodeURIComponent(bookId)
        + '/' + serial + '?lang=en';
      const response = await requestJson(apiUrl, {
        headers: headers({
          Referer: episodeUrl,
          Accept: 'application/json, text/plain, */*',
        }),
      });
      const descriptor = object(response && response.descriptor);
      const chain = Array.isArray(descriptor.chain) ? descriptor.chain : [];
      const urls = [];
      for (const link of chain) {
        if (!link || !link.enc) continue;
        try {
          const address = decryptAddress(link.enc);
          if (/^https?:\/\//i.test(text(address))) urls.push(text(address));
        } catch (_error) { /* 跳过坏链，继续尝试下一条 */ }
      }
      if (!urls.length) throw new Error('dramaexpress.no-play-url');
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

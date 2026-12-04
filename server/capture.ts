import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import http from 'node:http';
import https from 'node:https';
import * as cheerio from 'cheerio';
import { AppError } from './schema.js';
export function publicIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0)) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19 || b === 51)) ||
      (a === 203 && b === 0)
    );
  }
  if (isIP(ip) === 6)
    return (
      /^[23][0-9a-f]{3}:/i.test(ip) && !/^2001:(?:0:|db8:|10:|20:)/i.test(ip) && !/^2002:/i.test(ip)
    );
  return false;
}
const dnsCache = new Map<
  string,
  { until: number; addresses: { address: string; family: number }[] }
>();
async function publicAddresses(hostname: string) {
  const cached = dnsCache.get(hostname);
  if (cached && cached.until > Date.now()) return cached.addresses;
  let addresses = await lookup(hostname, { all: true });
  // Some local VPN/TUN clients use the reserved benchmark range as synthetic DNS.
  // Resolve these names through a fixed HTTPS resolver and pin the verified public IP.
  if (
    !isIP(hostname) &&
    addresses.length &&
    addresses.every((a) => /^198\.(?:18|19)\./.test(a.address))
  ) {
    try {
      const response = await fetch(
        `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=A`,
        {
          headers: { accept: 'application/dns-json' },
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!response.ok) throw new Error();
      const result: any = await response.json();
      addresses = (result.Answer || [])
        .filter((a: any) => a.type === 1 && isIP(a.data) === 4)
        .map((a: any) => ({ address: a.data, family: 4 }));
    } catch {
      throw new AppError(422, '本机代理使用虚拟 DNS，公网地址校验失败；可粘贴正文继续');
    }
  }
  if (!addresses.length || addresses.some((a) => !publicIp(a.address)))
    throw new AppError(422, '来源必须是公开网页，不能访问本机或内网地址');
  dnsCache.set(hostname, { until: Date.now() + 60000, addresses });
  return addresses;
}
export async function fetchPublic(
  url: string,
  redirects = 0,
): Promise<{ html: string; url: string }> {
  if (redirects > 4) throw new AppError(422, '网页重定向次数过多');
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw new AppError(400, '网页地址无效');
  }
  if (!['https:', 'http:'].includes(target.protocol) || target.username || target.password)
    throw new AppError(400, '仅支持公开 HTTP/HTTPS 网页');
  const hostname = target.hostname.replace(/^\[|\]$/g, '');
  const addresses = await publicAddresses(hostname);
  const address = addresses[0];
  const response = await new Promise<{
    status: number;
    headers: http.IncomingHttpHeaders;
    buffer: Buffer;
  }>((resolve, reject) => {
    const request = (target.protocol === 'https:' ? https : http).get(
      target,
      {
        headers: {
          'user-agent': 'FragmentBox/1.0 (personal campus reader)',
          accept: 'text/html,text/plain;q=0.9',
          'accept-encoding': 'identity',
        },
        lookup: ((_h: any, _o: any, cb: any) =>
          _o?.all ? cb(null, [address]) : cb(null, address.address, address.family)) as any,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > 2 * 1024 * 1024) {
            res.destroy(new AppError(422, '网页超过 2 MB，请改用粘贴正文'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () =>
          resolve({
            status: res.statusCode || 500,
            headers: res.headers,
            buffer: Buffer.concat(chunks),
          }),
        );
        res.on('error', reject);
      },
    );
    request.setTimeout(12000, () =>
      request.destroy(new AppError(504, '网页获取超时，可以粘贴正文继续')),
    );
    request.on('error', reject);
  });
  if (response.status >= 300 && response.status < 400 && response.headers.location)
    return fetchPublic(new URL(response.headers.location, target).href, redirects + 1);
  if (response.status !== 200)
    throw new AppError(422, `网页返回 ${response.status}，可以粘贴正文继续`);
  if (!/text\/html|text\/plain|application\/xhtml/i.test(response.headers['content-type'] || ''))
    throw new AppError(422, '该地址不是可读取的正文网页');
  const latin = response.buffer.toString('latin1');
  const charset =
    /charset\s*=\s*["']?([\w-]+)/i.exec(response.headers['content-type'] || '')?.[1] ||
    /charset\s*=\s*["']?([\w-]+)/i.exec(latin)?.[1] ||
    'utf-8';
  let html: string;
  try {
    html = new TextDecoder(charset).decode(response.buffer);
  } catch {
    html = response.buffer.toString('utf8');
  }
  if (/\/system\/resource\/code\/auth\//.test(target.pathname))
    throw new AppError(
      422,
      '该来源需要校园网或访问权限；可在可访问的网络中打开原文，或手动粘贴正文',
    );
  return { html, url: target.href };
}
export function cleanArticle(
  html: string,
  url: string,
): { title: string; content: string; url: string; publishedAt: string | null } {
  const $ = cheerio.load(html);
  $(
    'script,style,noscript,iframe,nav,header,footer,input,button,select,textarea,.vsbcontent_img',
  ).remove();
  const title = (
    $('h1').first().text() ||
    $('.poptitle .title').first().text() ||
    $('h3')
      .filter((_, el) => $(el).text().trim().length > 5)
      .first()
      .text() ||
    $('title').text()
  )
    .trim()
    .replace(/[-—]\s*山东大学.*$/, '')
    .slice(0, 300);
  const articleBody = $('.v_news_content,#vsb_content,.vsb_content,.edittext').first();
  const body = articleBody.length
    ? articleBody
    : $('article,.article-content,.news-content,.content')
        .filter((_, el) => $(el).text().trim().length >= 30)
        .first();
  const root = body.length ? body : $('body');
  root.find('br').replaceWith('\n');
  root.find('p,li,h1,h2,h3,h4,div').append('\n');
  const content = root
    .text()
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (/没有访问当前栏目|无权访问|请输入验证码|访问被拒绝/.test(content) || content.length < 30)
    throw new AppError(422, '该网页需要权限或未发现正文，可以粘贴正文继续');
  const published = html.match(
    /(?:发布时间|发布日期|发表时间|日期)[^\d]{0,30}(20\d{2})[-年.](\d{1,2})[-月.](\d{1,2})/,
  );
  return {
    title: title || '未命名通知',
    content: content.slice(0, 200000),
    url,
    publishedAt: published
      ? `${published[1]}-${published[2].padStart(2, '0')}-${published[3].padStart(2, '0')}`
      : null,
  };
}
export function normalizeUrl(raw: string): string {
  const url = new URL(raw);
  url.hash = '';
  for (const key of [...url.searchParams.keys()])
    if (/^(utm_|from$|spm$|share$)/i.test(key)) url.searchParams.delete(key);
  url.searchParams.sort();
  return url.href;
}
export function listArticles(html: string, url: string): { title: string; url: string }[] {
  const $ = cheerio.load(html);
  const pageUrl = new URL(url);
  const seen = new Set<string>();
  const result: { title: string; url: string }[] = [];
  $('a[href]').each((_, el) => {
    const title = $(el).text().trim().replace(/\s+/g, ' ');
    let link: URL;
    try {
      link = new URL($(el).attr('href')!, url);
      // The library opens article details from a same-host URL in the fragment.
      if (pageUrl.hostname === 'library.sdu.edu.cn' && link.hash.startsWith('#https://'))
        link = new URL(link.hash.slice(1));
      link = new URL(normalizeUrl(link.href));
    } catch {
      return;
    }
    if (
      title.length < 7 ||
      !/^https?:$/.test(link.protocol) ||
      !(
        /(?:\/info\/|\/(?:content|nry)\.jsp$)/.test(link.pathname) ||
        (pageUrl.hostname === 'library.sdu.edu.cn' &&
          /^\/article\/view\/id-\d+\.html$/.test(link.pathname))
      ) ||
      link.hostname !== pageUrl.hostname ||
      seen.has(link.href)
    )
      return;
    seen.add(link.href);
    result.push({ title, url: link.href });
  });
  return result.slice(0, 8);
}

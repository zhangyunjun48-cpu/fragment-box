import { fetchPublic, listArticles, cleanArticle } from '../server/capture.js';
import { defaultSources } from '../server/demo.js';
import { mkdirSync, writeFileSync } from 'node:fs';
const results = [];
const failures: { name: string; listUrl: string; error: string }[] = [];
for (const source of defaultSources) {
  try {
    const list = await fetchPublic(source.url),
      links = listArticles(list.html, list.url);
    if (!links.length) throw new Error(source.name + ' 未找到通知列表');
    let verified: any = null;
    for (const link of links.slice(0, 3)) {
      try {
        const page = await fetchPublic(link.url),
          article = cleanArticle(page.html, page.url);
        verified = {
          name: source.name,
          listUrl: source.url,
          articleUrl: article.url,
          title: article.title,
          contentLength: article.content.length,
        };
        break;
      } catch {}
    }
    if (!verified) throw new Error(source.name + ' 前三篇正文不可读');
    results.push(verified);
    console.log(`${source.name}：已验证列表和正文（${verified.contentLength} 字符）`);
  } catch (error) {
    failures.push({ name: source.name, listUrl: source.url, error: (error as Error).message });
    console.error(`${source.name}：${(error as Error).message}`);
  }
}
mkdirSync('.qa', { recursive: true });
writeFileSync(
  '.qa/sources.json',
  JSON.stringify({ at: new Date().toISOString(), results, failures }, null, 2),
);
console.log(JSON.stringify(results, null, 2));
if (failures.length) process.exitCode = 1;

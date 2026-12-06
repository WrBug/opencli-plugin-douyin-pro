/**
 * Douyin user-search — search Douyin accounts by keyword on www.douyin.com.
 *
 * EXPERIMENTAL: DOM extraction from the server-rendered search results page
 * (user tab), following the same approach as the built-in `douyin search`
 * command — the web search XHR requires SPA-computed a_bogus/msToken
 * signatures that bare page-context fetch cannot produce, so we read the
 * rendered DOM instead.
 *
 * Anchor: rendered cards always carry `a[href*="/user/<sec_uid>"]` links
 * (verified live: ~20 links appear within seconds of load). Card classnames
 * churn between builds, so we never pin them — we wait for user links, then
 * walk up from each link to collect nickname / follower text / signature.
 *
 * Prerequisite: the bound Chrome profile must be logged into www.douyin.com.
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { ArgumentError, AuthRequiredError, CommandExecutionError, EmptyResultError } from '@jackwener/opencli/errors';
import { normalizeLimit, SEC_UID_PATTERN } from './_shared/normalize.js';

const RENDER_TIMEOUT_MS = 30000;

// Runs inside the browser via page.evaluate. Walks up from each user link to
// find a text block containing 粉丝 (follower count), parsing fields by shape.
const EXTRACT_USERS_JS = `(() => {
  const seen = new Set();
  const out = [];
  for (const a of document.querySelectorAll('a[href*="/user/"]')) {
    const href = a.getAttribute('href') || '';
    const m = href.match(/\\/user\\/([A-Za-z0-9_-]+)/);
    if (!m || !/^MS4wLjABAAAA/.test(m[1]) || seen.has(m[1])) continue;
    seen.add(m[1]);
    let box = a;
    let text = (a.textContent || '').replace(/\\s+/g, ' ').trim();
    for (let i = 0; i < 5 && box.parentElement; i += 1) {
      box = box.parentElement;
      const t = (box.innerText || '').replace(/\\s+/g, ' ').trim();
      if (t.length > text.length) text = t;
      if (text.includes('粉丝')) break;
    }
    const alt = ((a.querySelector('img') || {}).alt || '').replace(/\\s+/g, ' ').trim();
    let nickname = alt && alt.length <= 30 ? alt : '';
    if (!nickname) {
      // Card link usually wraps the whole card; the nickname is the leading
      // run before 关注抖音号 / 获赞 / 粉丝 markers.
      nickname = text.split('关注抖音号')[0].trim();
      if (!nickname || nickname.length > 30 || /\\d/.test(nickname.slice(-1))) {
        nickname = (text.match(/^([^\\s:：]{1,20}?)(?=(?:[\\d.]+\\s*(?:粉丝|获赞))|关注抖音号|$)/) || [])[1] || text.split(' ')[0];
      }
    }
    nickname = nickname.slice(0, 30);
    const followerMatch = text.match(/([\\d.]+\\s*[万亿]?)\\s*粉丝/);
    let signature = '';
    if (text.includes('粉丝')) signature = text.slice(text.indexOf('粉丝') + 2).trim();
    else if (text !== nickname) signature = text;
    out.push({
      sec_uid: m[1],
      nickname,
      follower_text: followerMatch ? followerMatch[1] : '',
      signature: signature.slice(0, 120),
      url: 'https://www.douyin.com/user/' + m[1],
    });
    if (out.length >= 50) break;
  }
  return out;
})()`;

cli({
    site: 'douyin',
    name: 'user-search',
    access: 'read',
    description: '按关键词搜索抖音用户（实验性：DOM 提取，选择器可能随站点改版失效）',
    domain: 'www.douyin.com',
    strategy: Strategy.COOKIE,
    args: [
        { name: 'keyword', type: 'str', required: true, help: '搜索关键词' },
        { name: 'limit', type: 'int', default: 10, help: '最多返回多少个用户（1-30）' },
    ],
    columns: ['nickname', 'sec_uid', 'follower_text', 'signature', 'url'],
    func: async (page, kwargs) => {
        const keyword = String(kwargs.keyword ?? '').trim();
        if (!keyword) throw new ArgumentError('keyword is required');
        const limit = normalizeLimit(kwargs.limit, { max: 30, def: 10 });
        const url = `https://www.douyin.com/search/${encodeURIComponent(keyword)}?type=user`;
        await page.goto(url);
        const started = Date.now();
        let linkCount = 0;
        while (Date.now() - started < RENDER_TIMEOUT_MS) {
            linkCount = Number(await page.evaluate(`() => {
              let n = 0;
              for (const a of document.querySelectorAll('a[href*="/user/"]')) {
                const m = (a.getAttribute('href') || '').match(/\\/user\\/(MS4wLjABAAAA[A-Za-z0-9_-]+)/);
                if (m) n += 1;
              }
              return n;
            }`));
            if (linkCount > 0) break;
            await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        const bodyText = String(await page.evaluate('() => document.body?.innerText || ""'));
        const extracted = await page.evaluate(EXTRACT_USERS_JS);
        const parsed = [];
        const seen = new Set();
        for (const row of Array.isArray(extracted) ? extracted : []) {
            if (!row?.sec_uid || seen.has(row.sec_uid)) continue;
            seen.add(row.sec_uid);
            parsed.push(row);
            if (parsed.length >= limit) break;
        }
        if (parsed.length === 0) {
            if (linkCount === 0) {
                const hooks = String(await page.evaluate('() => Array.from(new Set(Array.from(document.querySelectorAll("[data-e2e]")).map((e) => e.getAttribute("data-e2e")))).join(" | ")'));
                const sample = bodyText.slice(0, 300).replace(/\s+/g, ' ');
                if (/请登录|扫码登录/.test(bodyText.slice(0, 2000)) && !bodyText.includes('粉丝')) {
                    throw new AuthRequiredError('www.douyin.com', 'The search page shows a login gate; log into www.douyin.com in the bound Chrome profile.');
                }
                throw new EmptyResultError(
                    `No user results rendered for "${keyword}" within ${RENDER_TIMEOUT_MS / 1000}s`,
                    `user links: ${linkCount}; body hooks: [${hooks}] body head: ${sample}`,
                );
            }
            throw new CommandExecutionError(
                `Found ${linkCount} user links but none parsed (site markup may have changed)`,
                `body head: ${bodyText.slice(0, 300).replace(/\s+/g, ' ')}`,
            );
        }
        return parsed;
    },
});

/**
 * Douyin user-search — search Douyin accounts by keyword on www.douyin.com.
 *
 * EXPERIMENTAL: DOM extraction from the server-rendered search results page
 * (user tab), following the same approach as the built-in `douyin search`
 * command — the web search XHR requires SPA-computed a_bogus/msToken
 * signatures that bare page-context fetch cannot produce, so we read the
 * rendered DOM instead. Card classnames churn between builds; we only pin
 * the stable container hook [data-e2e="scroll-list"] and parse rows by shape.
 *
 * Prerequisite: the bound Chrome profile must be logged into www.douyin.com.
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { ArgumentError, AuthRequiredError, CommandExecutionError, EmptyResultError } from '@jackwener/opencli/errors';
import { normalizeLimit } from './_shared/normalize.js';

const RENDER_TIMEOUT_MS = 25000;

// Runs inside the browser via page.evaluate. Parses the user-tab rows the
// same way the built-in search command parses video rows: pin the stable
// container hook, extract by shape (nickname = link text, follower count =
// digit + 粉丝, remainder = signature).
const EXTRACT_USERS_JS = `(() => {
  const list = document.querySelector('[data-e2e="scroll-list"]');
  if (!list) return [];
  const out = [];
  for (const li of list.querySelectorAll('li')) {
    const link = li.querySelector('a[href*="/user/"]');
    if (!link) continue;
    const href = link.getAttribute('href') || '';
    const m = href.match(/\\/user\\/([A-Za-z0-9_-]+)/);
    if (!m) continue;
    const text = (li.textContent || '').replace(/\\s+/g, ' ').trim();
    const nickname = (link.textContent || '').replace(/\\s+/g, ' ').trim() || text.split(' ')[0];
    const followerMatch = text.match(/([\\d.]+\\s*[万亿]?)\\s*粉丝/);
    let signature = '';
    if (text.includes('粉丝')) {
      signature = text.slice(text.indexOf('粉丝') + 2).trim();
    } else if (text !== nickname) {
      signature = text;
    }
    out.push({
      sec_uid: m[1],
      nickname,
      follower_text: followerMatch ? followerMatch[1] : '',
      signature: signature.slice(0, 120),
      url: 'https://www.douyin.com/user/' + m[1],
    });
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
        let rowCount = 0;
        while (Date.now() - started < RENDER_TIMEOUT_MS) {
            rowCount = Number(await page.evaluate(`() => (document.querySelector('[data-e2e="scroll-list"]')?.querySelectorAll('li') || []).length`));
            if (rowCount > 0) break;
            await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        const bodyText = String(await page.evaluate('() => document.body?.innerText || ""'));
        if (/请登录|扫码登录|验证码/.test(bodyText.slice(0, 2000))) {
            throw new AuthRequiredError('www.douyin.com', 'The search page shows a login gate; log into www.douyin.com in the bound Chrome profile.');
        }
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
            const hooks = String(await page.evaluate('() => Array.from(new Set(Array.from(document.querySelectorAll("[data-e2e]")).map((e) => e.getAttribute("data-e2e")))).join(" | ")'));
            const sample = bodyText.slice(0, 300).replace(/\s+/g, ' ');
            if (rowCount === 0) {
                throw new EmptyResultError(
                    `No user results rendered for "${keyword}" within ${RENDER_TIMEOUT_MS / 1000}s`,
                    `body hooks: [${hooks}] body head: ${sample}`,
                );
            }
            throw new CommandExecutionError(
                `Search page rendered ${rowCount} rows but no recognizable user links were found (site markup may have changed)`,
                `body hooks: [${hooks}] body head: ${sample}`,
            );
        }
        return parsed;
    },
});

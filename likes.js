/**
 * Douyin likes — videos the logged-in account liked, via the www web API.
 *
 * EXPERIMENTAL, not yet verified against a live session.
 * Endpoint: GET /aweme/v1/web/aweme/favorite/?sec_user_id&cursor&count&aid=6383
 * (the endpoint behind the 喜欢 tab on www.douyin.com user pages).
 *
 * Notes:
 *  - Requires a www.douyin.com login (run `opencli douyin login` first).
 *  - Douyin hides the likes tab unless the account enabled it in privacy
 *    settings; an empty result with status 0 usually means the list is
 *    private, not that you never liked anything.
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { CommandExecutionError } from '@jackwener/opencli/errors';
import { browserFetch } from './_shared/browser-fetch.js';
import { resolveSelfIdentity } from './_shared/self.js';
import { normalizeAwemeRow, normalizeLimit } from './_shared/normalize.js';

const LIKES_URL = 'https://www.douyin.com/aweme/v1/web/aweme/favorite/';
const MAX_HOPS = 10;

cli({
    site: 'douyin',
    name: 'likes',
    access: 'read',
    description: '查询自己点赞过的作品（实验性：需 www 登录且喜欢列表可见）',
    domain: 'www.douyin.com',
    strategy: Strategy.COOKIE,
    args: [
        { name: 'limit', type: 'int', default: 20, help: '最多返回多少条（1-100）' },
    ],
    columns: ['aweme_id', 'desc', 'author', 'digg_count', 'comment_count', 'create_time'],
    func: async (page, kwargs) => {
        const limit = normalizeLimit(kwargs.limit, { max: 100 });
        // Same-origin context required for the web API fetch.
        await page.goto('https://www.douyin.com/');
        const self = await resolveSelfIdentity(page);
        if (!self.sec_uid) {
            throw new CommandExecutionError('Cannot resolve your sec_uid from the www session; log into www.douyin.com in the bound Chrome profile.');
        }
        const rows = [];
        const seen = new Set();
        let cursor = 0;
        for (let hop = 0; hop < MAX_HOPS; hop += 1) {
            const params = new URLSearchParams({
                sec_user_id: self.sec_uid,
                cursor: String(cursor),
                count: '20',
                aid: '6383',
            });
            const data = await browserFetch(page, 'GET', `${LIKES_URL}?${params.toString()}`, {
                headers: { referer: `https://www.douyin.com/user/self?showLike=1` },
            });
            const batch = data?.aweme_list ?? [];
            for (const raw of batch) {
                const row = normalizeAwemeRow(raw);
                if (!row?.aweme_id || seen.has(row.aweme_id)) continue;
                seen.add(row.aweme_id);
                rows.push(row);
                if (rows.length >= limit) return rows;
            }
            if (!data?.has_more) break;
            const next = Number(data.max_cursor ?? data.cursor);
            if (!Number.isFinite(next) || next === cursor) break;
            cursor = next;
        }
        return rows;
    },
});

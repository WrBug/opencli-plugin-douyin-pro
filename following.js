/**
 * Douyin following — accounts the logged-in user follows, via the www web API.
 *
 * EXPERIMENTAL, not yet verified against a live session.
 * Endpoint: GET /aweme/v1/web/user/following/list/?user_id&offset&count&aid=6383
 * (the endpoint behind the 关注 list on www.douyin.com).
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { browserFetch } from './_shared/browser-fetch.js';
import { resolveSelfIdentity } from './_shared/self.js';
import { normalizeFollowingRow, normalizeLimit } from './_shared/normalize.js';

const FOLLOWING_URL = 'https://www.douyin.com/aweme/v1/web/user/following/list/';
const MAX_HOPS = 10;

cli({
    site: 'douyin',
    name: 'following',
    access: 'read',
    description: '查询自己的关注列表（实验性：端点未真机验证）',
    domain: 'www.douyin.com',
    strategy: Strategy.COOKIE,
    args: [
        { name: 'limit', type: 'int', default: 20, help: '最多返回多少条（1-100）' },
    ],
    columns: ['uid', 'nickname', 'sec_uid', 'follower_count', 'signature'],
    func: async (page, kwargs) => {
        const limit = normalizeLimit(kwargs.limit, { max: 100 });
        // Same-origin context required for the web API fetch.
        await page.goto('https://www.douyin.com/');
        const self = await resolveSelfIdentity(page);
        const rows = [];
        const seen = new Set();
        let offset = 0;
        for (let hop = 0; hop < MAX_HOPS; hop += 1) {
            const params = new URLSearchParams({
                user_id: self.uid,
                offset: String(offset),
                count: '20',
                aid: '6383',
                source: 'channel_pc_watch',
            });
            const data = await browserFetch(page, 'GET', `${FOLLOWING_URL}?${params.toString()}`, {
                headers: { referer: 'https://www.douyin.com/' },
            });
            const batch = data?.followings ?? [];
            for (const raw of batch) {
                const row = normalizeFollowingRow(raw);
                if (!row?.uid || seen.has(row.uid)) continue;
                seen.add(row.uid);
                rows.push(row);
                if (rows.length >= limit) return rows;
            }
            if (!data?.total || offset >= Number(data.total) || batch.length === 0) break;
            offset += batch.length;
        }
        return rows;
    },
});

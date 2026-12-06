/**
 * Douyin comments — list comments of a video via the www.douyin.com web API.
 *
 * Endpoint: GET /aweme/v1/web/comment/list/?aweme_id&cursor&count&aid=6383
 * (the same endpoint family the built-in user-videos command uses through
 * _shared/public-api.js, exposed here with full fields and pagination).
 *
 * Prerequisite: the bound Chrome profile must be logged into www.douyin.com
 * (the comment API answers empty for anonymous sessions).
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { browserFetch } from './_shared/browser-fetch.js';
import { normalizeCommentRow, normalizeLimit, parseAwemeId } from './_shared/normalize.js';

const LIST_URL = 'https://www.douyin.com/aweme/v1/web/comment/list/';
const MAX_HOPS = 10;

cli({
    site: 'douyin',
    name: 'comments',
    access: 'read',
    description: '查询视频评论列表（补齐官方适配器缺失的评论读取）',
    domain: 'www.douyin.com',
    strategy: Strategy.COOKIE,
    args: [
        { name: 'video', type: 'str', required: true, help: '视频 aweme id 或 www.douyin.com/video/<id> 链接' },
        { name: 'limit', type: 'int', default: 20, help: '最多返回多少条评论（1-50，跨页自动收集）' },
    ],
    columns: ['cid', 'text', 'nickname', 'digg_count', 'reply_count', 'create_time', 'ip_label'],
    func: async (page, kwargs) => {
        const awemeId = parseAwemeId(kwargs.video);
        const limit = normalizeLimit(kwargs.limit);
        // Fetch must run from a same-origin page context (see comment-replies).
        // Web API 必须从 creator 稳定页上下文发起：www 页面会劫持 fetch 返回 SPA 壳，
        // 视频页的自我跳转还会导致 evaluate 被脱离。
        await page.goto(`https://creator.douyin.com/`);
        const rows = [];
        const seen = new Set();
        let cursor = 0;
        for (let hop = 0; hop < MAX_HOPS; hop += 1) {
            const params = new URLSearchParams({
                aweme_id: awemeId,
                cursor: String(cursor),
                count: '20',
                aid: '6383',
            });
            const data = await browserFetch(page, 'GET', `${LIST_URL}?${params.toString()}`, {
                headers: { referer: `https://www.douyin.com/video/${awemeId}` },
            });
            const batch = data?.comments ?? [];
            for (const raw of batch) {
                const row = normalizeCommentRow(raw);
                if (!row?.cid || seen.has(row.cid)) continue;
                seen.add(row.cid);
                rows.push(row);
                if (rows.length >= limit) return rows;
            }
            if (!data?.has_more) break;
            const next = Number(data.cursor);
            if (!Number.isFinite(next) || next === cursor) break;
            cursor = next;
        }
        return rows;
    },
});

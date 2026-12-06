/**
 * Douyin comment-replies — list replies to one comment via the www web API.
 *
 * Endpoint: GET /aweme/v1/web/comment/list/reply/?comment_id&aweme_id&cursor&count&aid=6383
 * The reply endpoint is the documented companion of the comment list endpoint
 * but is NOT exercised by the built-in adapter yet, so treat it as
 * experimental until verified against a live session.
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { browserFetch } from './_shared/browser-fetch.js';
import { normalizeCommentRow, normalizeLimit, parseAwemeId, parseCommentId } from './_shared/normalize.js';

const REPLY_URL = 'https://www.douyin.com/aweme/v1/web/comment/list/reply/';
const MAX_HOPS = 10;

cli({
    site: 'douyin',
    name: 'comment-replies',
    access: 'read',
    description: '查询一条评论的回复列表（实验性：端点未真机验证）',
    domain: 'www.douyin.com',
    strategy: Strategy.COOKIE,
    args: [
        { name: 'video', type: 'str', required: true, help: '视频 aweme id 或链接' },
        { name: 'comment-id', type: 'str', required: true, help: '评论 cid（来自 opencli douyin comments 输出）' },
        { name: 'limit', type: 'int', default: 20, help: '最多返回多少条回复（1-50）' },
    ],
    columns: ['cid', 'text', 'nickname', 'digg_count', 'create_time', 'ip_label'],
    func: async (page, kwargs) => {
        const awemeId = parseAwemeId(kwargs.video);
        const commentId = parseCommentId(kwargs['comment-id']);
        const limit = normalizeLimit(kwargs.limit);
        // Fetch must run from a same-origin page context; also survives
        // "Detached while handling command" when no douyin tab is open yet.
        // Web API 必须从 creator 稳定页上下文发起：www 页面会劫持 fetch 返回 SPA 壳，
        // 视频页的自我跳转还会导致 evaluate 被脱离。
        await page.goto(`https://creator.douyin.com/`);
        const rows = [];
        const seen = new Set();
        let cursor = 0;
        for (let hop = 0; hop < MAX_HOPS; hop += 1) {
            const params = new URLSearchParams({
                comment_id: commentId,
                aweme_id: awemeId,
                cursor: String(cursor),
                count: '20',
                aid: '6383',
            });
            const data = await browserFetch(page, 'GET', `${REPLY_URL}?${params.toString()}`, {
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

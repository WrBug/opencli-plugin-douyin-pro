/**
 * Douyin comment-post — publish a comment on a video via the live browser UI.
 *
 * The /aweme/v1/web/comment/create/ write endpoint requires SPA-computed
 * a_bogus signing (same blocker the built-in search command documents), so
 * this drives the real comment box: focus, inject text, click 发布, verify
 * the comment renders in the list. This posts for real on your logged-in
 * account — confirm the exact text with the user before running.
 *
 * Not yet verified against a live session (experimental): selectors follow
 * the tiktok comment adapter's data-e2e conventions and may need adjustment
 * after the first real run.
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { ArgumentError } from '@jackwener/opencli/errors';
import { parseAwemeId } from './_shared/normalize.js';
import { openVideoCommentPanel, postCommentText } from './_shared/comment-ui.js';

const TEXT_MAX = 300;

cli({
    site: 'douyin',
    name: 'comment-post',
    access: 'write',
    description: '在视频下发布一条评论（浏览器 UI 自动化，实验性；真实写入，请先与用户确认文案）',
    domain: 'www.douyin.com',
    strategy: Strategy.COOKIE,
    args: [
        { name: 'video', type: 'str', required: true, help: '视频 aweme id 或 www.douyin.com/video/<id> 链接' },
        { name: 'text', type: 'str', required: true, help: '评论正文（1-300 字）' },
    ],
    columns: ['status'],
    func: async (page, kwargs) => {
        const awemeId = parseAwemeId(kwargs.video);
        const text = String(kwargs.text ?? '').trim();
        if (!text) throw new ArgumentError('comment text is required');
        if (text.length > TEXT_MAX) {
            throw new ArgumentError(`comment text exceeds ${TEXT_MAX} characters (got ${text.length})`);
        }
        await openVideoCommentPanel(page, awemeId);
        await postCommentText(page, text);
        return [{ status: 'posted' }];
    },
});

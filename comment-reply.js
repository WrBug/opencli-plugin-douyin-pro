/**
 * Douyin comment-reply — reply to a specific comment via the live browser UI.
 *
 * The target comment is located by author nickname + a text snippet (the web
 * DOM does not expose numeric cids), its 回复 button is clicked, then the
 * reply text goes through the same input/submit/verify pipeline as
 * comment-post. Matching is by nickname AND snippet so one row can be picked
 * deterministically; both are required.
 *
 * Writes for real on the logged-in account — confirm target and text with
 * the user before running. Not yet verified live (experimental).
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { ArgumentError, CommandExecutionError } from '@jackwener/opencli/errors';
import { parseAwemeId } from './_shared/normalize.js';
import { openVideoCommentPanel, postCommentText, waitFor } from './_shared/comment-ui.js';

const FIND_AND_CLICK_REPLY_JS = (nickname, snippet) => `(() => {
  const items = document.querySelectorAll('[data-e2e="comment-item"]');
  const wanted = [];
  let matched = null;
  for (const item of items) {
    const text = (item.innerText || '').replace(/\\s+/g, ' ');
    const hasNickname = text.includes(${JSON.stringify(nickname)});
    const hasSnippet = text.includes(${JSON.stringify(snippet)});
    if (hasNickname && hasSnippet) { matched = item; break; }
    if (hasNickname) wanted.push(text.slice(0, 60));
  }
  if (!matched) {
    return { status: 'NOT_FOUND', nicknamesSeen: wanted.slice(0, 5) };
  }
  const replyBtn = Array.from(matched.querySelectorAll('button, span, div[role="button"], a'))
    .find((el) => (el.textContent || '').trim() === '回复');
  if (!replyBtn) return { status: 'REPLY_BUTTON_NOT_FOUND' };
  replyBtn.click();
  return { status: 'OK' };
})()`;

cli({
    site: 'douyin',
    name: 'comment-reply',
    access: 'write',
    description: '回复视频下的指定评论（浏览器 UI 自动化，实验性；真实写入，请先与用户确认目标与文案）',
    domain: 'www.douyin.com',
    strategy: Strategy.COOKIE,
    args: [
        { name: 'video', type: 'str', required: true, help: '视频 aweme id 或链接' },
        { name: 'nickname', type: 'str', required: true, help: '目标评论作者昵称' },
        { name: 'snippet', type: 'str', required: true, help: '目标评论正文的唯一片段（用于精确定位）' },
        { name: 'text', type: 'str', required: true, help: '回复正文（1-300 字）' },
    ],
    columns: ['status'],
    func: async (page, kwargs) => {
        const awemeId = parseAwemeId(kwargs.video);
        const nickname = String(kwargs.nickname ?? '').trim();
        const snippet = String(kwargs.snippet ?? '').trim();
        const text = String(kwargs.text ?? '').trim();
        if (!nickname) throw new ArgumentError('nickname is required');
        if (!snippet) throw new ArgumentError('snippet is required');
        if (!text) throw new ArgumentError('reply text is required');
        if (text.length > 300) throw new ArgumentError(`reply text exceeds 300 characters (got ${text.length})`);

        await openVideoCommentPanel(page, awemeId);
        const result = await page.evaluate(FIND_AND_CLICK_REPLY_JS(nickname, snippet));
        if (result?.status === 'NOT_FOUND') {
            throw new CommandExecutionError(
                `No comment by "${nickname}" containing "${snippet}" was found on the page`,
                result.nicknamesSeen?.length ? `Nicknames seen: ${result.nicknamesSeen.join(' | ')}` : 'Check the exact text with `opencli douyin comments` first.',
            );
        }
        if (result?.status === 'REPLY_BUTTON_NOT_FOUND') {
            throw new CommandExecutionError('The matching comment was found but its 回复 button was not (site markup may have changed)');
        }
        if (result?.status !== 'OK') {
            throw new CommandExecutionError(`Unexpected page state while locating the comment: ${JSON.stringify(result ?? null)}`);
        }
        // The reply input re-renders in reply mode; give it a beat.
        const inputReady = await waitFor(page, `Boolean(
          document.querySelector('[data-e2e="comment-input"] [contenteditable="true"]')
          || document.querySelector('[data-e2e="comment-input"] input, [data-e2e="comment-input"] textarea')
        )`, 5000);
        if (!inputReady) {
            throw new CommandExecutionError('Reply input did not appear after clicking 回复');
        }
        await postCommentText(page, text);
        return [{ status: 'replied' }];
    },
});

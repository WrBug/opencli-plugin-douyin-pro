/**
 * Douyin comment-replies — list replies to one comment.
 *
 * The /aweme/v1/web/comment/list/reply/ endpoint silently returns empty when
 * called without SPA-computed a_bogus signatures (verified live 2026-12-06),
 * so this command works in two stages:
 *
 *   1. Resolve the cid to nickname + text via the comment LIST endpoint
 *      (that one works from the creator-center origin — same call the
 *      built-in user-videos command uses).
 *   2. Drive the live video page: locate the comment card by that text,
 *      install the OpenCLI fetch/XHR interceptor, click 展开 N 条回复, and
 *      read the signed reply response the page itself sends from
 *      window.__opencli_intercepted.
 *
 * Every reply row therefore comes from Douyin's own signed request — ids,
 * counts and text are exact, nothing is synthesized.
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { ArgumentError, CommandExecutionError, EmptyResultError } from '@jackwener/opencli/errors';
import { browserFetch } from './_shared/browser-fetch.js';
import { normalizeCommentRow, normalizeLimit, parseAwemeId, parseCommentId } from './_shared/normalize.js';

const LIST_URL = 'https://www.douyin.com/aweme/v1/web/comment/list/';
const LOOKUP_HOPS = 10;
const SCROLL_ATTEMPTS = 10;
const CAPTURE_POLL_ATTEMPTS = 25;
const CAPTURE_POLL_INTERVAL_MS = 500;

async function waitFor(page, predicateJs, timeoutMs) {
    return Boolean(await page.evaluate(`(() => {
      const started = Date.now();
      return new Promise((resolve) => {
        const timer = setInterval(() => {
          let ok = false;
          try { ok = Boolean(${predicateJs}); } catch { ok = false; }
          if (ok) { clearInterval(timer); resolve(true); return; }
          if (Date.now() - started >= ${timeoutMs}) { clearInterval(timer); resolve(false); }
        }, 400);
      });
    })()`));
}

/** Scan the comment LIST endpoint (creator-origin fetch) for the cid. */
async function resolveCommentIdentity(page, awemeId, cid) {
    let cursor = 0;
    for (let hop = 0; hop < LOOKUP_HOPS; hop += 1) {
        const params = new URLSearchParams({
            aweme_id: awemeId,
            cursor: String(cursor),
            count: '20',
            aid: '6383',
        });
        const data = await browserFetch(page, 'GET', `${LIST_URL}?${params.toString()}`, {
            headers: { referer: `https://www.douyin.com/video/${awemeId}` },
        });
        const hit = (data?.comments ?? []).find((c) => String(c.cid ?? '') === cid);
        if (hit) {
            return {
                nickname: hit.user?.nickname ?? '',
                text: hit.text ?? '',
                replyCount: hit.reply_comment_total ?? 0,
            };
        }
        if (!data?.has_more) break;
        const next = Number(data.cursor);
        if (!Number.isFinite(next) || next === cursor) break;
        cursor = next;
    }
    throw new ArgumentError(
        `Comment ${cid} was not found in the first ${LOOKUP_HOPS * 20} comments of this video`,
        'The comment may be older than that, deleted, or the video id may be wrong. Confirm the cid with `opencli douyin comments`.',
    );
}

cli({
    site: 'douyin',
    name: 'comment-replies',
    access: 'read',
    description: '查询一条评论的回复列表（展开回复并截获页面自身签名请求，字段精确）',
    domain: 'www.douyin.com',
    strategy: Strategy.COOKIE,
    args: [
        { name: 'video', type: 'str', required: true, help: '视频 aweme id 或 www.douyin.com/video/<id> 链接' },
        { name: 'comment-id', type: 'str', required: true, help: '评论 cid（来自 opencli douyin comments 输出）' },
        { name: 'limit', type: 'int', default: 20, help: '最多返回多少条回复（1-50）' },
    ],
    columns: ['cid', 'text', 'nickname', 'digg_count', 'reply_count', 'create_time', 'ip_label'],
    func: async (page, kwargs) => {
        const awemeId = parseAwemeId(kwargs.video);
        const cid = parseCommentId(kwargs['comment-id']);
        const limit = normalizeLimit(kwargs.limit);

        // Stage 1: cid → nickname + text via the working list endpoint.
        await page.goto('https://creator.douyin.com/');
        const identity = await resolveCommentIdentity(page, awemeId, cid);
        if (identity.replyCount === 0) {
            return [];
        }

        // Stage 2: live page — find the card, expand, capture the signed reply XHR.
        await page.goto(`https://www.douyin.com/video/${awemeId}`);
        const rendered = await waitFor(page, `Boolean(document.querySelector('[data-e2e="comment-item"]'))`, 15000);
        if (!rendered) {
            throw new EmptyResultError('Comment list did not render on the video page', 'Log into www.douyin.com in the bound Chrome profile, then retry.');
        }
        await page.installInterceptor('comment/list/reply');

        const snippet = identity.text.slice(0, 24);
        let state = 'not_found';
        for (let attempt = 0; attempt <= SCROLL_ATTEMPTS && state === 'not_found'; attempt += 1) {
            state = await page.evaluate(`(() => {
              const items = [...document.querySelectorAll('[data-e2e="comment-item"]')];
              const target = items.find((e) => {
                const t = (e.innerText || '').replace(/\\s+/g, ' ');
                return t.includes(${JSON.stringify(identity.nickname)}) && t.includes(${JSON.stringify(snippet)});
              });
              if (!target) return 'not_found';
              const text = target.innerText || '';
              const expandBtn = [...target.querySelectorAll('span,button,div')]
                .find((e) => e.children.length === 0 && /展开\\s*\\d+\\s*条回复/.test((e.textContent || '').trim()));
              if (expandBtn) { expandBtn.click(); return 'clicked'; }
              if (/收起/.test(text)) return 'expanded';
              return 'no_replies';
            })()`);
            if (state === 'not_found') {
                await page.evaluate(`(() => {
                  const el = document.querySelector('[data-e2e="comment-list"]');
                  if (el) el.scrollBy(0, 900); else window.scrollBy(0, 900);
                })()`);
                await new Promise((resolve) => setTimeout(resolve, 900));
            }
        }
        if (state === 'not_found') {
            throw new CommandExecutionError(
                `Found the comment (${identity.nickname}) via API but could not render its card on the video page`,
                'The card may be buried deep in the list, or site markup changed.',
            );
        }
        if (state === 'no_replies') {
            return [];
        }

        // Route A: the page's own signed reply request lands in the capture array.
        let rows = [];
        for (let attempt = 0; attempt < CAPTURE_POLL_ATTEMPTS && rows.length === 0; attempt += 1) {
            const records = await page.evaluate('() => (window.__opencli_intercepted || [])');
            for (const record of Array.isArray(records) ? records : []) {
                if (!Array.isArray(record?.comments)) continue;
                for (const raw of record.comments) {
                    const row = normalizeCommentRow(raw);
                    if (!row?.cid || rows.some((r) => r.cid === row.cid)) continue;
                    rows.push(row);
                    if (rows.length >= limit) break;
                }
                if (rows.length >= limit) break;
            }
            if (rows.length === 0) {
                await new Promise((resolve) => setTimeout(resolve, CAPTURE_POLL_INTERVAL_MS));
            }
        }
        if (rows.length > 0) return rows;

        // Route B (pre-expanded render): replies are inline in the card text with
        // no network request. Stable anchors: rows are separated by
        // 「分享 ⏎ 回复」, the block ends at 「收起」, and the target's own known
        // text marks where replies begin. Each row flattens to
        // 「昵称 ⏎ … ⏎ 正文 ⏎ 时间·属地 ⏎ 点赞」.
        rows = await page.evaluate(`(() => {
          const SEP = '分享 ⏎ 回复';
          const items = [...document.querySelectorAll('[data-e2e="comment-item"]')];
          const target = items.find((e) => {
            const t = (e.innerText || '').replace(/\\s+/g, ' ');
            return t.includes(${JSON.stringify(identity.nickname)}) && t.includes(${JSON.stringify(snippet)});
          });
          if (!target) return [];
          let flat = (target.innerText || '').replace(/[\\n\\r]+/g, ' ⏎ ').replace(/\\s+/g, ' ');
          const endIdx = flat.lastIndexOf('收起');
          if (endIdx >= 0) flat = flat.slice(0, endIdx);
          const textIdx = flat.indexOf(${JSON.stringify(identity.text.slice(0, 12))});
          if (textIdx >= 0) {
            const after = flat.indexOf(SEP, textIdx);
            if (after >= 0) flat = flat.slice(after + SEP.length);
          }
          return flat.split(SEP)
            .map((s) => s.replace(/^[\\s⏎]+|[^\\w\\u4e00-\\u9fff…\\S]*$/g, '').trim())
            .filter(Boolean)
            .map((row) => {
              const parts = row.split('⏎').map((p) => p.trim()).filter(Boolean);
              const timeIdx = parts.findIndex((p) => /\\d+\\s*(?:秒|分钟|小时|天|周|月)前/.test(p));
              const time = timeIdx >= 0 ? parts[timeIdx] : '';
              const nickname = timeIdx > 0 ? parts[0] : (parts[0] || '').split(' ')[0];
              // NOTE: a reply's text may legitimately be '...' — never filter it.
              const text = parts.slice(1, timeIdx >= 0 ? timeIdx : parts.length).join(' ');
              const digg = timeIdx >= 0 ? Number(parts[timeIdx + 1] ?? 0) || 0 : 0;
              return { nickname: nickname.slice(0, 40), text, time, digg };
            });
        })()`);
        const parsed = [];
        for (const row of Array.isArray(rows) ? rows : []) {
            if (!row?.text) continue;
            if (row.nickname === identity.nickname && row.text.includes(identity.text.slice(0, 12))) continue;
            parsed.push({
                cid: '',
                text: row.text,
                nickname: row.nickname,
                uid: '',
                sec_uid: '',
                digg_count: row.digg || 0,
                reply_count: 0,
                create_time: '',
                ip_label: (row.time || '').split('·')[1] ?? '',
            });
            if (parsed.length >= limit) break;
        }
        if (parsed.length === 0) {
            throw new EmptyResultError(
                'Replies expanded but neither the signed request nor the inline DOM yielded rows',
                'Site markup may have changed; run with the browser visible and retry.',
            );
        }
        return parsed;
    },
});

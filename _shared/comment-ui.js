import { AuthRequiredError, CommandExecutionError } from '@jackwener/opencli/errors';

/**
 * UI-automation helpers for posting comments through the logged-in browser.
 *
 * The /aweme/v1/web/comment/create/ write endpoint requires SPA-computed
 * a_bogus signing (same blocker documented by the built-in search command),
 * so — matching upstream's tiktok comment adapter — we drive the live
 * comment box instead: focus the contenteditable, inject text via
 * execCommand, click 发布, then verify the comment actually rendered.
 *
 * All selectors are pinned to data-e2e hooks where available with text
 * fallbacks; every missing element raises a typed error instead of
 * returning a fake success row.
 */

const RATE_LIMIT_PATTERN = /频繁|稍后再试|太快|请休息|操作过快/;

export const VIDEO_URL_PREFIX = 'https://www.douyin.com/video/';

export async function waitFor(page, predicateJs, timeoutMs) {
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

export function assertNoRateLimit(bodyText) {
    if (RATE_LIMIT_PATTERN.test(String(bodyText ?? ''))) {
        throw new CommandExecutionError('Douyin shows a rate-limit message (posting too fast). Wait a few minutes before retrying.');
    }
}

/** Open the video page and make sure the comment panel is usable. */
export async function openVideoCommentPanel(page, awemeId) {
    await page.goto(`${VIDEO_URL_PREFIX}${awemeId}`);
    const loggedIn = await waitFor(page, `!/请登录|扫码登录/.test((document.body?.innerText || '').slice(0, 1500))`, 4000);
    if (!loggedIn) {
        throw new AuthRequiredError('www.douyin.com', 'The video page shows a login gate; log into www.douyin.com in the bound Chrome profile.');
    }
    // Expand the comment panel when the page renders it collapsed.
    await page.evaluate(`(() => {
      const icon = document.querySelector('[data-e2e="comment-icon"]');
      if (icon) {
        const btn = icon.closest('button') || icon.closest('[role="button"]') || icon;
        btn.click();
      }
    })()`);
    const inputReady = await waitFor(page, `Boolean(
      document.querySelector('[data-e2e="comment-input"] [contenteditable="true"]')
      || document.querySelector('[data-e2e="comment-input"] input, [data-e2e="comment-input"] textarea')
    )`, 10000);
    if (!inputReady) {
        throw new CommandExecutionError(
            'Comment input not found on the video page',
            'The page may still be loading, comments may be disabled for this video, or site markup may have changed.',
        );
    }
}

/**
 * Inject text into the comment input and submit it.
 * Verification: the comment list renders the exact text within the timeout.
 * A timeout does NOT prove server-side rejection — Douyin may have accepted
 * the comment while our verification timed out; the error text says so.
 */
export async function postCommentText(page, text, { verifyTimeoutMs = 10000 } = {}) {
    const beforeBody = String(await page.evaluate('() => (document.querySelector(\'[data-e2e="comment-list"]\')?.innerText || "")'));
    const injected = await page.evaluate(`(() => {
      const input = document.querySelector('[data-e2e="comment-input"] [contenteditable="true"]')
        || document.querySelector('[data-e2e="comment-input"] input, [data-e2e="comment-input"] textarea');
      if (!input) return 'INPUT_NOT_FOUND';
      input.focus();
      if (input.isContentEditable) {
        document.execCommand('insertText', false, ${JSON.stringify(text)});
      } else {
        input.value = ${JSON.stringify(text)};
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      return 'OK';
    })()`);
    if (injected !== 'OK') {
        throw new CommandExecutionError('Comment input disappeared before text could be entered');
    }
    const sendReady = await waitFor(page, `(() => {
      const btn = document.querySelector('[data-e2e="comment-send"]')
        || Array.from(document.querySelectorAll('button')).find((el) => ['发布', '发送'].includes((el.textContent || '').trim()));
      if (!btn) return false;
      const disabled = btn.disabled || btn.getAttribute('aria-disabled') === 'true';
      return !disabled;
    })()`, 5000);
    if (!sendReady) {
        assertNoRateLimit(await page.evaluate('() => document.body?.innerText || ""'));
        throw new CommandExecutionError('The 发布 button never became enabled (text not registered by the input handler or selectors changed)');
    }
    await page.evaluate(`(() => {
      const btn = document.querySelector('[data-e2e="comment-send"]')
        || Array.from(document.querySelectorAll('button')).find((el) => ['发布', '发送'].includes((el.textContent || '').trim()));
      btn.click();
    })()`);
    const appeared = await waitFor(page, `(document.querySelector('[data-e2e="comment-list"]')?.innerText || '').includes(${JSON.stringify(text)})`, verifyTimeoutMs);
    if (!appeared) {
        assertNoRateLimit(await page.evaluate('() => (document.querySelector(\'[data-e2e="comment-list"]\')?.innerText || "")'));
        const changed = (await page.evaluate('() => (document.querySelector(\'[data-e2e="comment-list"]\')?.innerText || "")')) !== beforeBody;
        throw new CommandExecutionError(
            changed
                ? 'The comment list changed but the posted text was not verified within the timeout — the comment may have been accepted; check with `opencli douyin comments` before retrying.'
                : 'No visible change in the comment list after clicking 发布 — the post likely failed (login, rate limit, or selectors changed). Verify with `opencli douyin comments` before retrying.',
        );
    }
}

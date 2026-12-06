import { AuthRequiredError } from '@jackwener/opencli/errors';
import { browserFetch } from './browser-fetch.js';

const WWW_SELF_PROFILE_URL = 'https://www.douyin.com/aweme/v1/web/user/profile/self/?aid=6383';
const CREATOR_USER_INFO_URL = 'https://creator.douyin.com/web/api/media/user/info/?aid=1128';

/**
 * Resolve the logged-in user's identity from the www.douyin.com session.
 *
 * Returns { uid, sec_uid, nickname } — sec_uid is required by the likes
 * endpoint, uid by the following endpoint. Falls back to the creator-center
 * user info (uid + nickname only) when the www profile endpoint refuses,
 * so following-style commands can still work for creator sessions.
 *
 * Throws AuthRequiredError with actionable guidance when neither session
 * is valid — run `opencli douyin login` and log into BOTH www.douyin.com
 * and creator.douyin.com in the bound Chrome profile.
 */
export async function resolveSelfIdentity(page) {
    let wwwError = null;
    try {
        const data = await browserFetch(page, 'GET', WWW_SELF_PROFILE_URL, { headers: { referer: 'https://www.douyin.com/' } });
        const user = data?.user ?? data?.data?.user;
        if (user?.uid) {
            return {
                uid: String(user.uid),
                sec_uid: user.sec_uid ?? '',
                nickname: user.nickname ?? '',
                follower_count: user.follower_count ?? 0,
                source: 'www.douyin.com',
            };
        }
        wwwError = new Error('www self profile returned no user object');
    } catch (error) {
        wwwError = error;
    }
    try {
        const payload = await browserFetch(page, 'GET', CREATOR_USER_INFO_URL);
        const user = payload?.user_info ?? payload?.user;
        if (user?.uid) {
            return {
                uid: String(user.uid),
                sec_uid: '',
                nickname: user.nickname ?? '',
                follower_count: user.follower_count ?? 0,
                source: 'creator.douyin.com',
            };
        }
    } catch {
        // fall through to the combined error below
    }
    throw new AuthRequiredError(
        'douyin',
        `Cannot resolve the logged-in Douyin identity (www: ${wwwError?.message ?? 'unknown'}). Run \`opencli douyin login\`, and make sure the bound Chrome profile is logged into both www.douyin.com and creator.douyin.com.`,
    );
}

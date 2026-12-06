/**
 * Douyin follower-count — follower/like totals for the logged-in account.
 *
 * Grounded in the creator-center user info endpoint the built-in auth
 * command already verifies sessions against (see upstream clis/douyin/auth.js):
 * GET https://creator.douyin.com/web/api/media/user/info/?aid=1128
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { CommandExecutionError } from '@jackwener/opencli/errors';
import { browserFetch } from './_shared/browser-fetch.js';

const CREATOR_USER_INFO_URL = 'https://creator.douyin.com/web/api/media/user/info/?aid=1128';

cli({
    site: 'douyin',
    name: 'follower-count',
    access: 'read',
    description: '查询当前账号粉丝数与获赞总数（创作者中心会话）',
    domain: 'creator.douyin.com',
    strategy: Strategy.COOKIE,
    args: [],
    columns: ['uid', 'nickname', 'follower_count', 'following_count', 'total_favorited'],
    func: async (page) => {
        const payload = await browserFetch(page, 'GET', CREATOR_USER_INFO_URL);
        const user = payload?.user_info ?? payload?.user;
        if (!user) {
            throw new CommandExecutionError('Douyin user info response is missing user_info');
        }
        return [{
            uid: String(user.uid ?? ''),
            nickname: user.nickname ?? '',
            follower_count: user.follower_count ?? 0,
            following_count: user.following_count ?? user.follow_count ?? 0,
            total_favorited: user.total_favorited ?? 0,
        }];
    },
});

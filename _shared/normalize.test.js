import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import {
    parseAwemeId,
    parseCommentId,
    normalizeLimit,
    normalizeCommentRow,
    normalizeAwemeRow,
    normalizeFollowingRow,
    isoFromUnix,
} from './normalize.js';

test('parseAwemeId accepts a raw numeric id', () => {
    assert.equal(parseAwemeId('7311111111111111111'), '7311111111111111111');
});

test('parseAwemeId extracts id from /video/ and /note/ URLs', () => {
    assert.equal(parseAwemeId('https://www.douyin.com/video/7311111111111111111'), '7311111111111111111');
    assert.equal(parseAwemeId('https://www.douyin.com/note/7311111111111111111'), '7311111111111111111');
});

test('parseAwemeId rejects share short links and nicknames', () => {
    assert.throws(() => parseAwemeId('https://v.douyin.com/iAbCdEf/'), /not a Douyin aweme id/);
    assert.throws(() => parseAwemeId('张三的日常'), /not a Douyin aweme id/);
    assert.throws(() => parseAwemeId(''), /required/);
    assert.throws(() => parseAwemeId(undefined), /required/);
});

test('parseCommentId enforces numeric cid shape', () => {
    assert.equal(parseCommentId(' 7234567890123456789 '), '7234567890123456789');
    assert.throws(() => parseCommentId('abc'), /not a Douyin comment id/);
});

test('normalizeLimit defaults and bounds', () => {
    assert.equal(normalizeLimit(undefined), 20);
    assert.equal(normalizeLimit(''), 20);
    assert.equal(normalizeLimit('5'), 5);
    assert.equal(normalizeLimit('35', { max: 100 }), 35);
    assert.throws(() => normalizeLimit('35', { max: 30 }), /between 1 and 30/);
    assert.throws(() => normalizeLimit('0'), /between 1 and 50/);
    assert.throws(() => normalizeLimit('51'), /between 1 and 50/);
    assert.throws(() => normalizeLimit('2.5'), /integer/);
    assert.throws(() => normalizeLimit('abc'), /integer/);
});

test('isoFromUnix converts seconds to ISO and tolerates junk', () => {
    assert.equal(isoFromUnix(1700000000), new Date(1700000000 * 1000).toISOString());
    assert.equal(isoFromUnix(0), '');
    assert.equal(isoFromUnix('not-a-number'), '');
});

test('normalizeCommentRow maps the web comment payload', () => {
    const row = normalizeCommentRow({
        cid: '7234567890123456789',
        text: '太顶了',
        digg_count: 42,
        reply_comment_total: 3,
        create_time: 1700000000,
        ip_label: '浙江',
        user: { uid: '111', sec_uid: 'MS4wLjABAAAAxxxxxxxxxxxxxxxxxx', nickname: '小明' },
    });
    assert.deepEqual(row, {
        cid: '7234567890123456789',
        text: '太顶了',
        nickname: '小明',
        uid: '111',
        sec_uid: 'MS4wLjABAAAAxxxxxxxxxxxxxxxxxx',
        digg_count: 42,
        reply_count: 3,
        create_time: new Date(1700000000 * 1000).toISOString(),
        ip_label: '浙江',
    });
});

test('normalizeCommentRow returns null on junk and fills defaults', () => {
    assert.equal(normalizeCommentRow(null), null);
    assert.equal(normalizeCommentRow('x'), null);
    const row = normalizeCommentRow({});
    assert.equal(row.digg_count, 0);
    assert.equal(row.reply_count, 0);
    assert.equal(row.create_time, '');
});

test('normalizeAwemeRow maps statistics sub-object', () => {
    const row = normalizeAwemeRow({
        aweme_id: '7311111111111111111',
        desc: '春游 vlog #春游',
        author: { nickname: '阿花' },
        create_time: 1700000000,
        duration: 21000,
        statistics: { digg_count: 1, comment_count: 2, play_count: 3, share_count: 4, collect_count: 5 },
    });
    assert.equal(row.author, '阿花');
    assert.equal(row.comment_count, 2);
    assert.equal(row.collect_count, 5);
    assert.equal(normalizeAwemeRow(undefined), null);
});

test('normalizeFollowingRow maps nested user fields', () => {
    const row = normalizeFollowingRow({ user: { uid: '9', sec_uid: 'MS4wLjABAAAAy', nickname: '老李', signature: '记录生活', follower_count: 10 } });
    assert.equal(row.nickname, '老李');
    assert.equal(row.follower_count, 10);
    assert.equal(normalizeFollowingRow(null), null);
});

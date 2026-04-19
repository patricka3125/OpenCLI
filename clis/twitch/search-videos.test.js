import { describe, expect, it } from 'vitest';
import { TWITCH_SEARCH_HARD_CAP, normalizeRow } from './search-videos.js';

describe('twitch search-videos', () => {
    it('exposes the hard cap constant', () => {
        expect(TWITCH_SEARCH_HARD_CAP).toBe(15);
    });

    describe('normalizeRow', () => {
        it('maps every field from a fully-populated raw row', () => {
            const raw = {
                videoId: '2750388619',
                channelLogin: 'repaz',
                channelName: 'Repaz',
                title: 'French Challenge',
                duration: '6:08:24',
                category: 'ELDEN RING',
                views: '24.6K views',
                published: 'Yesterday',
                url: 'https://www.twitch.tv/repaz/video/2750388619',
            };
            expect(normalizeRow(raw, 1)).toEqual({
                rank: 1,
                title: 'French Challenge',
                channel: 'Repaz',
                category: 'ELDEN RING',
                duration: '6:08:24',
                views: '24.6K views',
                published: 'Yesterday',
                url: 'https://www.twitch.tv/repaz/video/2750388619',
            });
        });

        it('falls back to channelLogin when channelName is missing', () => {
            const raw = {
                channelLogin: 'some_streamer',
                title: 't',
                duration: '1:00',
                url: 'https://www.twitch.tv/some_streamer/video/1',
            };
            expect(normalizeRow(raw, 2).channel).toBe('some_streamer');
        });

        it('defaults every missing field to an empty string', () => {
            expect(normalizeRow({}, 7)).toEqual({
                rank: 7,
                title: '',
                channel: '',
                category: '',
                duration: '',
                views: '',
                published: '',
                url: '',
            });
        });

        it('honors the provided rank verbatim', () => {
            const raw = { title: 't' };
            expect(normalizeRow(raw, 1).rank).toBe(1);
            expect(normalizeRow(raw, 15).rank).toBe(15);
        });
    });
});

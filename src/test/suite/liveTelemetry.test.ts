import * as assert from 'assert';
import { parseAccountRateLimitsResult } from '../../liveTelemetry';

suite('liveTelemetry - parseAccountRateLimitsResult()', () => {
    test('parses the documented Codex rate-limit bucket', () => {
        const result = parseAccountRateLimitsResult({
            rateLimitsByLimitId: {
                codex: {
                    primary: {
                        usedPercent: 25,
                        windowDurationMins: 300,
                        resetsAt: 1_800_000_000,
                    },
                    secondary: {
                        usedPercent: 42,
                        windowDurationMins: 10_080,
                        resetsAt: 1_800_086_400,
                    },
                },
            },
        });

        assert.strictEqual(result?.primary?.usedPercent, 25);
        assert.strictEqual(result?.primary?.windowMinutes, 300);
        assert.strictEqual(result?.primary?.resetsAt?.getTime(), 1_800_000_000_000);
        assert.strictEqual(result?.secondary?.usedPercent, 42);
        assert.strictEqual(result?.secondary?.windowMinutes, 10_080);
    });

    test('supports the backward-compatible single-bucket response', () => {
        const result = parseAccountRateLimitsResult({
            rateLimits: {
                primary: { usedPercent: 17, windowDurationMins: 60 },
                secondary: null,
            },
        });

        assert.strictEqual(result?.primary?.usedPercent, 17);
        assert.strictEqual(result?.primary?.windowMinutes, 60);
        assert.strictEqual(result?.secondary, undefined);
    });

    test('rejects malformed responses and invalid window values', () => {
        assert.strictEqual(parseAccountRateLimitsResult(null), undefined);
        assert.strictEqual(parseAccountRateLimitsResult({}), undefined);
        assert.deepStrictEqual(parseAccountRateLimitsResult({
            rateLimits: {
                primary: { usedPercent: 101, windowDurationMins: -1 },
            },
        }), { primary: undefined, secondary: undefined });
    });
});

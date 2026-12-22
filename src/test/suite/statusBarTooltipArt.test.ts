import * as assert from 'assert';
import {
    buildTooltipDashboardDataUri,
    describeTooltipTokenUsage,
    formatDurationLabel,
} from '../../statusBarTooltipArt';
import { UsageSummary } from '../../usageCalculator';

function summary(overrides: Partial<UsageSummary>): UsageSummary {
    return {
        isEstimated: false,
        codexPath: '/fake/.codex',
        sessionCount: 4,
        modelNames: [],
        parseErrors: [],
        rateLimits: {},
        ...overrides,
    };
}

function decodeDataUri(uri: string): string {
    assert.ok(uri.startsWith('data:image/svg+xml,'));
    return decodeURIComponent(uri.slice('data:image/svg+xml,'.length));
}

suite('statusBarTooltipArt - buildTooltipDashboardDataUri()', () => {
    test('renders Primary and Secondary using their reported identities and durations', () => {
        const now = Date.now();
        const svg = decodeDataUri(buildTooltipDashboardDataUri(summary({
            rateLimits: {
                primary: { usedPercent: 29, windowMinutes: 10_080, resetsAt: new Date(now + (2 * 24 + 23) * 3_600_000) },
                secondary: { usedPercent: 78, windowMinutes: 300, resetsAt: new Date(now + 28 * 60_000) },
            },
            lastActivity: new Date(now - 5 * 60_000),
        }), {
            warningThresholdPercent: 70,
            dangerThresholdPercent: 90,
        }));

        assert.ok(svg.includes('>Primary<'));
        assert.ok(svg.includes('>Secondary<'));
        assert.ok(svg.includes('Weekly limit'));
        assert.ok(svg.includes('5-hour limit'));
        assert.ok(svg.includes('29% used'));
        assert.ok(svg.includes('78% used'));
        assert.ok(svg.includes('Resets in 2 d 23 h'));
        assert.ok(svg.includes('Resets in 28 min'));
        assert.ok(svg.includes('Warning'));
    });

    test('renders Primary-only weekly data as Primary', () => {
        const svg = decodeDataUri(buildTooltipDashboardDataUri(summary({
            rateLimits: { primary: { usedPercent: 88, windowMinutes: 10_080 } },
        }), {
            warningThresholdPercent: 70,
            dangerThresholdPercent: 90,
        }));

        assert.ok(svg.includes('>Primary<'));
        assert.ok(!svg.includes('>Secondary<'));
        assert.ok(svg.includes('Weekly limit'));
        assert.ok(svg.includes('88% used'));
    });

    test('omits unavailable Secondary and honours the Secondary display setting', () => {
        const onlyPrimary = decodeDataUri(buildTooltipDashboardDataUri(summary({
            rateLimits: { primary: { usedPercent: 20 }, secondary: undefined },
        }), { warningThresholdPercent: 70, dangerThresholdPercent: 90 }));
        assert.ok(onlyPrimary.includes('>Primary<'));
        assert.ok(!onlyPrimary.includes('>Secondary<'));

        const hiddenSecondary = decodeDataUri(buildTooltipDashboardDataUri(summary({
            rateLimits: { primary: { usedPercent: 20 }, secondary: { usedPercent: 95 } },
        }), {
            warningThresholdPercent: 70,
            dangerThresholdPercent: 90,
            showSecondaryUsage: false,
        }));
        assert.ok(hiddenSecondary.includes('>Primary<'));
        assert.ok(!hiddenSecondary.includes('>Secondary<'));
        assert.ok(hiddenSecondary.includes('>Normal<'));
    });

    test('renders a duration-only rate limit without inventing usage', () => {
        const svg = decodeDataUri(buildTooltipDashboardDataUri(summary({
            rateLimits: { primary: { windowMinutes: 90 } },
        }), { warningThresholdPercent: 70, dangerThresholdPercent: 90 }));

        assert.ok(svg.includes('Usage not reported'));
        assert.ok(svg.includes('90-minute limit'));
        assert.ok(svg.includes('>Unavailable<'));
    });

    test('renders a compact unavailable state without limits', () => {
        const svg = decodeDataUri(buildTooltipDashboardDataUri(summary({
            fiveHourTokens: 12_000,
            sevenDayTokens: 48_000,
        }), { warningThresholdPercent: 70, dangerThresholdPercent: 90 }));

        assert.ok(svg.includes('Rate-limit data not found'));
        assert.ok(svg.includes('No token counts found in the last 5 hours'));
        assert.ok(!svg.includes('fill="#80baff"'));
        assert.ok(!svg.includes('>Primary<'));
        assert.ok(!svg.includes('>Secondary<'));
    });

    test('renders the estimated token total, time axis and scaled bars without rate limits', () => {
        const usage = summary({ fiveHourTokenBuckets: [800, ...Array(18).fill(0), 400] });
        const svg = decodeDataUri(buildTooltipDashboardDataUri(usage, {
            warningThresholdPercent: 70,
            dangerThresholdPercent: 90,
        }));
        assert.ok(svg.includes('~1.2k tokens'));
        assert.ok(svg.includes('15 min per bar'));
        assert.ok(svg.includes('5 h ago'));
        assert.ok(svg.includes('>Now<'));
        assert.deepStrictEqual(
            Array.from(svg.matchAll(/height="([^"]+)" rx="2" fill="#80baff"/g), bar => bar[1]),
            ['57.00', '28.50']
        );
        assert.ok(describeTooltipTokenUsage(usage).includes('Peak ~800 tokens per 15 minutes'));
    });

    test('shows recorded zero without drawing a bar or dividing by zero', () => {
        const svg = decodeDataUri(buildTooltipDashboardDataUri(summary({
            fiveHourTokenBuckets: Array(20).fill(0),
        }), { warningThresholdPercent: 70, dangerThresholdPercent: 90 }));
        assert.ok(svg.includes('~0 tokens'));
        assert.ok(!svg.includes('fill="#80baff"'));
        assert.ok(!svg.includes('NaN'));
    });

    test('discloses live account metadata without implying a model request', () => {
        const svg = decodeDataUri(buildTooltipDashboardDataUri(summary({
            liveTelemetryEnabled: true,
            rateLimitSource: 'live',
        }), { warningThresholdPercent: 70, dangerThresholdPercent: 90 }));

        assert.ok(svg.includes('Live account metadata'));
        assert.ok(svg.includes('No model requests'));
        assert.ok(!svg.includes('Local only'));
    });

    test('makes a failed live read explicit when local data is shown', () => {
        const svg = decodeDataUri(buildTooltipDashboardDataUri(summary({
            rateLimits: { primary: { usedPercent: 12 } },
            rateLimitSource: 'local',
            liveTelemetryEnabled: true,
            liveTelemetryError: 'unavailable',
        }), { warningThresholdPercent: 70, dangerThresholdPercent: 90 }));

        assert.ok(svg.includes('Live read unavailable'));
        assert.ok(svg.includes('Showing local data'));
    });

    test('shows local token pace and comparison period', () => {
        const svg = decodeDataUri(buildTooltipDashboardDataUri(summary({
            activityRate: {
                unit: 'tokens',
                windowMinutes: 15,
                currentPerMinute: 8_200,
                previousPerMinute: 7_000,
            },
        }), { warningThresholdPercent: 70, dangerThresholdPercent: 90 }));

        assert.ok(svg.includes('Pace 8.2k tokens/min'));
        assert.ok(svg.includes('+17% vs previous 15 min'));
    });
});

suite('statusBarTooltipArt - formatDurationLabel()', () => {
    test('uses friendly and generic duration labels', () => {
        assert.strictEqual(formatDurationLabel(300), '5-hour limit');
        assert.strictEqual(formatDurationLabel(10_080), 'Weekly limit');
        assert.strictEqual(formatDurationLabel(90), '90-minute limit');
        assert.strictEqual(formatDurationLabel(undefined), 'Duration not reported');
    });
});

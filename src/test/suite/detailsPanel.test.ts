import * as assert from 'assert';
import { buildDetailsHtml } from '../../detailsPanel';
import { UsageSummary } from '../../usageCalculator';

function summary(overrides: Partial<UsageSummary>): UsageSummary {
    return {
        isEstimated: false,
        codexPath: '/fake/.codex',
        sessionCount: 4,
        modelNames: ['gpt-5'],
        parseErrors: [],
        rateLimits: {},
        ...overrides,
    };
}

function occurrences(value: string, search: string): number {
    return value.split(search).length - 1;
}

suite('detailsPanel - buildDetailsHtml()', () => {
    test('renders Primary-only weekly data as Primary and omits Secondary', () => {
        const html = buildDetailsHtml(summary({
            rateLimits: { primary: { usedPercent: 37, windowMinutes: 10_080 } },
        }));

        assert.strictEqual(occurrences(html, 'metric-label">Primary'), 1);
        assert.strictEqual(occurrences(html, 'metric-label">Secondary'), 0);
        assert.ok(html.includes('37% <span>used</span>'));
        assert.ok(html.includes('Weekly limit'));
        assert.ok(html.includes('Local rate-limit data'));
    });

    test('renders both reported limits with their own durations', () => {
        const html = buildDetailsHtml(summary({
            rateLimits: {
                primary: { usedPercent: 18, windowMinutes: 300 },
                secondary: { usedPercent: 42, windowMinutes: 10_080 },
            },
        }));

        assert.strictEqual(occurrences(html, 'metric-label">Primary'), 1);
        assert.strictEqual(occurrences(html, 'metric-label">Secondary'), 1);
        assert.ok(html.includes('5-hour limit'));
        assert.ok(html.includes('Weekly limit'));
    });

    test('labels live rate limits and discloses the account metadata request', () => {
        const observedAt = new Date();
        const html = buildDetailsHtml(summary({
            rateLimits: { primary: { usedPercent: 18, windowMinutes: 300 } },
            rateLimitSource: 'live',
            rateLimitsObservedAt: observedAt,
            liveTelemetryEnabled: true,
        }));

        assert.ok(html.includes('Live account rate limits'));
        assert.ok(html.includes('No model turn was started'));
        assert.ok(html.includes('Live account metadata enabled'));
        assert.ok(html.includes('Rate limits observed'));
        assert.ok(html.includes(observedAt.toLocaleString()));
        assert.ok(!html.includes('No network calls'));
    });

    test('explains a successful live read with no reported limit windows', () => {
        const html = buildDetailsHtml(summary({
            fiveHourTokens: 1_200,
            rateLimitSource: 'live',
            liveTelemetryEnabled: true,
        }));

        assert.ok(html.includes('live account read completed'));
        assert.ok(html.includes('returned no rate-limit windows'));
    });

    test('labels fallback values as local activity rather than Primary or Secondary', () => {
        const html = buildDetailsHtml(summary({
            fiveHourTokens: 6_900_000,
            sevenDayTokens: 20_000_000,
        }));

        assert.ok(html.includes('metric-label">5-hour local activity'));
        assert.ok(html.includes('metric-label">7-day local activity'));
        assert.ok(!html.includes('metric-label">Primary'));
        assert.ok(html.includes('6.9M <span>tokens</span>'));
    });

    test('shows local activity pace and its change', () => {
        const html = buildDetailsHtml(summary({
            activityRate: {
                unit: 'tokens',
                windowMinutes: 15,
                currentPerMinute: 8_200,
                previousPerMinute: 7_000,
            },
        }));

        assert.ok(html.includes('Local activity pace (15 min)'));
        assert.ok(html.includes('8.2k tokens/min'));
        assert.ok(html.includes('+17% vs previous 15 min'));
    });

    test('escapes privacy-safe dynamic metadata', () => {
        const html = buildDetailsHtml(summary({
            codexPath: '/fake/<codex>&"sessions"',
            modelNames: ['model<&>'],
        }));

        assert.ok(html.includes('/fake/&lt;codex&gt;&amp;&quot;sessions&quot;'));
        assert.ok(html.includes('model&lt;&amp;&gt;'));
        assert.ok(!html.includes('/fake/<codex>&"sessions"'));
    });
});

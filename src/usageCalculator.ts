import { RateLimitWindow, RateLimits, RawEvent } from './codexReader';

export interface ActivitySummary {
    fiveHourTokens?: number;
    fiveHourMessages?: number;
    sevenDayTokens?: number;
    sevenDayMessages?: number;
}

export interface ActivityRate {
    unit: 'tokens' | 'messages';
    windowMinutes: number;
    currentPerMinute: number;
    previousPerMinute: number;
}

export interface UsageSummary extends ActivitySummary {
    /** true when no token counts were found — numbers are message-count estimates */
    isEstimated: boolean;
    lastActivity?: Date;
    codexPath: string;
    sessionCount: number;
    modelNames: string[];
    parseErrors: string[];
    /** Most-recent fresh rate-limit windows reported directly by Codex. */
    rateLimits: RateLimits;
    /** Indicates whether displayed rate limits came from local files or a live account read. */
    rateLimitSource?: 'local' | 'live';
    rateLimitsObservedAt?: Date;
    liveTelemetryEnabled?: boolean;
    liveTelemetryError?: string;
    /** Local activity pace over the latest interval and the preceding interval. */
    activityRate?: ActivityRate;
    /** Local token totals in 15-minute buckets, oldest first, ending at refresh time. */
    fiveHourTokenBuckets?: number[];
}

const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
export const TOKEN_BUCKET_MINUTES = 15;
const ACTIVITY_RATE_WINDOW_MINUTES = 15;
const ACTIVITY_RATE_WINDOW_MS = ACTIVITY_RATE_WINDOW_MINUTES * 60_000;
const TOKEN_BUCKET_MS = TOKEN_BUCKET_MINUTES * 60_000;
const TOKEN_BUCKET_COUNT = FIVE_HOURS_MS / TOKEN_BUCKET_MS;
const UNKNOWN_RATE_LIMIT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function calculate(
    events: RawEvent[],
    codexPath: string,
    parseErrors: string[],
    now = Date.now()
): UsageSummary {
    if (events.length === 0) {
        return {
            isEstimated: true,
            codexPath,
            sessionCount: 0,
            modelNames: [],
            parseErrors,
            rateLimits: {},
        };
    }

    const fiveHourCutoff = now - FIVE_HOURS_MS;
    const sevenDayCutoff = now - SEVEN_DAYS_MS;
    const activityRateCutoff = now - ACTIVITY_RATE_WINDOW_MS;
    const previousActivityRateCutoff = activityRateCutoff - ACTIVITY_RATE_WINDOW_MS;

    let fiveHourInputTokens = 0;
    let fiveHourOutputTokens = 0;
    let fiveHourMessages = 0;
    let sevenDayInputTokens = 0;
    let sevenDayOutputTokens = 0;
    let sevenDayMessages = 0;
    let currentRateTokens = 0;
    let previousRateTokens = 0;
    let currentRateMessages = 0;
    let previousRateMessages = 0;
    let hasTokens = false;
    let hasRecentTokens = false;
    const fiveHourTokenBuckets = new Array<number>(TOKEN_BUCKET_COUNT).fill(0);
    let lastActivity: Date | undefined;
    const sessionIds = new Set<string>();
    const modelSet = new Set<string>();
    let latestPrimaryRateLimitTs = -Infinity;
    let latestSecondaryRateLimitTs = -Infinity;
    let latestPrimaryRateLimit: RateLimitWindow | undefined;
    let latestSecondaryRateLimit: RateLimitWindow | undefined;
    let latestPrimaryRateLimitObservation: Date | undefined;
    let latestSecondaryRateLimitObservation: Date | undefined;

    for (const event of events) {
        const eventMs = event.timestamp.getTime();

        // Track last activity across all events
        if (!lastActivity || eventMs > lastActivity.getTime()) {
            lastActivity = event.timestamp;
        }

        if (event.model) {
            modelSet.add(event.model);
        }

        const hasEventTokens = event.inputTokens !== undefined || event.outputTokens !== undefined;
        if (hasEventTokens) {
            hasTokens = true;
        }

        const eventTokens = (event.inputTokens ?? 0) + (event.outputTokens ?? 0);
        const eventMessages = event.messageCount ?? 0;
        if (eventMs >= activityRateCutoff) {
            currentRateTokens += eventTokens;
            currentRateMessages += eventMessages;
        } else if (eventMs >= previousActivityRateCutoff) {
            previousRateTokens += eventTokens;
            previousRateMessages += eventMessages;
        }

        // A rate_limits object is an authoritative snapshot. Its slots are updated
        // independently, and an omitted/null slot clears an older value for that slot.
        if (event.rateLimits !== undefined) {
            if (eventMs >= latestPrimaryRateLimitTs) {
                latestPrimaryRateLimitTs = eventMs;
                latestPrimaryRateLimit = isRateLimitFresh(event.rateLimits.primary, eventMs, now)
                    ? event.rateLimits.primary
                    : undefined;
                latestPrimaryRateLimitObservation = latestPrimaryRateLimit === undefined
                    ? undefined
                    : event.timestamp;
            }
            if (eventMs >= latestSecondaryRateLimitTs) {
                latestSecondaryRateLimitTs = eventMs;
                latestSecondaryRateLimit = isRateLimitFresh(event.rateLimits.secondary, eventMs, now)
                    ? event.rateLimits.secondary
                    : undefined;
                latestSecondaryRateLimitObservation = latestSecondaryRateLimit === undefined
                    ? undefined
                    : event.timestamp;
            }
        }

        // 7-day window (session count is also scoped to this window)
        if (eventMs >= sevenDayCutoff) {
            sessionIds.add(event.sessionId);
            sevenDayInputTokens += event.inputTokens ?? 0;
            sevenDayOutputTokens += event.outputTokens ?? 0;
            sevenDayMessages += event.messageCount ?? 1;
        }

        // 5-hour window
        if (eventMs >= fiveHourCutoff) {
            fiveHourInputTokens += event.inputTokens ?? 0;
            fiveHourOutputTokens += event.outputTokens ?? 0;
            fiveHourMessages += event.messageCount ?? 1;
            if (hasEventTokens && eventMs <= now && eventTokens >= 0 && Number.isFinite(eventTokens)) {
                const bucket = Math.min(
                    TOKEN_BUCKET_COUNT - 1,
                    Math.floor((eventMs - fiveHourCutoff) / TOKEN_BUCKET_MS)
                );
                fiveHourTokenBuckets[bucket] += eventTokens;
                hasRecentTokens = true;
            }
        }
    }

    const summary: UsageSummary = {
        isEstimated: !hasTokens,
        lastActivity,
        codexPath,
        sessionCount: sessionIds.size,
        modelNames: Array.from(modelSet).sort(),
        parseErrors,
        rateLimits: {
            ...(latestPrimaryRateLimit === undefined ? {} : { primary: latestPrimaryRateLimit }),
            ...(latestSecondaryRateLimit === undefined ? {} : { secondary: latestSecondaryRateLimit }),
        },
        ...(latestPrimaryRateLimit === undefined && latestSecondaryRateLimit === undefined
            ? {}
            : {
                rateLimitSource: 'local' as const,
                rateLimitsObservedAt: latestDate(
                    latestPrimaryRateLimitObservation,
                    latestSecondaryRateLimitObservation
                ),
            }),
    };

    if (hasTokens) {
        summary.fiveHourTokens = fiveHourInputTokens + fiveHourOutputTokens;
        summary.sevenDayTokens = sevenDayInputTokens + sevenDayOutputTokens;
        if (hasRecentTokens) {
            summary.fiveHourTokenBuckets = fiveHourTokenBuckets;
        }
        summary.activityRate = {
            unit: 'tokens',
            windowMinutes: ACTIVITY_RATE_WINDOW_MINUTES,
            currentPerMinute: currentRateTokens / ACTIVITY_RATE_WINDOW_MINUTES,
            previousPerMinute: previousRateTokens / ACTIVITY_RATE_WINDOW_MINUTES,
        };
    } else {
        summary.fiveHourMessages = fiveHourMessages;
        summary.sevenDayMessages = sevenDayMessages;
        summary.activityRate = {
            unit: 'messages',
            windowMinutes: ACTIVITY_RATE_WINDOW_MINUTES,
            currentPerMinute: currentRateMessages / ACTIVITY_RATE_WINDOW_MINUTES,
            previousPerMinute: previousRateMessages / ACTIVITY_RATE_WINDOW_MINUTES,
        };
    }

    return summary;
}

function latestDate(first: Date | undefined, second: Date | undefined): Date | undefined {
    if (first === undefined) {
        return second;
    }
    if (second === undefined) {
        return first;
    }
    return first.getTime() >= second.getTime() ? first : second;
}

function isRateLimitFresh(
    window: RateLimitWindow | undefined,
    eventMs: number,
    now: number
): window is RateLimitWindow {
    if (window === undefined) {
        return false;
    }
    if (window.resetsAt !== undefined) {
        return window.resetsAt.getTime() > now;
    }
    if (window.windowMinutes !== undefined) {
        return eventMs + window.windowMinutes * 60_000 > now;
    }

    // Older local records can omit both reset and duration. Keep a recent
    // observation for compatibility, but never let an old session persist forever.
    return eventMs >= now - UNKNOWN_RATE_LIMIT_MAX_AGE_MS;
}

/**
 * Formats a token count for display (e.g. 12400 → "12.4k").
 * Returns undefined if value is undefined.
 */
export function formatTokens(count: number | undefined): string | undefined {
    if (count === undefined) {
        return undefined;
    }
    if (count >= 1_000_000) {
        return `${(count / 1_000_000).toFixed(1)}M`;
    }
    if (count >= 1_000) {
        // Use Math.round to avoid .toFixed() rounding 999.95+ up to "1000.0k"
        const kRounded = Math.round(count / 100) / 10;
        if (kRounded >= 1_000) {
            return `${(count / 1_000_000).toFixed(1)}M`;
        }
        return `${kRounded.toFixed(1)}k`;
    }
    return `${count}`;
}

/**
 * Formats a rate-limit percentage as a whole-number estimate.
 */
export function formatPercent(percent: number): string {
    return Math.round(percent).toString();
}

export function formatActivityRate(rate: ActivityRate | undefined): string | undefined {
    if (rate === undefined) {
        return undefined;
    }
    const value = rate.unit === 'tokens'
        ? formatTokens(Math.round(rate.currentPerMinute))
        : formatDecimalRate(rate.currentPerMinute);
    return `${rate.unit === 'messages' ? '~' : ''}${value} ${rate.unit}/min`;
}

export function formatActivityRateChange(rate: ActivityRate | undefined): string | undefined {
    if (rate === undefined) {
        return undefined;
    }
    if (rate.previousPerMinute === 0) {
        return rate.currentPerMinute === 0
            ? `No activity in either ${rate.windowMinutes}-minute period`
            : `New activity vs previous ${rate.windowMinutes} min`;
    }

    const change = Math.round(
        ((rate.currentPerMinute - rate.previousPerMinute) / rate.previousPerMinute) * 100
    );
    const prefix = change > 0 ? '+' : '';
    return `${prefix}${change}% vs previous ${rate.windowMinutes} min`;
}

function formatDecimalRate(value: number): string {
    if (value >= 10) {
        return Math.round(value).toString();
    }
    return value.toFixed(1);
}

/**
 * Returns a human-readable relative time string, e.g. "3 min ago", "2 h ago".
 */
export function formatRelativeTime(date: Date | undefined): string {
    if (!date) {
        return 'never';
    }
    const diffMs = Date.now() - date.getTime();
    const diffMin = Math.floor(diffMs / 60_000);
    if (diffMin < 1) {
        return 'just now';
    }
    if (diffMin < 60) {
        return `${diffMin} min ago`;
    }
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) {
        return `${diffHours} h ago`;
    }
    const diffDays = Math.floor(diffHours / 24);
    return `${diffDays} d ago`;
}

/**
 * Returns a compact future duration string, e.g. "25 min", "2 h", "1.5 d".
 */
export function formatRelativeFuture(date: Date | undefined): string | undefined {
    if (!date) {
        return undefined;
    }

    const diffMs = date.getTime() - Date.now();
    if (diffMs <= 0) {
        return 'now';
    }

    const diffMin = Math.ceil(diffMs / 60_000);
    if (diffMin < 60) {
        return `${diffMin} min`;
    }

    const diffHours = diffMs / 3_600_000;
    if (diffHours < 24) {
        return `${Math.ceil(diffHours)} h`;
    }

    const diffDays = Math.round((diffHours / 24) * 10) / 10;
    return `${diffDays.toFixed(diffDays % 1 === 0 ? 0 : 1)} d`;
}

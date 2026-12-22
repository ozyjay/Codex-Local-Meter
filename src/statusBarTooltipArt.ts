import { RateLimitWindow } from './codexReader';
import {
    UsageSummary,
    TOKEN_BUCKET_MINUTES,
    formatActivityRate,
    formatActivityRateChange,
    formatPercent,
    formatRelativeTime,
    formatTokens,
} from './usageCalculator';

export interface TooltipOptions {
    warningThresholdPercent: number;
    dangerThresholdPercent: number;
    showSecondaryUsage?: boolean;
}

interface Ring {
    label: string;
    usedPercent?: number;
    resetsAt: Date | undefined;
    windowMinutes: number | undefined;
    colour: string;
}

const ringRadius = 20;
const circumference = 2 * Math.PI * ringRadius;
const fontFamily = 'Segoe UI, Arial, sans-serif';
const cardX = 22;
const cardWidth = 376;
const chartY = 62;
const chartHeight = 142;
const cardGap = 10;
const limitsHeight = 74;
const missingTokens = 'No token counts found in the last 5 hours';

export function describeTooltipTokenUsage(summary: UsageSummary): string {
    const buckets = summary.fiveHourTokenBuckets;
    if (buckets === undefined) {
        return missingTokens;
    }
    const total = buckets.reduce((sum, count) => sum + count, 0);
    return `Estimated token usage over the last 5 hours, ~${formatTokens(total)} tokens total. Peak ~${formatTokens(Math.max(...buckets))} tokens per ${TOKEN_BUCKET_MINUTES} minutes.`;
}

export function buildTooltipDashboardDataUri(
    summary: UsageSummary,
    options: TooltipOptions
): string {
    const rings: Ring[] = [];

    if (summary.rateLimits.primary !== undefined) {
        rings.push({
            label: 'Primary',
            ...toRing(summary.rateLimits.primary),
            colour: '#f1f1ef',
        });
    }

    if (options.showSecondaryUsage !== false && summary.rateLimits.secondary !== undefined) {
        rings.push({
            label: 'Secondary',
            ...toRing(summary.rateLimits.secondary),
            colour: '#ff8a1d',
        });
    }

    const historyHeight = summary.fiveHourTokenBuckets === undefined ? 64 : chartHeight;
    const limitsY = chartY + historyHeight + cardGap;
    const footerY = limitsY + (rings.length > 0 ? limitsHeight : 24) + cardGap;
    const height = footerY + 71;
    const state = usageState(rings, options);
    const pathText = `Folder ${truncateMiddle(summary.codexPath, 44)}`;
    const activityText = formatRelativeTime(summary.lastActivity);
    const rateText = formatActivityRate(summary.activityRate);
    const rateChangeText = formatActivityRateChange(summary.activityRate);
    const limitWidth = rings.length === 2 ? (cardWidth - cardGap) / 2 : cardWidth;
    const limits = rings.length > 0
        ? rings
            .map((ring, index) => panel(cardX + index * (limitWidth + cardGap), limitsY, limitWidth, ring))
            .join('')
        : `<text x="${cardX}" y="${limitsY + 16}" fill="#a4a6a8" font-family="${fontFamily}" font-size="11">Rate-limit data not found</text>`;

    const privacyText = summary.rateLimitSource === 'live'
        ? 'Live account metadata · No model requests'
        : summary.liveTelemetryEnabled && summary.liveTelemetryError !== undefined
        ? 'Live read unavailable · Showing local data'
        : 'Local only · No session content leaves your device';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="${height}" viewBox="0 0 420 ${height}" role="img" aria-label="Codex Local Meter usage dashboard">
  <rect x="4" y="4" width="412" height="${height - 8}" rx="18" fill="#111315" stroke="#6b6b6c" stroke-width="1"/>
  <text x="22" y="31" fill="#f4f4f2" font-family="${fontFamily}" font-size="13" font-weight="800">Codex Local Meter</text>
  <text x="22" y="48" fill="#a4a6a8" font-family="${fontFamily}" font-size="11">${escapeSvg(privacyText)}</text>
  ${tokenChart(summary.fiveHourTokenBuckets, historyHeight)}
  ${limits}
  ${footer(footerY, state, activityText, pathText, rateText, rateChangeText)}
</svg>`;

    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function tokenChart(buckets: number[] | undefined, height: number): string {
    const left = cardX + 12;
    const right = cardX + cardWidth - 12;
    const background = `<rect x="${cardX}" y="${chartY}" width="${cardWidth}" height="${height}" rx="8" fill="#1b1d1f"/>`;
    const heading = `<text x="${left}" y="${chartY + 22}" fill="#f4f4f2" font-size="13" font-weight="800">Token usage</text>`;
    if (buckets === undefined) {
        return `<g font-family="${fontFamily}">
    ${background}
    ${heading}
    <text x="${left}" y="${chartY + 44}" fill="#a4a6a8" font-size="11">${missingTokens}</text>
  </g>`;
    }

    const total = buckets.reduce((sum, count) => sum + count, 0);
    const peak = Math.max(...buckets);
    const plotLeft = left + 45;
    const plotTop = chartY + 55;
    const baseline = chartY + 112;
    const step = (right - plotLeft) / buckets.length;
    const bars = buckets.map((count, index) => {
        if (count <= 0) {
            return '';
        }
        const barHeight = Math.max(1, (count / peak) * (baseline - plotTop));
        const x = (plotLeft + index * step + 2).toFixed(2);
        const y = (baseline - barHeight).toFixed(2);
        return `<rect x="${x}" y="${y}" width="${(step - 4).toFixed(2)}" height="${barHeight.toFixed(2)}" rx="2" fill="#80baff"/>`;
    }).join('');

    return `<g font-family="${fontFamily}">
    ${background}
    ${heading}
    <text x="${right}" y="${chartY + 22}" fill="#d7eaff" font-size="13" font-weight="700" text-anchor="end">~${formatTokens(total)} tokens</text>
    <text x="${left}" y="${chartY + 38}" fill="#a4a6a8" font-size="10">Local estimate · ${TOKEN_BUCKET_MINUTES} min per bar</text>
    <path d="M${plotLeft} ${plotTop}H${right} M${plotLeft} ${baseline}H${right}" stroke="#484c51"/>
    ${bars}
    <g fill="#b9bbbd" font-size="10">
      ${peak > 0 ? `<text x="${plotLeft - 6}" y="${plotTop + 4}" text-anchor="end">${formatTokens(peak)}</text>` : ''}
      <text x="${plotLeft - 6}" y="${baseline + 3}" text-anchor="end">0</text>
      <text x="${plotLeft}" y="${baseline + 17}">5 h ago</text>
      <text x="${(plotLeft + right) / 2}" y="${baseline + 17}" text-anchor="middle">2½ h ago</text>
      <text x="${right}" y="${baseline + 17}" text-anchor="end">Now</text>
    </g>
  </g>`;
}

function panel(x: number, y: number, width: number, ring: Ring): string {
    const percent = ring.usedPercent === undefined ? 0 : clampPercent(ring.usedPercent);
    const dash = circumference * percent / 100;
    const resetText = ring.resetsAt === undefined
        ? 'Reset time not found'
        : `Resets in ${formatReset(ring.resetsAt)}`;
    const statusText = ring.usedPercent === undefined ? 'Usage not reported' : `${formatPercent(ring.usedPercent)}% used`;
    const durationText = formatDurationLabel(ring.windowMinutes);
    const cx = x + 33;
    const cy = y + limitsHeight / 2;
    const infoX = x + 65;
    const arc = percent > 0
        ? `<circle cx="${cx}" cy="${cy}" r="${ringRadius}" fill="none" stroke="${ring.colour}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${dash.toFixed(2)} ${circumference.toFixed(2)}" transform="rotate(-90 ${cx} ${cy})"/>`
        : '';

    return `<g font-family="${fontFamily}">
    <rect x="${x}" y="${y}" width="${width}" height="${limitsHeight}" rx="8" fill="#1b1d1f"/>
    <circle cx="${cx}" cy="${cy}" r="${ringRadius}" fill="none" stroke="#343638" stroke-width="5"/>
    ${arc}
    <text x="${cx}" y="${cy + 4}" fill="${ring.colour}" font-size="11" font-weight="800" text-anchor="middle">${escapeSvg(percentLabel(ring.usedPercent))}</text>
    <text x="${infoX}" y="${y + 19}" fill="#f4f4f2" font-size="12" font-weight="800">${escapeSvg(ring.label)}</text>
    <text x="${infoX}" y="${y + 35}" fill="#c3c4c5" font-size="10">${escapeSvg(statusText)}</text>
    <text x="${infoX}" y="${y + 49}" fill="#a4a6a8" font-size="10">${escapeSvg(durationText)}</text>
    <text x="${infoX}" y="${y + 63}" fill="#a4a6a8" font-size="10">${escapeSvg(resetText)}</text>
  </g>`;
}

function footer(
    y: number,
    state: string,
    activityText: string,
    pathText: string,
    rateText: string | undefined,
    rateChangeText: string | undefined
): string {
    const stateColour = state === 'Danger'
        ? '#d83b01'
        : state === 'Warning'
        ? '#ff8a1d'
        : state === 'Unavailable'
        ? '#9a9d9f'
        : '#7d916d';

    const paceText = rateText === undefined
        ? 'Pace not available'
        : `Pace ${rateText}${rateChangeText === undefined ? '' : ` · ${rateChangeText}`}`;

    return `<g>
    <circle cx="26" cy="${y + 10}" r="4" fill="${stateColour}"/>
    <text x="38" y="${y + 14}" fill="${stateColour}" font-family="${fontFamily}" font-size="11" font-weight="800">${escapeSvg(state)}</text>
    <text x="398" y="${y + 14}" fill="#b9bbbd" font-family="${fontFamily}" font-size="11" text-anchor="end">${escapeSvg(activityText)}</text>
    <text x="22" y="${y + 33}" fill="#b9bbbd" font-family="${fontFamily}" font-size="10">${escapeSvg(paceText)}</text>
    <text x="22" y="${y + 51}" fill="#9a9d9f" font-family="${fontFamily}" font-size="10">${escapeSvg(pathText)}</text>
  </g>`;
}

function usageState(rings: Ring[], thresholds: TooltipOptions): string {
    if (rings.length === 0) {
        return 'Unavailable';
    }

    const reportedPercentages = rings
        .map(ring => ring.usedPercent)
        .filter((percent): percent is number => percent !== undefined);
    if (reportedPercentages.length === 0) {
        return 'Unavailable';
    }
    const highest = Math.max(...reportedPercentages);
    if (highest >= thresholds.dangerThresholdPercent) {
        return 'Danger';
    }
    if (highest >= thresholds.warningThresholdPercent) {
        return 'Warning';
    }
    return 'Normal';
}

function clampPercent(percent: number): number {
    return Math.max(0, Math.min(100, Math.round(percent)));
}

function percentLabel(percent: number | undefined): string {
    return percent === undefined ? '—' : `${formatPercent(percent)}%`;
}

function toRing(window: RateLimitWindow): Omit<Ring, 'label' | 'colour'> {
    return {
        usedPercent: window.usedPercent,
        resetsAt: window.resetsAt,
        windowMinutes: window.windowMinutes,
    };
}

export function formatDurationLabel(windowMinutes: number | undefined): string {
    if (windowMinutes === undefined) {
        return 'Duration not reported';
    }
    if (windowMinutes === 300) {
        return '5-hour limit';
    }
    if (windowMinutes === 10_080) {
        return 'Weekly limit';
    }
    if (windowMinutes % 1_440 === 0) {
        const days = windowMinutes / 1_440;
        return `${days}-day limit`;
    }
    if (windowMinutes % 60 === 0) {
        const hours = windowMinutes / 60;
        return `${hours}-hour limit`;
    }
    return `${windowMinutes}-minute limit`;
}

function formatReset(date: Date): string {
    const diffMs = date.getTime() - Date.now();
    if (diffMs <= 0) {
        return 'now';
    }

    const totalMinutes = Math.ceil(diffMs / 60_000);
    if (totalMinutes < 60) {
        return `${totalMinutes} min`;
    }

    const totalHours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (totalHours < 24) {
        return minutes === 0 ? `${totalHours} h` : `${totalHours} h ${minutes} min`;
    }

    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    return hours === 0 ? `${days} d` : `${days} d ${hours} h`;
}

function truncateMiddle(value: string, maxLength: number): string {
    if (value.length <= maxLength) {
        return value;
    }

    const keep = maxLength - 3;
    const front = Math.ceil(keep / 2);
    const back = Math.floor(keep / 2);
    return `${value.slice(0, front)}...${value.slice(value.length - back)}`;
}

function escapeSvg(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

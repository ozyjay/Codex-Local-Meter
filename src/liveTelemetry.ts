import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
import { RateLimitWindow, RateLimits } from './codexReader';

const INITIALIZE_REQUEST_ID = 1;
const RATE_LIMITS_REQUEST_ID = 2;
const DEFAULT_TIMEOUT_MS = 10_000;

export interface LiveTelemetryResult {
    rateLimits: RateLimits;
    observedAt: Date;
}

/**
 * Reads current ChatGPT-backed Codex rate limits without starting a thread or
 * model turn. Codex App Server owns authentication and any service request.
 */
export function readLiveRateLimits(
    clientVersion: string,
    timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<LiveTelemetryResult> {
    return new Promise((resolve, reject) => {
        let child: ChildProcessWithoutNullStreams;
        try {
            child = spawn('codex', ['app-server'], {
                stdio: ['pipe', 'pipe', 'pipe'],
                windowsHide: true,
            });
        } catch {
            reject(new Error('Codex App Server could not be started.'));
            return;
        }

        let settled = false;
        let stdoutBuffer = '';

        const finish = (error?: Error, result?: LiveTelemetryResult): void => {
            if (settled) {
                return;
            }
            settled = true;
            clearTimeout(timeout);
            child.stdout.removeAllListeners();
            child.removeAllListeners();
            child.kill();

            if (error !== undefined) {
                reject(error);
            } else if (result !== undefined) {
                resolve(result);
            }
        };

        const send = (message: unknown): void => {
            child.stdin.write(`${JSON.stringify(message)}\n`);
        };

        const timeout = setTimeout(() => {
            finish(new Error('Codex App Server did not return rate limits in time.'));
        }, timeoutMs);

        child.on('error', () => {
            finish(new Error('Codex App Server could not be started.'));
        });
        child.stdin.on('error', () => {
            finish(new Error('Codex App Server connection closed unexpectedly.'));
        });
        child.stderr.resume();
        child.on('exit', code => {
            if (!settled) {
                finish(new Error(`Codex App Server exited before returning rate limits (${code ?? 'unknown'}).`));
            }
        });

        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk: string) => {
            stdoutBuffer += chunk;
            const lines = stdoutBuffer.split('\n');
            stdoutBuffer = lines.pop() ?? '';

            for (const line of lines) {
                const message = parseJsonObject(line);
                if (message === undefined) {
                    continue;
                }

                if (message['id'] === INITIALIZE_REQUEST_ID) {
                    if (message['error'] !== undefined) {
                        finish(new Error('Codex App Server rejected initialisation.'));
                        return;
                    }
                    send({ method: 'initialized', params: {} });
                    send({ method: 'account/rateLimits/read', id: RATE_LIMITS_REQUEST_ID });
                } else if (message['id'] === RATE_LIMITS_REQUEST_ID) {
                    if (message['error'] !== undefined) {
                        finish(new Error('Codex account rate limits are unavailable.'));
                        return;
                    }

                    const rateLimits = parseAccountRateLimitsResult(message['result']);
                    if (rateLimits === undefined) {
                        finish(new Error('Codex returned an unrecognised rate-limit response.'));
                        return;
                    }
                    finish(undefined, { rateLimits, observedAt: new Date() });
                    return;
                }
            }
        });

        send({
            method: 'initialize',
            id: INITIALIZE_REQUEST_ID,
            params: {
                clientInfo: {
                    name: 'codex_local_meter',
                    title: 'Codex Local Meter',
                    version: clientVersion,
                },
            },
        });
    });
}

export function parseAccountRateLimitsResult(value: unknown): RateLimits | undefined {
    const result = asRecord(value);
    if (result === undefined) {
        return undefined;
    }

    const byLimitId = asRecord(result['rateLimitsByLimitId']);
    const codexBucket = byLimitId === undefined ? undefined : asRecord(byLimitId['codex']);
    const bucket = codexBucket ?? asRecord(result['rateLimits']);
    if (bucket === undefined) {
        return undefined;
    }

    return {
        primary: parseWindow(bucket['primary']),
        secondary: parseWindow(bucket['secondary']),
    };
}

function parseWindow(value: unknown): RateLimitWindow | undefined {
    const record = asRecord(value);
    if (record === undefined) {
        return undefined;
    }

    const usedPercent = numberInRange(record['usedPercent'], 0, 100);
    const windowMinutes = positiveNumber(record['windowDurationMins']);
    const resetSeconds = positiveNumber(record['resetsAt']);
    const resetsAt = resetSeconds === undefined ? undefined : new Date(resetSeconds * 1000);

    if (usedPercent === undefined && windowMinutes === undefined && resetsAt === undefined) {
        return undefined;
    }
    return { usedPercent, windowMinutes, resetsAt };
}

function parseJsonObject(line: string): Record<string, unknown> | undefined {
    try {
        return asRecord(JSON.parse(line));
    } catch {
        return undefined;
    }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
    return typeof value === 'object' && value !== null
        ? value as Record<string, unknown>
        : undefined;
}

function positiveNumber(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) && value > 0
        ? value
        : undefined;
}

function numberInRange(value: unknown, min: number, max: number): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
        ? value
        : undefined;
}

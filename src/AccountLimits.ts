import type {GetAccountRateLimitsResponse, RateLimitSnapshot, RateLimitWindow} from "./app-server/v2";
import type {CodexConnectionEvent} from "./CodexAppServerClient";
import {logger} from "./Logger";

export const ACCOUNT_LIMITS_READ_METHOD = "_openaide/accountLimits/read";
export const ACCOUNT_LIMITS_UPDATE_METHOD = "_openaide/accountLimits";

export type AccountLimits = {
    subscriptionType?: string;
    windows: Array<{type: "five_hour" | "seven_day", utilization: number, resetsAt?: string}>;
};
export type AccountLimitsReadResponse = {accountLimits: AccountLimits | null};

/** Subscribe once per ACP connection, since a Codex account update reaches every session. */
export function subscribeToAccountLimitsUpdates(
    subscribe: (handler: (event: CodexConnectionEvent) => void) => () => void,
    notify: (method: string, params: unknown) => Promise<void>,
    supportsAccountLimits: () => boolean,
): () => void {
    return subscribe(event => {
        if (event.eventType !== "notification" || event.method !== "account/rateLimits/updated" || !supportsAccountLimits()) return;
        const accountLimits = accountLimitsFromSnapshot(event.params.rateLimits);
        if (accountLimits) void sendAccountLimitsUpdate(notify, accountLimits);
    });
}

/** A failed or unavailable reading leaves the last displayed windows intact. */
export async function readAccountLimits(read: () => Promise<GetAccountRateLimitsResponse>): Promise<AccountLimitsReadResponse> {
    const startedAt = Date.now();
    logger.log("accountLimits.read", {phase: "start", attemptCount: 1});
    try {
        const accountLimits = accountLimitsFromRateLimits(await read());
        logger.log("accountLimits.read", {
            phase: "terminal", outcome: accountLimits ? "read" : "empty",
            durationMs: Date.now() - startedAt, attemptCount: 1,
        });
        return {accountLimits};
    } catch {
        logger.log("accountLimits.read", {
            phase: "terminal", outcome: "error", errorClass: "upstream",
            durationMs: Date.now() - startedAt, attemptCount: 1,
        });
        return {accountLimits: null};
    }
}

async function sendAccountLimitsUpdate(
    notify: (method: string, params: unknown) => Promise<void>,
    accountLimits: AccountLimits,
): Promise<void> {
    const startedAt = Date.now();
    logger.log("accountLimits.update", {phase: "start", attemptCount: 1});
    try {
        await notify(ACCOUNT_LIMITS_UPDATE_METHOD, {accountLimits});
        logger.log("accountLimits.update", {
            phase: "terminal", outcome: "sent", durationMs: Date.now() - startedAt, attemptCount: 1,
        });
    } catch {
        logger.log("accountLimits.update", {
            phase: "terminal", outcome: "delivery_failed", errorClass: "transport",
            durationMs: Date.now() - startedAt, attemptCount: 1,
        });
    }
}

/** Codex exposes multiple product buckets; OpenAIDE reports only the standard codex quota. */
export function accountLimitsFromRateLimits(response: GetAccountRateLimitsResponse): AccountLimits | null {
    const buckets = response.rateLimitsByLimitId;
    const snapshot = buckets?.["codex"] ?? (buckets == null || Object.keys(buckets).length === 0 ? response.rateLimits : undefined);
    return snapshot ? accountLimitsFromSnapshot(snapshot) : null;
}

/** A weekly-only account can report the weekly window in the primary slot. */
export function accountLimitsFromSnapshot(snapshot: RateLimitSnapshot): AccountLimits | null {
    if (snapshot.limitId != null && snapshot.limitId !== "codex") return null;
    const slots = [snapshot.primary, snapshot.secondary];
    const windows: AccountLimits["windows"] = [];
    addWindow(windows, "five_hour", slots.find(slot => slot?.windowDurationMins === 300));
    addWindow(windows, "seven_day", slots.find(slot => slot?.windowDurationMins === 10080));
    if (windows.length === 0) return null;
    return {
        ...(snapshot.planType && snapshot.planType !== "unknown" ? {subscriptionType: snapshot.planType} : {}),
        windows,
    };
}

function addWindow(
    output: AccountLimits["windows"],
    type: "five_hour" | "seven_day",
    window: RateLimitWindow | null | undefined,
): void {
    if (!window || !Number.isFinite(window.usedPercent) || window.usedPercent < 0 || window.usedPercent > 100) return;
    const resetDate = typeof window.resetsAt === "number" && Number.isFinite(window.resetsAt)
        ? new Date(window.resetsAt * 1000)
        : null;
    const resetsAt = resetDate && Number.isFinite(resetDate.getTime()) ? resetDate.toISOString() : undefined;
    output.push({type, utilization: window.usedPercent, ...(resetsAt ? {resetsAt} : {})});
}

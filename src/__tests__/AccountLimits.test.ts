import {describe, expect, it} from "vitest";
import {accountLimitsFromRateLimits, accountLimitsFromSnapshot} from "../AccountLimits";
import type {GetAccountRateLimitsResponse, RateLimitSnapshot} from "../app-server/v2";

function snapshot(overrides: Partial<RateLimitSnapshot> = {}): RateLimitSnapshot {
    return {
        limitId: "codex", limitName: null, normalModelSlug: null, primary: null, secondary: null,
        credits: null, individualLimit: null, spendControlReached: null, planType: "plus",
        rateLimitReachedType: null, ...overrides,
    };
}

describe("Codex account limits", () => {
    it("maps recognized windows by duration, regardless of slot, and converts epoch seconds", () => {
        expect(accountLimitsFromSnapshot(snapshot({
            primary: {usedPercent: 83, windowDurationMins: 10080, resetsAt: 1_800_000_000},
            secondary: {usedPercent: 27, windowDurationMins: 300, resetsAt: 1_800_000_300},
        }))).toEqual({
            subscriptionType: "plus",
            windows: [
                {type: "five_hour", utilization: 27, resetsAt: "2027-01-15T08:05:00.000Z"},
                {type: "seven_day", utilization: 83, resetsAt: "2027-01-15T08:00:00.000Z"},
            ],
        });
    });

    it("shows a weekly-only account without inventing a five-hour window", () => {
        const primary = {usedPercent: 27, windowDurationMins: 10080, resetsAt: null};
        expect(accountLimitsFromSnapshot(snapshot({primary, limitId: null}))?.windows).toEqual([
            {type: "seven_day", utilization: 27},
        ]);
        expect(accountLimitsFromSnapshot(snapshot({primary, limitId: "codex-mini"}))).toBeNull();
    });

    it("ignores credits, unrecognized durations and invalid percentages", () => {
        expect(accountLimitsFromSnapshot(snapshot({
            credits: {} as RateLimitSnapshot["credits"],
            primary: {usedPercent: 22, windowDurationMins: 60, resetsAt: null},
            secondary: {usedPercent: 101, windowDurationMins: 300, resetsAt: null},
        }))).toBeNull();
    });

    it("selects the codex bucket and uses the legacy single bucket only when the map is absent or empty", () => {
        const legacy = snapshot({primary: {usedPercent: 2, windowDurationMins: 300, resetsAt: null}});
        const makeResponse = (map: GetAccountRateLimitsResponse["rateLimitsByLimitId"]): GetAccountRateLimitsResponse => ({
            ordinaryUsageAllowed: null, rateLimits: legacy, rateLimitsByLimitId: map, rateLimitResetCredits: null,
            accountId: null, rateLimitUpsell: null,
        });
        expect(accountLimitsFromRateLimits(makeResponse({other: snapshot()}))).toBeNull();
        expect(accountLimitsFromRateLimits(makeResponse({codex: legacy}))?.windows[0]?.utilization).toBe(2);
        expect(accountLimitsFromRateLimits(makeResponse(null))?.windows[0]?.utilization).toBe(2);
        expect(accountLimitsFromRateLimits(makeResponse({}))?.windows[0]?.utilization).toBe(2);
    });
});

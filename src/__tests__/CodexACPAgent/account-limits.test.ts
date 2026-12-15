import {afterEach, describe, expect, it, vi} from "vitest";
import {createCodexMockTestFixture, type CodexMockTestFixture, type MethodCallEvent} from "../acp-test-utils";
import type {GetAccountRateLimitsResponse, RateLimitSnapshot} from "../../app-server/v2";
import {ACCOUNT_LIMITS_UPDATE_METHOD} from "../../AccountLimits";

function rateLimits(): GetAccountRateLimitsResponse {
    const snapshot: RateLimitSnapshot = {
        limitId: "codex", limitName: null, normalModelSlug: null,
        primary: {usedPercent: 41, windowDurationMins: 300, resetsAt: 1_800_000_000},
        secondary: {usedPercent: 12, windowDurationMins: 10080, resetsAt: 1_800_604_800},
        credits: null, individualLimit: null, spendControlReached: null, planType: "plus", rateLimitReachedType: null,
    };
    return {
        ordinaryUsageAllowed: null, rateLimits: snapshot, rateLimitsByLimitId: {codex: snapshot},
        rateLimitResetCredits: null, accountId: null, rateLimitUpsell: null,
    };
}

function updates(fixture: CodexMockTestFixture): MethodCallEvent[] {
    return fixture.getAcpConnectionEvents([]).filter(event => event.method === "notify" && event.args[0] === ACCOUNT_LIMITS_UPDATE_METHOD);
}

describe("Codex account limits ACP boundary", () => {
    afterEach(() => vi.restoreAllMocks());

    it("answers a sessionless read and publishes one connection update when opted in", async () => {
        const fixture = createCodexMockTestFixture();
        await fixture.getCodexAcpAgent().initialize({
            protocolVersion: 1, clientCapabilities: {_meta: {openaide: {accountLimits: true}}},
        });
        const appServer = fixture.getCodexAppServerClient();
        vi.spyOn(appServer, "accountRateLimitsRead").mockResolvedValue(rateLimits());
        expect(await fixture.getCodexAcpAgent().readAccountLimits()).toEqual({
            accountLimits: {
                subscriptionType: "plus",
                windows: [
                    {type: "five_hour", utilization: 41, resetsAt: "2027-01-15T08:00:00.000Z"},
                    {type: "seven_day", utilization: 12, resetsAt: "2027-01-22T08:00:00.000Z"},
                ],
            },
        });

        fixture.sendServerNotification({method: "account/rateLimits/updated", params: {rateLimits: rateLimits().rateLimits}});
        expect(updates(fixture)).toHaveLength(1);
        expect(updates(fixture)[0]?.args[1]).toMatchObject({accountLimits: {windows: [
            {type: "five_hour", utilization: 41}, {type: "seven_day", utilization: 12},
        ]}});
    });

    it("keeps live account notifications quiet unless the client opted in", async () => {
        const fixture = createCodexMockTestFixture();
        await fixture.getCodexAcpAgent().initialize({protocolVersion: 1});
        fixture.sendServerNotification({method: "account/rateLimits/updated", params: {rateLimits: rateLimits().rateLimits}});
        expect(updates(fixture)).toEqual([]);
    });
});

import {expect, it} from "vitest";
import {runScenario} from "./scenario-harness";
import {completed, SESSION_ID, started, TURN_ID, type Scenario} from "./scenarios";

const commentary = {type: "agentMessage", id: "progress", phase: "commentary", text: "Checking."};
const answer = {type: "agentMessage", id: "answer", phase: "final_answer", text: "Done."};
const unclassified = {type: "agentMessage", id: "plain", phase: null, text: "Plain."};

async function messages(scenario: Scenario) {
    const events = await runScenario(scenario, {_meta: {openaide: {messagePhase: true}}});
    return events.flatMap(event => {
        const {update} = event.params as {update?: {sessionUpdate: string; messageId?: string; _meta?: unknown}};
        return update?.sessionUpdate === "agent_message_chunk" ? [[update.messageId, update._meta]] : [];
    });
}

it("sends the requested phase on each delta and on whole messages", async () => {
    const deltas = ["Check", "ing."].map(delta => ({notify: {
        method: "item/agentMessage/delta",
        params: {threadId: SESSION_ID, turnId: TURN_ID, itemId: commentary.id, delta},
    }}));
    expect(await messages({name: "live", steps: [
        started({...commentary, text: ""}), ...deltas, completed(commentary),
        started(answer), completed(answer), started(unclassified), completed(unclassified),
    ]})).toEqual([
        ["progress", {codex: {phase: "commentary"}}],
        ["progress", {codex: {phase: "commentary"}}],
        ["answer", {codex: {phase: "final_answer"}}],
        ["plain", undefined],
    ]);
});

it("preserves the phase on session/load and leaves unknown messages alone", async () => {
    expect(await messages({name: "history", history: [commentary, answer, unclassified]})).toEqual([
        ["progress", {codex: {phase: "commentary"}}],
        ["answer", {codex: {phase: "final_answer"}}],
        ["plain", undefined],
    ]);
});

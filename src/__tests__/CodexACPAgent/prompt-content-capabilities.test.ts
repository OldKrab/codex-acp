import {describe, expect, it, vi} from 'vitest';
import {connectSession} from './v2-prompt-harness';
import {createTestModel} from '../acp-test-utils';

describe.each([1, 2] as const)('ACP v%s prompt content capabilities', (version) => {
    it('rejects an unknown authentication method', async () => {
        const session = await connectSession(version);
        try {
            const error = await session.request(version === 1 ? "authenticate" : "auth/login", {methodId: "unknown"})
                .then(() => null, error => ({code: error.code, message: error.message}));
            expect(error?.code).toBe(-32602);
        } finally {
            session.connection.close();
        }
    });

    if (version === 2) it('rejects a known authentication method the client was not offered', async () => {
        const session = await connectSession(version);
        try {
            await expect(session.request("auth/login", {methodId: "gateway"})).rejects.toMatchObject({code: -32602});
        } finally {
            session.connection.close();
        }
    });

    if (version === 2) it('rejects an empty prompt without starting a turn or inserting a message', async () => {
        const session = await connectSession(version);
        try {
            await expect(session.sendPrompt([])).rejects.toMatchObject({code: -32602});
            expect(session.turnStartParams).toEqual([]);
            expect(session.transcript.filter(entry => "sessionUpdate" in entry)).toEqual([]);
        } finally { session.connection.close(); }
    });

    it('reports an unknown session with its ID', async () => {
        const session = await connectSession(version);
        try {
            const errors = [];
            for (const method of ["session/prompt", "session/set_config_option"]) {
                errors.push(await session.request(method, {
                    sessionId: "missing-session", prompt: [{type: "text", text: "Hello"}],
                    configId: "model", type: "id", value: "gpt-5",
                }).then(() => null, error => ({code: error.code, message: error.message, data: error.data})));
            }
            await expect(JSON.stringify(errors, null, 2))
                .toMatchFileSnapshot(`data/unknown-session-v${version}.json`);
        } finally {
            session.connection.close();
        }
    });

    it.each([
        {kind: "audio", block: {type: "audio" as const, data: "AA==", mimeType: "audio/wav"}},
        ...(version === 2 ? [{kind: "skill", block: {type: "skill" as const, name: "test"}}] : []),
    ])('rejects unadvertised $kind before inserting any part of a mixed prompt', async ({kind, block}) => {
        const session = await connectSession(version);
        try {
            const error = await session.sendPrompt([
                {type: "text", text: "Transcribe this"},
                block,
            ]).then(() => null, error => ({code: error.code, message: error.message}));
            await expect(JSON.stringify({error, turnStarts: session.turnStartParams, updates: session.transcript}, null, 2))
                .toMatchFileSnapshot(`data/prompt-content-capabilities-v${version}${kind === "audio" ? "" : `-${kind}`}.json`);
        } finally {
            session.connection.close();
        }
    });

    it('sends audio to a model with audio input as a data URL', async () => {
        const session = await connectSession(version, {codexResponses: {
            "model/list": async () => ({
                data: [createTestModel({id: "gpt-5", inputModalities: ["text", "image", "audio"]})],
                nextCursor: null,
            }),
        }});
        try {
            // The turn never completes here; the test only reads what reached `turn/start`.
            session.sendPrompt([
                {type: "text", text: "What did I say?"},
                {type: "audio", data: "AA==", mimeType: "audio/webm"},
            ]).catch(() => {});
            await vi.waitFor(() => expect(session.turnStartParams).toHaveLength(1));
            expect(session.turnStartParams.map(params => params["input"])).toEqual([[
                {type: "text", text: "What did I say?", text_elements: []},
                {type: "audio", url: "data:audio/webm;base64,AA=="},
            ]]);
        } finally {
            session.connection.close();
        }
    });
});

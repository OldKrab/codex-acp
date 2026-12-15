import type {ClientCapabilities} from "@agentclientprotocol/sdk/unstable";
import type {InputModality} from "./app-server";

/**
 * Wire names of the OpenAIDE ACP extension, the `_meta.openaide` namespace.
 *
 * OpenAIDE's App Server declares what it reads under `clientCapabilities._meta.openaide` at initialize,
 * and the adapter adds the matching fields only for a client that declared them.
 */
export const OPENAIDE_META_KEY = "openaide";
/** Client capability: the client reads the input modalities of each value of the model option. */
export const OPENAIDE_MODEL_INPUT_MODALITIES_KEY = "modelInputModalities";
/** Model option value field: the input modalities Codex lists for that model. */
export const OPENAIDE_INPUT_MODALITIES_KEY = "inputModalities";
/** Client capability: the client accepts connection-level account limit updates. */
export const OPENAIDE_ACCOUNT_LIMITS_KEY = "accountLimits";

/** The client asked for `_meta.openaide.inputModalities` on each model value. */
export function clientSupportsModelInputModalities(capabilities: ClientCapabilities | null | undefined): boolean {
    const meta = asRecord(capabilities?._meta);
    return asRecord(meta[OPENAIDE_META_KEY])[OPENAIDE_MODEL_INPUT_MODALITIES_KEY] === true;
}

export function clientSupportsAccountLimits(capabilities: ClientCapabilities | null | undefined): boolean {
    const meta = asRecord(capabilities?._meta);
    return asRecord(meta[OPENAIDE_META_KEY])[OPENAIDE_ACCOUNT_LIMITS_KEY] === true;
}

/** The `_meta` of a model option value that tells the client which inputs the model accepts. */
export function inputModalitiesMeta(modalities: ReadonlyArray<InputModality>): Record<string, unknown> {
    return {[OPENAIDE_META_KEY]: {[OPENAIDE_INPUT_MODALITIES_KEY]: [...modalities]}};
}

function asRecord(value: unknown): Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {};
}

import {describe, expect, it} from "vitest";
import {AcpToolCallRenderer} from "../../tool-calls/AcpToolCallRenderer";
import {ClientCapabilities} from "../../tool-calls/ClientCapabilities";
import {CommandReporter} from "../../tool-calls/reporters/CommandReporter";
import {commandExecutionItem} from "./v2-prompt-harness";

const renderer = new AcpToolCallRenderer(ClientCapabilities.from({_meta: {terminal_output_delta: true}}));

describe("Codex execute descriptions", () => {
    it("describes a shell-wrapped command without rewriting the input", () => {
        const command = "/usr/bin/zsh -lc 'git status -sb; git branch -avv | head -20'";
        const item = {...commandExecutionItem("cmd"), command};
        expect(renderer.render(new CommandReporter().started(item))).toMatchObject({
            title: "git status -sb; git branch -avv | head -20",
            rawInput: {command, description: "Check Git status and branches"},
        });
    });

    it.each([
        ["rg -n 'struct (NavigationGroup|Row)' src; cat src/board.rs; git status", "Search for NavigationGroup… · Read board.rs · +1 more"],
        ["git status -sb; git branch -avv | head -20; git remote -v", "Check Git status, branches and remotes"],
        ["git fetch origin main; git log --oneline -5 origin/main", "Fetch origin/main · Review Git history"],
        ["rg -n 'last_user|last_prompt' src | grep -v tests | head -75", "Search for last_user or last_prompt"],
        ["cat src/global_state.rs | head -235; rg -n 'publish' src", "Read global_state.rs · Search for publish"],
        ["sed -n '37,64p;245,276p' src/store.ts; head -95 src/rows.rs", "Read store.ts and rows.rs"],
        ["git diff --stat HEAD origin/main | tail -30", "Review Git changes"],
    ])("keeps the command for live and replayed %s", (command, description) => {
        const reporter = new CommandReporter();
        const item = {...commandExecutionItem("cmd"), command, commandActions: [{type: "unknown" as const, command}]};
        const start = renderer.render(reporter.started(item));
        expect(start).toMatchObject({
            kind: "execute", title: command, rawInput: {command, description, cwd: item.cwd},
        });
        expect(renderer.render(reporter.outputDelta(item.id, "output"))).not.toHaveProperty("rawInput");
        const finished = {...item, status: "completed" as const, aggregatedOutput: "output", exitCode: 0};
        expect(renderer.render(reporter.completed(finished))).not.toHaveProperty("rawInput");
        const [replay] = CommandReporter.history(finished);
        expect(renderer.render(replay!)).toMatchObject({title: command, rawInput: {command, description}});
    });

    it.each([
        "bash git status", "bash -c 'git status' && git push", "git status; git fetch origin main",
        "git status; git push", "git branch new", "git diff --output=result", "git status > file",
        "cat a | sh", "sed -i 's/a/b/' file", "rg --pre=script foo", "cat $(whoami)", "cat a\nrm b",
        "rg 'unterminated", "git status && unknown", "cat a | head -1 other", "rg x | sed -n '1w file'",
    ])("keeps the raw fallback for %s", command => {
        const item = {...commandExecutionItem("cmd"), command};
        const start = renderer.render(new CommandReporter().started(item));
        expect(start.rawInput).toEqual({command, cwd: item.cwd});
    });
});

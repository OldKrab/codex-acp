import {stripShellPrefix} from "../../CommandUtils";

/**
 * Describe common Codex terminal commands without guessing the model's intent.
 * This is display text only. Keep the real command as the ACP title and input.
 * An unrecognized stage anywhere in the list cancels the entire description.
 */
export function commandDescription(command: string): string | undefined {
    if (command.length > 4096 || /[\x00-\x1f\x7f]/.test(command)) return undefined;
    // Some histories wrap the entire script in a shell invocation. Never
    // treat a shell script path or trailing arguments as an inline command.
    if (/^(?:(?:\/usr)?\/bin\/)?(?:bash|zsh|sh) -l?c (?:'[^']*'|"(?:[^"\\$`]|\\.)*")$/.test(command)) {
        command = stripShellPrefix(command);
    }
    const labels: string[] = [];
    const words: string[] = [];
    let filter = false;
    // Only whole literal words. Preserve quoted separators in regexes and sed scripts.
    const token = / +|&&|[;|]|'([^']*)'|"([^"$`\\]*)"|2>&1|[\w./,:@*{}+-]+/y;
    let offset = 0;
    while (offset <= command.length) {
        token.lastIndex = offset;
        const match = offset === command.length ? [""] : token.exec(command);
        if (!match) return undefined;
        const [raw = "", single, double] = match;
        offset += raw.length;
        if (raw.startsWith(" ")) continue;
        if (raw === "|" || raw === ";" || raw === "&&" || raw === "") {
            if (filter) {
                if (!isFilter(words)) return undefined;
            } else {
                const label = describe(words, labels.length === 0);
                if (!label) return undefined;
                labels.push(label);
            }
            if (!raw) break;
            words.length = 0;
            filter = raw === "|";
        } else {
            // Reject partial matches and concatenated strings (e.g. gi't').
            if (offset < command.length && !" ;|&".includes(command[offset]!)) return undefined;
            words.push(single ?? double ?? raw);
        }
    }
    return compact(labels);
}

function describe(words: string[], first: boolean): string | undefined {
    const [program, ...args] = words;
    const line = words.join(" ");
    if (program === "git" && !args.some(arg => arg.includes(" "))) {
        if (/^git status(?: -sb| --short)?$/.test(line)) return "Check Git status";
        if (/^git branch(?: -avv| --show-current)?$/.test(line)) return "Check Git branches";
        if (line === "git remote -v") return "Check Git remotes";
        const fetch = /^git fetch ([\w.-]+) ([\w./-]+)$/.exec(line);
        if (first && fetch && !args.some(arg => arg.startsWith("-"))) return `Fetch ${fetch[1]}/${fetch[2]}`;
        if (/^git log(?: (?:--oneline|-\d+|[\w][\w./-]*))*$/.test(line)) return "Review Git history";
        if (/^git diff(?: (?:--stat|--cached|--staged|[\w][\w./-]*))*$/.test(line)) return "Review Git changes";
    }
    if (program === "rg" || program === "grep") {
        const query = searchQuery(args);
        if (!query) return undefined;
        // Keep short alternatives, but avoid filling the row with regex syntax.
        const simple = /^[\w .:-]+(?:\|[\w .:-]+)?$/.test(query);
        if (simple && query.length <= 32) return `Search for ${query.replace("|", " or ")}`;
        const term = query.match(/^(?:struct |class |fn )?\(?([\w:.-]+)/)?.[1]?.replace(/[_.:]+$/, "");
        return term && term.length <= 32 ? `Search for ${term}…` : "Search files";
    }
    if (program === "cat" && args.length === 1) return readFile(args[0]);
    if (program === "head" || program === "tail" || program === "sed") {
        const file = args.pop();
        if (isFilter([program, ...args])) return readFile(file);
    }
    if (program === "wc" && args[0] === "-l" && args.length > 1 && args.slice(1).every(arg => !arg.startsWith("-"))) return "Count lines";
    if (program === "which" && args.length === 1) return "Check available tools";
    if (line === "df -h .") return "Check disk space";
    if (line === "gh auth status 2>&1") return "Check GitHub authentication";
    if (line === "node -v") return "Check Node version";
    if (program === "ls" && args.length === 1 && !args[0]?.startsWith("-")) return "List files";
    return undefined;
}

function readFile(path: string | undefined): string | undefined {
    const leaf = path?.split("/").at(-1);
    if (!leaf || path?.startsWith("-") || !/^[\w.-]+$/.test(leaf)) return undefined;
    return `Read ${leaf}`;
}

function searchQuery(args: string[]): string | undefined {
    const index = args.findIndex(arg => !arg.startsWith("-"));
    if (index < 0 || args.slice(0, index).some(arg => !/^-(?:[nilvEFw]+|[ABC]\d+)$/.test(arg))) return undefined;
    for (let i = index + 1; i < args.length; i++) {
        if (args[i] === "--glob" && i + 1 < args.length) i++;
        else if (args[i]!.startsWith("-")) return undefined;
    }
    return args[index];
}

function isFilter(words: string[]): boolean {
    const [program, ...args] = words;
    if (program === "head" || program === "tail") return /^(?:-\d+|-n \d+)?$/.test(args.join(" "));
    if (program === "sed") return args.length === 2 && args[0] === "-n" &&
        /^\d+(?:,\d+)?p(?:;\d+(?:,\d+)?p)*$/.test(args[1]!);
    if (program === "grep" || program === "rg") return Boolean(searchQuery(args)) &&
        args.findIndex(arg => !arg.startsWith("-")) === args.length - 1;
    return program === "wc" && args.length === 1 && args[0] === "-l";
}

function compact(labels: string[]): string {
    const distinct = [...new Set(labels)];
    if (distinct[0] === "Check Git status" && distinct[1] === "Check Git branches") {
        if (distinct[2] === "Check Git remotes") distinct.splice(0, 3, "Check Git status, branches and remotes");
        else distinct.splice(0, 2, "Check Git status and branches");
    }
    if (distinct[0]?.startsWith("Read ") && distinct[1]?.startsWith("Read ")) {
        distinct.splice(0, 2, `${distinct[0]} and ${distinct[1].slice(5)}`);
    }
    const visible = distinct.slice(0, 2).join(" · ").length <= 52 ? 2 : 1;
    const summary = distinct.slice(0, visible).join(" · ");
    return distinct.length > visible ? `${summary} · +${distinct.length - visible} more` : summary;
}

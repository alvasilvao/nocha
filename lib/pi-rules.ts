// A run's rules inside pi (lib/pi_run.py passes the run's allow and deny lists in NOCHA_PI_RULES): what
// may be written and not read, which commands bash may run, pi's own folder (its sign-in) closed to its
// file tools; and the web, since pi has no web tool: the provider's own search or web_search, and web_fetch.
// Where a run reads, writes and connects is also held by Landlock and the proxy (lib/runner.py).
import { execFile } from "node:child_process";
import { sep } from "node:path";
import { createBashTool, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { allowed, matches, place, visible, type Command } from "./pi-words.ts";

type Rules = {
  write: string[];
  noRead: string[];
  noWrite: string[];
  commands: "any" | Command[];
  web: boolean;
  search: boolean; // with the provider's own search (pi_run.py's NATIVE_SEARCH)
  closed: string;
  child: string[];
};

export default function (pi: ExtensionAPI) {
  const rules: Rules | null = JSON.parse(process.env.NOCHA_PI_RULES || "null");
  // Each command is confined more tightly than pi, away from its sign-in (lib/runner.py, command_box).
  const commands: { box: string[]; tmp: string } | null = JSON.parse(process.env.NOCHA_PI_COMMANDS || "null");
  if (commands) {
    const quoted = (word: string) => `'${word.replaceAll("'", "'\\''")}'`;
    const bash = createBashTool(process.cwd(), {
      exposeSessionEnvironment: false,
      spawnHook: ({ command, cwd, env }) => ({
        command: `exec ${[...commands.box, "bash", "-c", command].map(quoted).join(" ")}`,
        cwd,
        env: { ...env, TMPDIR: commands.tmp },
      }),
    });
    pi.registerTool({ ...bash, execute: (id, params, signal, onUpdate) => bash.execute(id, params, signal, onUpdate) });
  }

  pi.on("tool_call", async (event) => {
    if (!rules) return { block: true, reason: "no rules for this run" };
    const input = event.input as { command?: string; path?: string };
    if (event.toolName === "bash") {
      if (!commands) return { block: true, reason: "commands can't be confined in this run" };
      if (rules.commands !== "any" && !allowed(input.command ?? "", rules.commands))
        return {
          block: true,
          reason: `This run may only run one plain command at a time: ${rules.commands.map((c) => c.words.join(" ")).join("; ")}`,
        };
      return;
    }
    const writes = event.toolName === "edit" || event.toolName === "write";
    const searches = ["grep", "find", "ls"].includes(event.toolName);
    if (input.path === undefined && !writes && !searches) return;
    let path: string;
    try {
      path = place(input.path || ".", event.toolName === "write");
    } catch (e) {
      return { block: true, reason: (e as Error).message };
    }
    input.path = path; // what's opened is what was checked
    const closed = place(rules.closed);
    if (path === closed || path.startsWith(closed + sep) || closed.startsWith(path + sep))
      return { block: true, reason: "That folder is closed to runs" };
    const covered = (globs: string[]) => globs.some((g) => matches(path, g));
    if (covered(rules.noRead) || (writes && (covered(rules.noWrite) || !covered(rules.write))))
      return { block: true, reason: `The rules don't allow ${writes ? "changing" : "reading"} that` };
  });

  pi.on("tool_result", (event) => {
    if (!rules?.noRead.length || (event.toolName !== "grep" && event.toolName !== "find")) return;
    const root = (event.input as { path?: string }).path ?? process.cwd();
    const content = event.content.map((c) =>
      c.type === "text" ? { ...c, text: visible(c.text, root, rules.noRead).trim() || "No matches found" } : c,
    );
    return { content };
  });

  // The Responses API's own web search.
  pi.on("before_provider_request", (event) => {
    if (!rules?.search) return;
    const payload = event.payload as { tools?: unknown[] };
    return { ...payload, tools: [...(payload.tools ?? []), { type: "web_search" }] };
  });

  if (rules?.child.length) {
    pi.registerTool({
      name: "agent",
      label: "Helper agent",
      description: "Give a self-contained task to a helper with the same tools and rules; returns its answer",
      parameters: Type.Object({
        description: Type.String({ description: "A few words saying what it's for" }),
        prompt: Type.String({ description: "The task, with everything it needs to know" }),
      }),
      async execute(_id, params, signal) {
        const [program, ...args] = rules.child;
        const env = { ...process.env, NOCHA_PI_RULES: JSON.stringify({ ...rules, child: [] }) };
        const out = await new Promise<string>((done, fail) => {
          const run = execFile(program, args, { env, signal, maxBuffer: 50_000_000 }, (err, stdout, stderr) =>
            err ? fail(new Error(stderr || err.message)) : done(stdout),
          );
          run.stdin?.end(params.prompt);
        });
        const end = out
          .split("\n")
          .filter((l) => l.startsWith('{"type":"agent_end"'))
          .pop();
        const messages: { role: string; errorMessage?: string; content: { type: string; text?: string }[] }[] = end
          ? JSON.parse(end).messages
          : [];
        const last = messages.filter((m) => m.role === "assistant").pop();
        const text = last?.content.map((c) => (c.type === "text" ? c.text : "")).join("");
        if (!text) throw new Error(last?.errorMessage || "the helper gave no answer");
        return { content: [{ type: "text", text }], details: {} };
      },
    });
  }

  // The run's proxy answers this address and does the searching (lib/websearch.py): no key in here.
  pi.registerTool({
    name: "web_search",
    label: "Search the web",
    description: "Search the web: the title, address and best passages of each page found. Open one with web_fetch",
    parameters: Type.Object({ query: Type.String({ description: "What the page you want says, in plain words" }) }),
    async execute(_id, params, signal) {
      const body = await new Promise<string>((done, fail) => {
        const run = execFile(
          "curl",
          ["-sS", "--fail", "--max-time", "45", "--data-binary", "@-", "http://search.nocha.internal/"],
          { maxBuffer: 2_000_000, signal },
          (err, stdout, stderr) => (err ? fail(new Error(stderr || err.message)) : done(stdout)),
        );
        run.stdin?.end(JSON.stringify({ query: params.query }));
      });
      const found: { text?: string; error?: string } = JSON.parse(body);
      if (found.error) throw new Error(`The search didn't work: ${found.error}`);
      return { content: [{ type: "text", text: found.text ?? "" }], details: {} };
    },
  });

  pi.registerTool({
    name: "web_fetch",
    label: "Fetch a page",
    description: "Fetch a web page (http or https) and return its text",
    parameters: Type.Object({ url: Type.String({ description: "The page's address" }) }),
    async execute(_id, params, signal) {
      if (!/^https?:\/\//i.test(params.url)) throw new Error("only http and https addresses");
      const body = await new Promise<string>((done, fail) =>
        execFile(
          "curl",
          ["-sSL", "--fail", "--proto", "=http,https", "--max-time", "30", "--max-filesize", "5000000", "--", params.url],
          { maxBuffer: 6_000_000, signal },
          (err, stdout, stderr) => (err ? fail(new Error(stderr || err.message)) : done(stdout)),
        ),
      );
      const text = body
        .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
        .replace(/<a\b[^>]*href="(https?:[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)")
        .replace(/<[^>]+>/g, " ")
        .replace(/[ \t]+/g, " ")
        .replace(/\s*\n\s*/g, "\n");
      return { content: [{ type: "text", text: text.slice(0, 50_000) }], details: {} };
    },
  });
}

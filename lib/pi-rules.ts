// A job's rules inside pi (lib/pi_run.py passes them in NOCHA_PI_RULES): which commands bash may run,
// pi's own folder (its sign-in) closed to its file tools, and web_fetch, since pi has no web tool.
// Where a run reads, writes and connects is held by Landlock and the proxy (lib/claude_run.py).
import { execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { resolve, sep } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { allowed } from "./pi-words.ts";

type Rules = { commands: "any" | string[][]; closed: string };

function real(path: string): string {
  const full = resolve(path.replace(/^@/, "").replace(/^~(?=$|\/)/, homedir()));
  try {
    return realpathSync(full);
  } catch {
    return full;
  }
}

export default function (pi: ExtensionAPI) {
  // No rules, or ones that don't parse: throwing stops the extension, so check in the hook too.
  const rules: Rules | null = JSON.parse(process.env.NOCHA_PI_RULES || "null");

  pi.on("tool_call", async (event) => {
    if (!rules) return { block: true, reason: "no rules for this run" };
    const input = event.input as { command?: string; path?: string };
    if (event.toolName === "bash") {
      if (rules.commands !== "any" && !allowed(input.command ?? "", rules.commands))
        return {
          block: true,
          reason: `This run may only run one plain command at a time, starting with: ${rules.commands.map((c) => c.join(" ")).join("; ")}`,
        };
    } else if (input.path !== undefined) {
      const path = real(input.path);
      const closed = real(rules.closed);
      if (path === closed || path.startsWith(closed + sep) || closed.startsWith(path + sep))
        return { block: true, reason: "That folder is closed to runs" };
    }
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

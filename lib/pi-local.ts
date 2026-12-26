// The model of your own server (lib/local_model.py), told to pi: it's asked through the run's proxy
// (lib/netproxy.py, MODEL_HOST), which knows where the server is and its key. Neither is in here.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  const { id, context }: { id: string; context: number } = JSON.parse(process.env.NOCHA_PI_LOCAL || "{}");
  if (!id) return;
  pi.registerProvider("local", {
    baseUrl: "http://model.nocha.internal/v1",
    api: "openai-completions",
    apiKey: "none",
    models: [
      {
        id,
        name: id,
        reasoning: false,
        input: ["text"],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: context,
        maxTokens: Math.floor(context / 4),
        // What every server takes, not only OpenAI's.
        compat: { supportsStore: false, supportsDeveloperRole: false, maxTokensField: "max_tokens" },
      },
    ],
  });
}

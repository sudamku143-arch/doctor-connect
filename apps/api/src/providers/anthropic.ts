import Anthropic from "@anthropic-ai/sdk";
import type { LlmJsonRequest, LlmJsonResponse, LlmProvider } from "./types.js";

export class AnthropicLlmProvider implements LlmProvider {
  readonly name = "anthropic";
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    readonly model: string,
  ) {
    // 30s per attempt; the SDK retries 429/5xx/connection errors twice by itself.
    this.client = new Anthropic({ apiKey, timeout: 30_000 });
  }

  async generateJson(request: LlmJsonRequest): Promise<LlmJsonResponse> {
    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: request.maxTokens,
      system: request.system,
      messages: request.messages,
      // Triage chat: short answers, latency matters more than deep reasoning.
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: request.jsonSchema },
      },
    });

    const text = response.content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join("");

    const finish = response.stop_reason === "refusal" ? "refusal" : response.stop_reason === "max_tokens" ? "truncated" : "ok";

    return {
      text,
      finish,
      usage: {
        inputTokens:
          response.usage.input_tokens + (response.usage.cache_read_input_tokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0),
        outputTokens: response.usage.output_tokens,
      },
    };
  }
}

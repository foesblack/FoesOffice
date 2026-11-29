import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { RawPlan, RawSummary } from "../plan";
import type { LeaderProvider } from "./types";

// Eksekusi nyata dengan Claude. Dipakai hanya bila ANTHROPIC_API_KEY terisi.
const MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-5-5";
// Jika permintaan ditolak pengaman model, API mengulang otomatis di model cadangan.
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

const PlanSchema = z.object({
  ringkasan_brief: z.string(),
  perlu_info: z.boolean(),
  pertanyaan: z.string(),
  langkah: z.array(
    z.object({
      peran: z.string(),
      instruksi: z.string(),
      terima_hasil_dari: z.number().int().nullable(),
    }),
  ),
});

const SummarySchema = z.object({
  pesan: z.string(),
  hasil_akhir: z.string(),
  masalah_terbuka: z.array(z.string()),
  perlu_info: z.boolean(),
  pertanyaan: z.string(),
});

function describeError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return "API key Anthropic tidak valid.";
  if (err instanceof Anthropic.RateLimitError) return "Batas permintaan API tercapai. Coba ulang sebentar lagi.";
  if (err instanceof Anthropic.BadRequestError) return `Permintaan ditolak API: ${err.message}`;
  if (err instanceof Anthropic.APIConnectionError) return "Tidak bisa terhubung ke API Anthropic.";
  if (err instanceof Anthropic.APIError) return `Galat API ${err.status ?? ""}: ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}

function checkStop(msg: { stop_reason: string | null; stop_details?: { explanation?: string | null } | null }) {
  if (msg.stop_reason === "refusal") {
    throw new Error(`Model menolak permintaan ini${msg.stop_details?.explanation ? `: ${msg.stop_details.explanation}` : "."}`);
  }
  if (msg.stop_reason === "max_tokens") throw new Error("Jawaban model terpotong (batas token).");
}

export function createAnthropicProvider(): LeaderProvider {
  const client = new Anthropic();

  async function structured<T>(system: string, prompt: string, schema: z.ZodType<T>): Promise<T> {
    try {
      const res = await client.beta.messages.parse({
        model: MODEL,
        max_tokens: 16000,
        betas: [FALLBACK_BETA],
        fallbacks: "default",
        system,
        messages: [{ role: "user", content: prompt }],
        output_config: { effort: "medium", format: betaZodOutputFormat(schema) },
      });
      checkStop(res);
      if (!res.parsed_output) throw new Error("Leader mengembalikan format yang tidak terbaca.");
      return res.parsed_output as T;
    } catch (err) {
      throw new Error(describeError(err));
    }
  }

  return {
    mode: "live",
    plan: (_ctx, system, prompt) => structured<RawPlan>(system, prompt, PlanSchema),
    summarize: (_ctx, system, prompt) => structured<RawSummary>(system, prompt, SummarySchema),
    async runAgent(call) {
      try {
        const stream = client.beta.messages.stream({
          model: MODEL,
          max_tokens: 64000,
          betas: [FALLBACK_BETA],
          fallbacks: "default",
          system: call.system,
          messages: [{ role: "user", content: call.prompt }],
          output_config: { effort: "high" },
        });
        const msg = await stream.finalMessage();
        checkStop(msg);
        const text = msg.content
          .map((b) => (b.type === "text" ? b.text : ""))
          .join("")
          .trim();
        if (!text) throw new Error("Agen tidak mengembalikan teks.");
        return text;
      } catch (err) {
        throw new Error(describeError(err));
      }
    },
  };
}

// One small helper for "ask the model for a JSON object". Returns null on any problem
// (no key, timeout, bad JSON) so callers can fall back to their built-in behaviour.

import { cfg } from "../config.ts";

export async function askJson(system: string, user: unknown, o: { temperature?: number; timeoutMs?: number } = {}): Promise<Record<string, unknown> | null> {
  const c = cfg();
  if (!c.openrouterKey) return null;
  try {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${c.openrouterKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: c.llmModel,
        temperature: o.temperature ?? 0.5,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: typeof user === "string" ? user : JSON.stringify(user) },
        ],
      }),
      signal: AbortSignal.timeout(o.timeoutMs ?? 20_000),
    });
    if (!res.ok) return null;
    const content = String((await res.json())?.choices?.[0]?.message?.content ?? "");
    const parsed = JSON.parse(content.replace(/^```json|```$/g, "").trim());
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

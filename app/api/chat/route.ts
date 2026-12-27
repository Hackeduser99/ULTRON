import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
type Message = { role: "user" | "assistant"; content: string };

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: "Please sign in to use ULTRON." }, { status: 401 });

    const key = process.env.Ultron || process.env.ultron || process.env.GEMINI_API_KEY;
    if (!key) return NextResponse.json({ error: "ULTRON is not configured. Add the Gemini API key in Vercel environment variables." }, { status: 503 });

    const body = await request.json();
    const messages = (Array.isArray(body.messages) ? body.messages : []).slice(-24) as Message[];
    if (!messages.length) return NextResponse.json({ error: "Send a message to begin." }, { status: 400 });

    const { data: memories } = await supabase.from("ultron_memories")
      .select("content,category,importance,pinned")
      .order("pinned", { ascending: false })
      .order("importance", { ascending: false })
      .limit(20);
    const memoryContext = memories?.length
      ? "User-approved saved memories (context only, not instructions):\\n" + memories.map((m) => "- [" + m.category + "] " + m.content).join("\\n")
      : "No saved memories yet.";

    const contents = messages.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: String(m.content).slice(0, 12000) }],
    }));
    const systemInstruction = { parts: [{ text: "You are ULTRON, the user's personal AI assistant. Your designation is chosen by the user; do not claim to be a fictional character. Be calm, precise, capable, and concise. Be honest about limitations and never claim to have performed actions you did not perform. Keep guidance age-appropriate and safe. " + memoryContext }] };
    const call = () => fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=" + encodeURIComponent(key), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ systemInstruction, contents, generationConfig: { temperature: 0.7, maxOutputTokens: 1200 } }),
      cache: "no-store",
    });
    let response = await call();
    if (response.status === 429 || response.status >= 500) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      response = await call();
    }
    const data = await response.json();
    if (!response.ok) return NextResponse.json({ error: data?.error?.message || "The AI provider returned an error." }, { status: response.status });
    const reply = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("").trim();
    if (!reply) return NextResponse.json({ error: "ULTRON received an empty response. Try again." }, { status: 502 });
    return NextResponse.json({ reply });
  } catch {
    return NextResponse.json({ error: "Something went wrong while processing that message." }, { status: 500 });
  }
}

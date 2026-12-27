import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

// Cartesia's Daniel voice: en-US male.
const ULTRON_VOICE_ID =
  process.env.CARTESIA_VOICE_ID || "47c38ca4-5f35-497b-b1a3-415245fb35e1";

function getProviderMessage(raw: string) {
  try {
    const data = JSON.parse(raw);
    if (typeof data?.message === "string") return data.message;
    if (typeof data?.error === "string") return data.error;
    if (typeof data?.detail === "string") return data.detail;
  } catch {
    // Avoid returning arbitrary HTML or untrusted provider payloads.
  }
  return "Cartesia did not return a readable error message.";
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Please sign in to use ULTRON." }, { status: 401 });
    }

    const apiKey = process.env.CARTESIA_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "Cartesia is not configured yet. Add CARTESIA_API_KEY in Vercel project settings." },
        { status: 503 }
      );
    }

    const body = await request.json();
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text) return NextResponse.json({ error: "No text provided." }, { status: 400 });
    if (text.length > 4000) {
      return NextResponse.json({ error: "Voice replies are limited to 4,000 characters." }, { status: 413 });
    }

    const response = await fetch("https://api.cartesia.ai/tts/bytes", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Cartesia-Version": "2026-08-14",
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        model_id: "sonic-3.6",
        transcript: text,
        voice: { mode: "id", id: ULTRON_VOICE_ID },
        output_format: {
          container: "mp3",
          sample_rate: 44100,
          bit_rate: 128000,
        },
      }),
      cache: "no-store",
    });

    if (!response.ok) {
      const details = await response.text();
      const providerMessage = getProviderMessage(details);
      console.error("Cartesia TTS error:", response.status, providerMessage);
      const hint =
        response.status === 401 ? "Check that the Cartesia API key is valid." :
        response.status === 403 ? "Check that the key has permission to use Text to Speech." :
        response.status === 404 ? "Check that the selected Cartesia voice ID exists." :
        response.status === 422 ? "Check the voice, model, and output format settings." :
        response.status === 429 ? "Check your Cartesia credit balance and rate limits." :
        "Check your Cartesia account and API settings.";
      return NextResponse.json(
        { error: `Cartesia error ${response.status}: ${providerMessage} ${hint}` },
        { status: response.status >= 500 ? 502 : response.status }
      );
    }

    return new Response(response.body, {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
        "X-ULTRON-TTS-Provider": "Cartesia",
      },
    });
  } catch (error) {
    console.error("ULTRON speech route error:", error);
    return NextResponse.json({ error: "Unable to generate ULTRON voice right now." }, { status: 500 });
  }
}

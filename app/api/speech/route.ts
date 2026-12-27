import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const DAMIAN_VOICE_ID = "Vep3bcB7LhKa3wfjMiI6";

function getProviderMessage(raw: string) {
  try {
    const data = JSON.parse(raw);
    const detail = data?.detail;
    if (typeof detail === "string") return detail;
    if (typeof detail?.message === "string") return detail.message;
    if (typeof detail?.status === "string") return detail.status;
    if (typeof data?.message === "string") return data.message;
    if (typeof data?.error === "string") return data.error;
  } catch {
    // Provider did not return JSON; avoid exposing an arbitrary HTML error page.
  }
  return "The provider did not return a readable error message.";
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Please sign in to use ULTRON." }, { status: 401 });
    }

    const apiKey = process.env.ELEVENLABS_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "ElevenLabs is not configured yet. Add ELEVENLABS_API_KEY in Vercel project settings." },
        { status: 503 }
      );
    }

    const body = await request.json();
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text) return NextResponse.json({ error: "No text provided." }, { status: 400 });
    if (text.length > 4000) {
      return NextResponse.json({ error: "Voice replies are limited to 4,000 characters." }, { status: 413 });
    }

    const response = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${DAMIAN_VOICE_ID}?output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text,
          model_id: "eleven_turbo_v2_5",
          voice_settings: {
            stability: 0.48,
            similarity_boost: 0.82,
            style: 0.18,
            use_speaker_boost: true,
          },
        }),
        cache: "no-store",
      }
    );

    if (!response.ok) {
      const details = await response.text();
      const providerMessage = getProviderMessage(details);
      console.error("ElevenLabs TTS error:", response.status, providerMessage);
      const hint =
        response.status === 401 ? "Check that the API key is valid." :
        response.status === 403 ? "Check Text to Speech API access and whether this voice is available to your account." :
        response.status === 404 ? "Check that the selected voice ID is available." :
        response.status === 422 ? "Check the selected voice and model compatibility." :
        response.status === 429 ? "Check your ElevenLabs credits, plan limits, and rate limits." :
        "Check the ElevenLabs account and API settings.";
      return NextResponse.json(
        { error: `ElevenLabs error ${response.status}: ${providerMessage} ${hint}` },
        { status: response.status >= 500 ? 502 : response.status }
      );
    }

    return new Response(response.body, {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("ULTRON speech route error:", error);
    return NextResponse.json({ error: "Unable to generate ULTRON voice right now." }, { status: 500 });
  }
}

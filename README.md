# ULTRON

Personal AI workspace built with Next.js and Gemini.

## Project layout
The Vercel project is configured with `src` as its root directory. The Next.js app and package manifest therefore live inside `/src`.

## Environment variables
Set `Ultron` (or `GEMINI_API_KEY`) in the Vercel project environment variables. Never commit API keys.

## Current capabilities
- Gemini-powered chat through a server-side API route
- Responsive dark ULTRON workspace
- Local browser conversation history
- New and delete conversations

Cloud conversations and private memory are the next integration stage; the Supabase tables have been provisioned separately but are not yet connected to this UI.

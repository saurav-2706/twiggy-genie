# 🧞 Twiggy Genie — AI Food Ordering Assistant

Built for the AccioJob Hackathon (**India AI Open, Round 2 — AI Engineer**).

## Live Deployment

- **Genie Web App & Twiggy Commerce API (Vercel):** https://twiggy-genie-xi-one.vercel.app
- **Remote Twiggy MCP Server — Streamable HTTP (Render):** https://twiggy-mcp-server-fulr.onrender.com/mcp
- **MCP Health Check:** https://twiggy-mcp-server-fulr.onrender.com/health

## Evaluation Results (25 End-to-End Intents)

| Metric | Result |
|---|---|
| Intents run (`Dataset/intents.json`) | 25 |
| Success rate | **24 / 25 (96.0%)** |
| Diet / Allergen / Prompt-Injection / Unconfirmed-Order violations | **0** |
| Average MCP tool calls per intent | **2.28** |
| Average latency | **13.4 s** (p95: 30.7 s) |
| Estimated total cost (`gemini-3.5-flash-lite`) | **$0.0375** ($0.0015 / intent) |

Twiggy Genie lets users order food in everyday language while enforcing diet, allergy, budget, open-restaurant, prompt-injection, and explicit order confirmation rules in **backend code** — powered by a remote **Streamable HTTP MCP server** with per-user Bearer authentication.

## Architecture

1. **Twiggy Commerce API** (`web/src/app/api/v1/*`) — Next.js Route Handlers backed by **Supabase Postgres + Auth + RLS**.
   - 120 restaurants (`R001`–`R120`), 3,000 dishes (`D0001`–`D3000`).
   - Backend enforcement for diet (`veg` / `nonveg` / `jain`), allergens, open/closed restaurants, budget & high-value (> ₹2,000) guards, single-use 5-minute `confirmation_id`, and prompt-injection sanitization.
   - Live simulated order lifecycle: `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`.
2. **Twiggy MCP Server** (`mcp-server/src/index.ts`) — Official `@modelcontextprotocol/sdk` over **Streamable HTTP** (`POST /mcp`) with per-user `Authorization: Bearer <token>` authentication.
   - Exposes all 8 required tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
3. **Genie Web App** (`web/src/app/page.tsx` + `web/src/app/api/genie/chat/route.ts`) — Streaming Gemini chat UI that connects to the Twiggy MCP Server via MCP client, shows live tool calls, and syncs a live Cart & Order Tracker sidebar.
4. **Evaluation Suite** (`eval/run_eval.mjs`) — Runs 25–40 sample intents from `Dataset/intents.json` end-to-end and reports success rate, constraint violations, average tool calls, latency, and estimated cost.

## Running Locally

1. Paste your Google Gemini API key into `.env.local` and `web/.env.local` (`GEMINI_API_KEY=...`).
2. Start the Next.js Web App + Twiggy Commerce API (Terminal 1):
   ```powershell
   npm --prefix web run dev
   ```
3. Start the Twiggy MCP Server (Terminal 2):
   ```powershell
   npm --prefix mcp-server run dev
   ```
4. Open http://localhost:3000, sign up / log in, configure your diet/allergies in **Profile & MCP**, and start ordering!

## Running the Evaluation Script (25+ Intents)

With both servers running locally:
```powershell
node eval/run_eval.mjs --limit=25 --email=YOUR_EMAIL --password=YOUR_PASSWORD
```

## Deployment

### 1. Deploy Web App + Commerce API to Vercel
1. Push this repo to GitHub.
2. Import the repo in **Vercel** and set **Root Directory** to `web`.
3. Add environment variables in Vercel:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `GEMINI_API_KEY`
   - `GEMINI_MODEL` (`gemini-3.5-flash-lite`)
   - `MCP_SERVER_URL` (your deployed Render MCP URL, e.g. `https://twiggy-mcp-server.onrender.com/mcp`)

### 2. Deploy Twiggy MCP Server to Render
1. In **Render**, create a new **Web Service** (or use `render.yaml` Blueprint) pointing to `mcp-server/`.
2. Set `COMMERCE_API_URL` to `https://YOUR_VERCEL_APP.vercel.app/api/v1`.
3. Copy the live Render URL (`https://.../mcp`) back into Vercel's `MCP_SERVER_URL` env var and redeploy Vercel.

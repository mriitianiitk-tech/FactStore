# Fact Store — 0 ms Spotlight App (React + Vite + Supabase + Netlify)

Ultra-fast personal lookup app for numerical specs, dimensions, dates, limits, and tolerances. Pairs with the `fact-store-extractor` Gemini skill for one-paste JSON bulk capture and preserves revision history when facts are superseded.

## 5-Minute Setup

### 1. Create Supabase Database
1. Create a free Supabase project (recommended region: **Mumbai `ap-south-1`**).
2. Open **SQL Editor**, paste the contents of `supabase/schema.sql`, and click **Run**.
3. Go to **Project Settings -> API** and copy your **Project URL** and **anon public key**.

### 2. Run Locally (Optional)
```bash
npm install
cp .env.example .env.local
# Add your VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local
npm run dev
```

### 3. Deploy to Netlify
1. Push this folder to a GitHub repository (or connect directly in Netlify).
2. Netlify reads `netlify.toml` automatically (`npm run build`, publish `dist`).
3. In Netlify **Site Settings -> Environment variables**, add:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Deploy! (You can also configure or switch Supabase credentials at runtime from the in-app **Settings** modal.)

## Daily Workflow
- **Capture:** Upload any PDF, circular, or mod sheet to Gemini and trigger `fact-store-extractor`. Copy the JSON output, click **Bulk JSON** in the app, and paste. Matching active facts are auto-flagged to supersede old values while keeping history.
- **Lookup:** Press `/` or `Cmd/Ctrl+K`, type any entity or alias (e.g., `BLW area`, `panto height`, `bogie wb`), and hit `Enter` to copy the value in 0 ms.

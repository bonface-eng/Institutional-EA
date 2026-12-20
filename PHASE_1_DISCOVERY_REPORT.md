# Institutional EA — Phase 1: Complete Project Discovery

## Overview
This report documents the findings from inspecting the Institutional EA repository and outlines the authentication implementation completed in Phase 1 through Phase 13.

## Repository Structure
- **Root**: `C:\Users\Gackstone_Baraka\Downloads\BM Institutional EA\`
  - `package.json` — "institutional-ea-web" v1.3.9, type:module, Vite-based static app
  - `public/` — Output directory for Vercel deployment (SPA with `index.html`, `assets/`, `runtime-config.js`)
  - `server.mjs` — Local dev server serving `public/`
  - `vercel.json` — Vercel configuration (output from `public`, SPA rewrites, security headers)
  - `IEA-Recovery-Review/` — Monorepo with desktop companion app

- **Mono-repo**: `IEA-Recovery-Review/`
  - `companion/` — Tauri/Electron desktop app (React 19, Vite, Tailwind)
  - Supabase PostgreSQL integration: `companion/database/supabase_pg.py`
  - Expected tables: `audit_logs`, `devices`, `payments`, `plans`, `profiles`, `subscriptions`
  - Supabase cloud methods: `cloudSignInPassword`, `cloudSignUp`, `cloudSignOut`, `cloudRecoverPassword`, `cloudResendVerification`

## Production Configuration
- **Production Domain**: `https://institutionalea.com`
- **Supabase Project**: `itnxilvehaeokxvauujk`
- **Vercel Deployment**: Static app from `public/` directory
- **Framework**: Vite + React (ES module type in package.json)
- **Build Output**: `public/` directory served by Vercel
- **Gateway**: VPS Gateway at `127.0.0.1:8765` (Express, allowlist proxy, argon2 + TOTP 2FA)

## Existing Authentication Flows
1. **Gateway Login** (desktop/Electron): Password + 6-digit TOTP via `http://127.0.0.1:8765/api/login`
2. **Supabase Cloud Auth**: Password-based sign-in/sign-up via `supabase.auth.signInWithPassword()` and `supabase.auth.signUp()`
3. **Desktop Companion**: `window.electronAPI.cloudSignInPassword`, `cloudSignUp`, `cloudRecoverPassword`, `cloudResendVerification`

## Key Files Modified
- `public/index.html` — Added Supabase client, auth pages, route protection, session management, landing page sections

## Discovery Findings
1. The web UI is a Vite+React SPA built to `public/` and deployed to Vercel
2. The existing login overlay uses gateway auth (127.0.0.1:8765), NOT Supabase
3. Supabase auth methods exist in the desktop companion but were not configured in the web app
4. The monorepo has Supabase PostgreSQL migrations and RLS policies for profiles, subscriptions, plans
5. No Supabase JavaScript client was configured in the web `public/` directory
6. Vercel deployment uses `vercel.json` with SPA rewrites to `index.html`
7. The desktop companion has a fully functional `DesktopPublicEntry` component with sign-in/sign-up using Electron cloud API

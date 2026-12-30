# Manatec Mobility — Website Redesign & FMS Portal

Responsive redesign of **https://fms.tyremate.net/** built with **React + TypeScript + Tailwind CSS**, a lightweight **Node.js + TypeScript** API stub, and a multi-organisation **Supabase PostgreSQL + RLS** schema.

## What Is Included
- **Public Corporate Website (`/`):**
  - Sticky header with genuine Manatec Mobility logo, supplied React Bits **`GooeyNav`** navigation, responsive mobile drawer, and **`SpecularButton`** Log In action.
  - Hero section over the official aerial highway image with supplied **`DotGrid`** WebGL2 background and **`SpecularButton`** video trigger opening the official YouTube overview (`https://www.youtube.com/watch?v=NKSeMiOzQ-I`).
  - Preserved **About Us**, **Services** (6 supplied **`HoloCard`** items with local Manatec-themed PNG cards), **Request for Demo** CTA, **Features**, **Contact** (Google Maps embed, address, email, phone, working form), and **Footer** with real social links.
- **Distinct FMS Portal (`/login` & `/dashboard`):**
  - Modernized **Owner's Sign-In**, **Forgot Password**, and **Owner Sign-Up** (with **Fleet Owners Manager Contact Details** modal: add, toggle notification, remove) plus Google Play TyreMate badge.
  - Clearly labelled **Demo Preview Dashboard** showing sample TPMS readings, sample alerts, and the 5-tier RBAC hierarchy.
- **Backend & Database:**
  - `server/index.ts` — minimal Node.js + TypeScript HTTP server (`GET /api/health`, `POST /api/contact`).
  - `supabase/schema.sql` — PostgreSQL schema & RLS policies enforcing `platform_admin → org_admin → branch_manager → fleet_manager → operator_viewer`.
  - `.env.example` — environment variable names only (no secrets).

## Demo / Placeholder Notice
No live backend, database, email, or customer API credentials were provided.
- Live vehicle tracking, TPMS sensor streams, email/SMS alerts, and Supabase Auth are **not connected**.
- Dashboard metrics and alerts are clearly labelled **demo data**.
- Contact form submits to `POST /api/contact` and falls back to an honest demo notice if no backend is running.

## How to Run Locally
1. Install Node.js 20+ (LTS) if not already installed.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env` and fill in your Supabase / SMTP values when ready.
4. Start the frontend:
   ```bash
   npm run dev
   ```
5. Optional — start the API stub in a second terminal:
   ```bash
   npm run server
   ```
6. Build & typecheck:
   ```bash
   npm run build
   ```

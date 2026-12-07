# Mighty Stone App

React + TypeScript + Vite application scaffold for Mighty Stone.

## Implemented Baseline
- projects
- todos
- hr
- announcements
- Firebase auth context (Google sign-in)
- Role-based route protection
- App shell layout and starter pages

## Local Setup
1. Install Node.js 20+ and ensure npm is available in PATH.
2. In this folder, run: npm install
3. Copy .env.example to .env and fill Firebase values.
4. Run: npm run dev

## Important Files
- src/firebase/config.ts
- src/core/hooks/useAuth.tsx
- src/routes/app-routes.tsx
- src/routes/ProtectedRoute.tsx

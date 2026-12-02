# ClipPilot AI

**ClipPilot AI** is an AI-powered short-form video clipping, captioning, and multi-format export platform built for creators, podcasters, educators, and media teams. It turns long-form videos into ranked, captioned short clips tailored for YouTube Shorts, Instagram Reels, Square feeds, and Landscape highlights.

---

## System Architecture

ClipPilot AI follows a full-stack web architecture:

- **Frontend (`src/`)**: React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + Progressive Web App (`public/manifest.webmanifest`, `public/sw.js`).
- **Backend (`server.ts`, `server/`)**: Express + TypeScript (`tsx`) serving:
  - Firebase ID token verification & ownership guards (`server/middleware/auth.ts`)
  - Large-file resumable uploads to Firebase Storage or Google Cloud Storage (`server/routes/api.ts`, `server/services/storageService.ts`)
  - FFmpeg preprocessing, probing, audio extraction, frame previewing, smart cropping, and H.264/AAC MP4 rendering (`server/services/videoPreprocessor.ts`, `server/services/videoRenderService.ts`)
  - Multilingual ASS/SRT/VTT caption generation (`server/services/captionService.ts`) supporting English, Hindi (`Noto Sans Devanagari`), and Malayalam (`Noto Sans Malayalam`)
  - Official `@google/genai` multimodal transcription, moment detection, clip scoring, AI clip assistant, and social copy generation (`server/services/transcriptionService.ts`, `server/services/momentDetectionService.ts`, `server/services/clipAssistantService.ts`)
  - Non-blocking background analysis & export job queues (`server/services/jobManager.ts`) + bulk ZIP streaming via `jszip`
- **Database & Auth**: Firebase Authentication (Email/Password with verification + Google Sign-In) & Cloud Firestore (`firestore.rules`, `firebase-blueprint.json`).

---

## Required Environment Variables

Create a `.env` file (or configure Cloud Run secrets/variables) using `.env.example` as a template. **Never commit secrets.**

| Variable | Required | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Yes (for AI) | Server-side Google Gemini API key used strictly by backend services (`@google/genai`). Never exposed to browser clients. |
| `APP_URL` | Recommended | Public base URL of the running application (e.g., `https://your-service.run.app`). |
| `GEMINI_MODEL` | Optional | Default Gemini model ID for multimodal analysis (overridable by admin settings). |
| `GEMINI_TRANSCRIBE_MODEL` | Optional | Gemini model ID used for chunked speech transcription. |
| `GCS_BUCKET_NAME` | Optional | Google Cloud Storage bucket for direct resumable uploads & artifacts (falls back to Firebase Storage / local artifact cache when configured). |
| `MAX_UPLOAD_SIZE_MB` | Optional | Maximum allowed single video upload size in MB (default `2048`). |
| `CHUNK_SIZE_MB` | Optional | Resumable upload chunk size in MB (default `8`). |
| `ARTIFACT_SIGNING_SECRET` | Recommended in Prod | Secret for signing short-lived `/api/artifacts/*` URLs. |
| `ADMIN_EMAILS` | Optional | Comma-separated verified administrator emails permitted to edit global AI settings. |
| `CLOUD_TASKS_QUEUE` | Optional | Google Cloud Tasks queue name when running distributed workers (`cloud_tasks` mode). |
| `CLOUD_TASKS_LOCATION` | Optional | GCP region for Cloud Tasks (e.g., `us-central1`). |
| `GCP_PROJECT_ID` | Optional | GCP project ID for GCS / Cloud Tasks integration. |

---

## Setup Guides

### 1. Gemini AI Configuration
1. Generate a Gemini API key in Google AI Studio.
2. Set `GEMINI_API_KEY` as a server environment variable or secret.
3. Optional: Configure `GEMINI_MODEL` and `GEMINI_TRANSCRIBE_MODEL`, or sign in as a verified administrator to adjust models and quotas in **Dashboard → Settings**.

### 2. Firebase Auth, Firestore & Storage
1. Ensure Firebase Authentication has **Email/Password** and **Google** providers enabled in Firebase Console.
2. Deploy `firestore.rules` to enforce user ownership and immutable field constraints across `users`, `projects`, `clips`, `jobs`, and `exports`.
3. Enable Firebase Storage (or configure `GCS_BUCKET_NAME`) and configure CORS to allow `PUT`, `GET`, and `POST` from your `APP_URL` origin.

### 3. FFmpeg, LibASS & Malayalam Fonts
The backend relies on `ffmpeg`, `ffprobe`, and `libass` with system fontconfig support:
- **Local / Debian / Ubuntu / Cloud Run Container**:
  ```bash
  apt-get update && apt-get install -y ffmpeg fonts-noto-core fonts-noto-extra
  ```
- **Malayalam & Indic Script Rendering**: Installing `fonts-noto-core` / `fonts-noto-extra` provides `Noto Sans Malayalam` and `Noto Sans Devanagari` so FFmpeg's `ass` subtitle filter burns Malayalam and Hindi characters cleanly without missing glyphs. The web UI also loads `Noto Sans Malayalam` via Google Fonts (`index.html`) for live caption previews.

### 4. Required Google Cloud APIs (Production)
When deploying to Google Cloud:
- **Cloud Run Admin API** (`run.googleapis.com`)
- **Cloud Storage API** (`storage.googleapis.com`)
- **Cloud Firestore API** (`firestore.googleapis.com`)
- **Generative Language API** (`generativelanguage.googleapis.com`)
- **Cloud Tasks API** (`cloudtasks.googleapis.com`, optional for distributed job queues)

---

## Local Development

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure `.env` with `GEMINI_API_KEY` (and optional GCS / Firebase overrides).
3. Run unit & FFmpeg pipeline tests:
   ```bash
   npx --yes tsx --test src/utils/validation.test.ts src/utils/subtitleHelpers.test.ts server/services/captionService.test.ts server/services/videoRenderService.test.ts
   ```
4. Start the full-stack server on port `3000`:
   ```bash
   npm run dev
   ```
5. Build & lint production bundle:
   ```bash
   npm run lint
   npm run build
   npm start
   ```

---

## Production Cloud Run Deployment

1. Build the frontend bundle and ensure `ffmpeg` + Noto fonts are installed in the runtime image.
2. Set Cloud Run container port to `3000` (or `PORT` environment variable), minimum memory `2Gi`–`4Gi`, CPU `2+` for smooth FFmpeg transcoding, and request timeout `900s` for long exports.
3. Mount or inject `GEMINI_API_KEY` and `ARTIFACT_SIGNING_SECRET` via Cloud Run Secret Manager.
4. Set `GCS_BUCKET_NAME` so uploaded source videos and rendered clips persist across stateless container restarts.

---

## Known Limitations & Cost Considerations

- **Ephemeral Container Disk**: Local worker job caches (`/tmp/clippilot-jobs`) are cleaned up periodically and do not persist across container restarts unless `GCS_BUCKET_NAME` or Firebase Storage is active.
- **CPU-Bound Video Transcoding**: FFmpeg H.264 re-renders and exports scale with clip count, resolution (`1080×1920`), FPS (`60fps`), and CRF quality. On Cloud Run, higher-CPU instances significantly reduce export latency.
- **Gemini Multimodal Token Usage**: Long videos are chunked (`chunkDurationSeconds`, default 600s) before transcription and moment detection to keep requests bounded and avoid single-call payload limits. Keep `maxClipsPerJob` and `chunkDurationSeconds` tuned to control AI API costs.
- **Browser Playback vs Download Formats**: Source videos upload directly to Cloud Storage; downloaded bulk ZIP archives only package completed rendered MP4 clips (and matching `.srt` tracks).

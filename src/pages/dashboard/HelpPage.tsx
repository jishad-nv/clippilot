import React from 'react';
import { BookOpen, HardDrive, KeyRound, Layers } from 'lucide-react';

export const HelpPage: React.FC = () => {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
          Help & Support
        </h1>
        <p className="mt-1 text-sm text-[#94A3B8]">
          Setup reference for Firebase Authentication, Cloud Storage uploads, and Phase 2 clipping.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="rounded-xl border border-white/10 bg-[#121626] p-6">
          <div className="flex items-center gap-2.5 text-[#38BDF8]">
            <HardDrive className="h-5 w-5" />
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              1. Cloud Video Storage Setup
            </h2>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-[#94A3B8]">
            ClipPilot AI supports both Firebase Storage and Google Cloud Storage resumable uploads.
            If an upload fails with a storage configuration error:
          </p>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-xs leading-relaxed text-[#94A3B8]">
            <li>
              In the Firebase Console, open <strong className="text-[#F8FAFC]">Storage</strong> and
              initialize the default bucket for your project.
            </li>
            <li>
              Configure Storage Security Rules so authenticated users can read/write inside{' '}
              <code className="font-mono-tabular text-[#F8FAFC]">
                users/{'{uid}'}/projects/{'{projectId}'}/
              </code>
              .
            </li>
            <li>
              Alternatively, set <code className="font-mono-tabular text-[#F8FAFC]">GCS_BUCKET_NAME</code>{' '}
              in your server environment with CORS enabled for this origin.
            </li>
          </ul>
        </section>

        <section className="rounded-xl border border-white/10 bg-[#121626] p-6">
          <div className="flex items-center gap-2.5 text-[#8B5CF6]">
            <KeyRound className="h-5 w-5" />
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              2. Enabling Email & Password Sign-In
            </h2>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-[#94A3B8]">
            Google Sign-In works immediately. To enable Email & Password registration and password
            reset:
          </p>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-xs leading-relaxed text-[#94A3B8]">
            <li>
              Open the Firebase Console for your project and select{' '}
              <strong className="text-[#F8FAFC]">Authentication → Sign-in method</strong>.
            </li>
            <li>
              Enable <strong className="text-[#F8FAFC]">Email/Password</strong> and save.
            </li>
            <li>
              New email sign-ups receive a verification link; once verified, all Firestore project
              and clip operations unlock automatically.
            </li>
          </ul>
        </section>

        <section className="rounded-xl border border-white/10 bg-[#121626] p-6">
          <div className="flex items-center gap-2.5 text-[#38BDF8]">
            <BookOpen className="h-5 w-5" />
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              3. Supported Video Formats & Limits
            </h2>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-[#94A3B8]">
            Uploads accept <strong className="text-[#F8FAFC]">MP4, MOV, WEBM, and M4V</strong>{' '}
            files. Maximum file size is governed by{' '}
            <code className="font-mono-tabular text-[#F8FAFC]">MAX_UPLOAD_SIZE_MB</code> on the
            backend (2048 MB by default).
          </p>
        </section>

        <section className="rounded-xl border border-white/10 bg-[#121626] p-6">
          <div className="flex items-center gap-2.5 text-[#8B5CF6]">
            <Layers className="h-5 w-5" />
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              4. Phase 2 AI & FFmpeg Pipeline
            </h2>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-[#94A3B8]">
            Clicking <strong className="text-[#F8FAFC]">Analyze My Video</strong> validates your
            configuration, generates the target FFmpeg crop/scale filter plan, and creates a{' '}
            <code className="font-mono-tabular text-[#F8FAFC]">queued_phase2</code> job in
            Firestore. Automated AI highlight extraction and FFmpeg rendering workers connect in
            Phase 2 without requiring re-uploads.
          </p>
        </section>
      </div>
    </div>
  );
};

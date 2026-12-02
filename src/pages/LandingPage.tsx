import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Clapperboard,
  Film,
  FolderKanban,
  Layers,
  Menu,
  Scissors,
  ShieldCheck,
  Subtitles,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { BrandLogo } from '../components/BrandLogo';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { useAuth } from '../contexts/AuthContext';

const HERO_WORKSPACE_IMG = '/src/assets/images/hero_studio_workspace_1796207882673.jpg';
const SOURCE_PODCAST_IMG = '/src/assets/images/source_podcast_interview_1796207882035.jpg';
const CLIP_PODCAST_IMG = '/src/assets/images/clip_vertical_podcast_1796207882050.jpg';
const CLIP_CREATOR_IMG = '/src/assets/images/clip_vertical_creator_1796207883237.jpg';

const VIDEO_CATEGORIES = [
  'Podcasts',
  'Interviews',
  'YouTube Videos',
  'Gaming Sessions',
  'Educational Lectures',
  'Business Discussions',
  'Motivational Speeches',
  'Wedding & Event Videos',
];

const EXAMPLE_PLANS = [
  {
    name: 'Creator Starter',
    audience: 'For solo podcasters & channels',
    price: '$0',
    cadence: '/ month (Example Plan)',
    limits: [
      'Up to 3 source projects stored',
      'Max 500 MB per resumable upload',
      '9:16, 16:9 & 1:1 target presets',
      'Manual timeline marker editor',
    ],
    cta: 'Start Free Workspace',
    featured: false,
  },
  {
    name: 'Studio Pro',
    audience: 'For weekly video creators & editors',
    price: '$29',
    cadence: '/ month (Example Plan)',
    limits: [
      'Unlimited active video projects',
      'Configurable up to 2 GB per upload',
      'Phase 2 AI moment detection queue',
      'English, Malayalam & Hindi captions',
    ],
    cta: 'Explore Studio Pro',
    featured: true,
  },
  {
    name: 'Agency Team',
    audience: 'For production houses & agencies',
    price: '$79',
    cadence: '/ month (Example Plan)',
    limits: [
      'Dedicated cloud bucket integration',
      'Up to 10 GB raw footage uploads',
      'Batch multi-platform Shorts & Reels',
      'Priority FFmpeg rendering queue',
    ],
    cta: 'Open Team Workspace',
    featured: false,
  },
];

export const LandingPage: React.FC = () => {
  const { user } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeClipIndex, setActiveClipIndex] = useState(0);

  const previewClips = [
    {
      title: 'The 3-Second Hook Framework',
      range: '04:12 - 04:57',
      duration: '45s',
      platform: 'YouTube Shorts',
      ratio: '9:16 Vertical',
      image: CLIP_PODCAST_IMG,
    },
    {
      title: 'Why Retention Beats Reach',
      range: '18:05 - 18:35',
      duration: '30s',
      platform: 'Instagram Reels',
      ratio: '9:16 Vertical',
      image: CLIP_CREATOR_IMG,
    },
    {
      title: 'Studio Mic & Lighting Breakdown',
      range: '31:40 - 32:40',
      duration: '60s',
      platform: 'YouTube Shorts',
      ratio: '9:16 Vertical',
      image: SOURCE_PODCAST_IMG,
    },
  ];

  return (
    <div className="min-h-screen bg-[#0B0D17] text-[#F8FAFC]">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0B0D17]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 py-4 sm:px-6 lg:px-8">
          <Link to="/" className="whitespace-nowrap shrink-0">
            <BrandLogo />
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#94A3B8]"
          >
            <a href="#features" className="hover:text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#workflow" className="hover:text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0">
              How It Works
            </a>
            <a href="#platforms" className="hover:text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0">
              Platforms
            </a>
            <a href="#pricing" className="hover:text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0">
              Pricing
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <Link
              to={user ? '/dashboard' : '/auth'}
              className="hidden sm:inline-flex items-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2 text-sm font-medium text-[#F8FAFC] hover:bg-[#7C3AED] transition-colors whitespace-nowrap shrink-0"
            >
              {user ? 'Open Dashboard' : 'Get Started'}
              <ArrowRight className="h-4 w-4" />
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-[#121626] text-[#F8FAFC] md:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-white/10 bg-[#121626] px-4 py-4 md:hidden">
            <nav className="flex flex-col gap-3 text-sm font-medium text-[#94A3B8]">
              <a
                href="#features"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2 hover:text-[#F8FAFC]"
              >
                Features
              </a>
              <a
                href="#workflow"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2 hover:text-[#F8FAFC]"
              >
                How It Works
              </a>
              <a
                href="#platforms"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2 hover:text-[#F8FAFC]"
              >
                Platforms
              </a>
              <a
                href="#pricing"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2 hover:text-[#F8FAFC]"
              >
                Pricing
              </a>
              <Link
                to={user ? '/dashboard' : '/auth'}
                onClick={() => setMobileMenuOpen(false)}
                className="mt-2 inline-flex items-center justify-center gap-2 rounded-lg bg-[#8B5CF6] px-4 py-2.5 text-sm font-medium text-[#F8FAFC]"
              >
                {user ? 'Open Dashboard' : 'Get Started'}
              </Link>
            </nav>
          </div>
        )}
      </header>

      <main>
        {/* Hero Section */}
        <section className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6 lg:px-8 lg:pt-20">
          <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
            <div className="flex flex-col justify-center lg:col-span-6">
              <p className="text-sm font-medium text-[#38BDF8]">
                AI Video Repurposing Studio · Built for Creators & Teams
              </p>
              <h1
                className="mt-4 font-display text-4xl font-bold tracking-tight text-[#F8FAFC] sm:text-5xl lg:text-[3.5rem] lg:leading-[1.08]"
                style={{ textWrap: 'balance' }}
              >
                Turn Long Videos Into Short, Powerful Moments.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-[#94A3B8] sm:text-lg">
                Upload podcasts, interviews, lectures, or gaming streams directly to secure cloud
                storage. Configure aspect ratios, clip lengths, and multilingual captions in one
                unified workflow designed for YouTube Shorts and Instagram Reels.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <Link
                  to={user ? '/dashboard' : '/auth'}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#8B5CF6] px-6 py-3 text-sm font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] transition-colors whitespace-nowrap shrink-0"
                >
                  Get Started
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to={user ? '/dashboard/new' : '/auth?redirect=/dashboard/new'}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#121626] px-6 py-3 text-sm font-semibold text-[#F8FAFC] hover:border-[#38BDF8]/60 transition-colors whitespace-nowrap shrink-0"
                >
                  <Upload className="h-4 w-4 text-[#38BDF8]" />
                  Upload Video
                </Link>
              </div>

              <div className="mt-10 grid grid-cols-3 gap-3 border-t border-white/10 pt-6 sm:gap-6">
                <div>
                  <p className="font-mono-tabular text-base font-semibold text-[#F8FAFC] whitespace-nowrap sm:text-xl">
                    4 Formats
                  </p>
                  <p className="mt-1 text-xs text-[#94A3B8]">MP4 · MOV · WEBM · M4V</p>
                </div>
                <div>
                  <p className="font-mono-tabular text-base font-semibold text-[#F8FAFC] whitespace-nowrap sm:text-xl">
                    3 Ratios
                  </p>
                  <p className="mt-1 text-xs text-[#94A3B8]">9:16 · 16:9 · 1:1</p>
                </div>
                <div>
                  <p className="font-mono-tabular text-base font-semibold text-[#F8FAFC] whitespace-nowrap sm:text-xl">
                    Resumable
                  </p>
                  <p className="mt-1 text-xs text-[#94A3B8]">Streaming cloud uploads</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[340px] overflow-hidden rounded-xl border border-white/10 bg-[#121626]">
                <img
                  src={HERO_WORKSPACE_IMG}
                  alt="ClipPilot AI dark studio video timeline workstation"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D17]/90 via-[#0B0D17]/20 to-transparent" />
                <div className="absolute bottom-5 left-5 right-5 flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-[#38BDF8]">Workspace Preview</p>
                    <p className="mt-1 text-base font-semibold text-[#F8FAFC]">
                      Resumable cloud ingest & vertical framing studio
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Animated Long-to-Short Product Preview */}
          <div className="mt-16 rounded-xl border border-white/10 bg-[#121626] p-6 sm:p-8">
            <div className="flex flex-col justify-between gap-4 border-b border-white/10 pb-6 md:flex-row md:items-end">
              <div>
                <p className="text-xs font-medium text-[#38BDF8]">Visual Pipeline Example</p>
                <h2 className="mt-1 font-display text-2xl font-bold text-[#F8FAFC]">
                  One long recording, structured into short-form assets
                </h2>
              </div>
              <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
                <span>Source: 42:18 Episode</span>
                <span aria-hidden="true">·</span>
                <span>Target: 9:16 Vertical Shorts</span>
              </div>
            </div>

            <div className="mt-8 grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
              {/* Source 16:9 Card */}
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.35 }}
                className="lg:col-span-5"
              >
                <div className="overflow-hidden rounded-lg border border-white/10 bg-[#0B0D17]">
                  <div className="relative aspect-video overflow-hidden">
                    <img
                      src={SOURCE_PODCAST_IMG}
                      alt="Long-form podcast studio interview recording"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                    <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-xs text-[#F8FAFC]">
                      <span>Founder_Podcast_Ep14.mp4</span>
                      <span className="font-mono-tabular">42:18</span>
                    </div>
                  </div>

                  {/* Interactive Timeline Segment Scrubber */}
                  <div className="p-4">
                    <div className="flex items-center justify-between text-xs text-[#94A3B8]">
                      <span>Detected Highlight Ranges (Example Output)</span>
                      <span className="font-mono-tabular">3 Segments</span>
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-2">
                      {previewClips.map((clip, idx) => (
                        <button
                          key={clip.title}
                          type="button"
                          onClick={() => setActiveClipIndex(idx)}
                          className={`rounded-md border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                            activeClipIndex === idx
                              ? 'border-[#8B5CF6] bg-[#8B5CF6]/15 text-[#F8FAFC]'
                              : 'border-white/10 bg-[#121626] text-[#94A3B8] hover:text-[#F8FAFC]'
                          }`}
                        >
                          <div className="font-mono-tabular text-[11px]">{clip.range}</div>
                          <div className="mt-0.5 truncate text-xs font-medium">{clip.duration}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </motion.div>

              {/* Flow Connector */}
              <div className="flex items-center justify-center lg:col-span-1">
                <motion.div
                  key={activeClipIndex}
                  initial={{ scale: 0.9, opacity: 0.7 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.25 }}
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-[#8B5CF6]/40 bg-[#8B5CF6]/15 text-[#38BDF8]"
                >
                  <Scissors className="h-5 w-5" />
                </motion.div>
              </div>

              {/* 3 Short Clips Output */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:col-span-6">
                {previewClips.map((clip, idx) => {
                  const isActive = activeClipIndex === idx;
                  return (
                    <motion.button
                      key={clip.title}
                      type="button"
                      onClick={() => setActiveClipIndex(idx)}
                      whileHover={{ y: -3 }}
                      transition={{ duration: 0.16 }}
                      className={`group overflow-hidden rounded-lg border text-left transition-colors cursor-pointer ${
                        isActive
                          ? 'border-[#38BDF8] bg-[#0B0D17]'
                          : 'border-white/10 bg-[#0B0D17] hover:border-white/25'
                      }`}
                    >
                      <div className="relative aspect-[9/14] overflow-hidden bg-[#121626]">
                        <img
                          src={clip.image}
                          alt={clip.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                        <div className="absolute bottom-3 left-3 right-3">
                          <p className="text-[11px] font-medium text-[#38BDF8]">
                            {clip.platform} · {clip.duration}
                          </p>
                          <p className="mt-1 line-clamp-2 text-xs font-semibold text-[#F8FAFC]">
                            {clip.title}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 px-3 py-2 text-[11px] text-[#94A3B8]">
                        <span className="font-mono-tabular whitespace-nowrap">{clip.range.replace(' - ', '–')}</span>
                        <span className="whitespace-nowrap">{clip.ratio.split(' ')[0]}</span>
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Features Section (Asymmetric Grid) */}
        <section id="features" className="border-t border-white/10 py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-sm font-medium text-[#38BDF8]">Platform Architecture</p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#F8FAFC]">
                Built for large-file video workflows from the ground up
              </h2>
              <p className="mt-3 text-base text-[#94A3B8]">
                Every upload streams directly to cloud storage without exhausting browser memory,
                paired with strict per-user Firestore isolation.
              </p>
            </div>

            <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-6">
              <div className="rounded-xl border border-white/10 bg-[#121626] p-7 md:col-span-4">
                <Upload className="h-6 w-6 text-[#38BDF8]" />
                <h3 className="mt-4 font-display text-xl font-semibold text-[#F8FAFC]">
                  Resumable Cloud Video Uploads
                </h3>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#94A3B8]">
                  Drag and drop MP4, MOV, WEBM, or M4V recordings. ClipPilot AI probes video
                  duration locally from file metadata without buffering the whole video in RAM,
                  tracks live byte-level upload progress, and supports instant cancellation or retry.
                </p>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#121626] p-7 md:col-span-2">
                <ShieldCheck className="h-6 w-6 text-[#8B5CF6]" />
                <h3 className="mt-4 font-display text-xl font-semibold text-[#F8FAFC]">
                  Isolated User Libraries
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
                  Firebase Authentication and hardened Firestore security rules ensure every project,
                  clip, and processing job is strictly private to your account.
                </p>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#121626] p-7 md:col-span-2">
                <Subtitles className="h-6 w-6 text-[#38BDF8]" />
                <h3 className="mt-4 font-display text-xl font-semibold text-[#F8FAFC]">
                  Multilingual Caption Specs
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
                  Configure English, Malayalam, Hindi, or custom caption languages alongside
                  target clip durations before queuing analysis.
                </p>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#121626] p-7 md:col-span-4">
                <Layers className="h-6 w-6 text-[#8B5CF6]" />
                <h3 className="mt-4 font-display text-xl font-semibold text-[#F8FAFC]">
                  Phase 2 AI Moment Detection & FFmpeg Pipeline Ready
                </h3>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#94A3B8]">
                  Project metadata, target aspect ratios (9:16, 16:9, 1:1), and FFmpeg crop filter
                  specs are structured in Firestore and backend APIs so Phase 2 AI clipping workers
                  execute seamlessly without re-uploading your source footage.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="workflow" className="border-t border-white/10 py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-sm font-medium text-[#38BDF8]">How It Works</p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#F8FAFC]">
                Three disciplined steps from raw footage to short clips
              </h2>
            </div>

            <div className="mt-12 grid grid-cols-1 gap-8 md:grid-cols-3">
              <div className="border-t border-white/15 pt-6">
                <p className="font-mono-tabular text-sm font-semibold text-[#8B5CF6]">01. Upload</p>
                <h3 className="mt-3 font-display text-lg font-semibold text-[#F8FAFC]">
                  Stream your source video
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
                  Select any MP4, MOV, WEBM, or M4V recording. File size limits are enforced by your
                  backend configuration with live resumable progress.
                </p>
              </div>

              <div className="border-t border-white/15 pt-6">
                <p className="font-mono-tabular text-sm font-semibold text-[#38BDF8]">02. Configure</p>
                <h3 className="mt-3 font-display text-lg font-semibold text-[#F8FAFC]">
                  Define platform & clip rules
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
                  Choose YouTube Shorts or Instagram Reels, clip duration (15s to custom), aspect
                  ratio, caption language, and target number of clips.
                </p>
              </div>

              <div className="border-t border-white/15 pt-6">
                <p className="font-mono-tabular text-sm font-semibold text-[#8B5CF6]">03. Queue & Refine</p>
                <h3 className="mt-3 font-display text-lg font-semibold text-[#F8FAFC]">
                  Queue Phase 2 clipping or mark manually
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
                  Submit your project to the Phase 2 AI + FFmpeg pipeline queue, or inspect your
                  uploaded video directly inside the Clip Editor.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Supported Platforms & Video Categories */}
        <section id="platforms" className="border-t border-white/10 py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 gap-12 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <p className="text-sm font-medium text-[#38BDF8]">Supported Outputs & Content</p>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#F8FAFC]">
                  Built for every long-form format and vertical feed
                </h2>
                <p className="mt-4 text-sm leading-relaxed text-[#94A3B8]">
                  Whether you record weekly two-hour studio podcasts or capture wedding speeches and
                  gaming highlights, ClipPilot AI preserves your source footage and adapts target
                  framing cleanly.
                </p>
                <div className="mt-8 grid grid-cols-2 gap-4">
                  <div className="rounded-xl border border-white/10 bg-[#121626] p-5">
                    <Clapperboard className="h-5 w-5 text-[#8B5CF6]" />
                    <p className="mt-3 font-display text-base font-semibold text-[#F8FAFC]">
                      YouTube Shorts
                    </p>
                    <p className="mt-1 text-xs text-[#94A3B8]">9:16 Vertical · Up to 60s</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-[#121626] p-5">
                    <Film className="h-5 w-5 text-[#38BDF8]" />
                    <p className="mt-3 font-display text-base font-semibold text-[#F8FAFC]">
                      Instagram Reels
                    </p>
                    <p className="mt-1 text-xs text-[#94A3B8]">9:16 Vertical · Custom hooks</p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:col-span-7">
                {VIDEO_CATEGORIES.map((category) => (
                  <div
                    key={category}
                    className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#121626] p-5"
                  >
                    <Video className="h-4 w-4 text-[#38BDF8]" />
                    <p className="mt-6 text-sm font-semibold text-[#F8FAFC]">{category}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Pricing Section (Clearly Marked Example Plans) */}
        <section id="pricing" className="border-t border-white/10 py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
              <div>
                <p className="text-sm font-medium text-[#38BDF8]">
                  Example Plans · Informational Only (No Billing Active)
                </p>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#F8FAFC]">
                  Transparent capacity tiers for future production scale
                </h2>
              </div>
              <p className="text-xs text-[#94A3B8]">
                These are illustrative SaaS plan examples. Payment processing is not enabled.
              </p>
            </div>

            <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-3">
              {EXAMPLE_PLANS.map((plan) => (
                <div
                  key={plan.name}
                  className={`flex flex-col justify-between rounded-xl border p-7 ${
                    plan.featured
                      ? 'border-[#8B5CF6] bg-[#121626]'
                      : 'border-white/10 bg-[#121626]'
                  }`}
                >
                  <div>
                    <p className="text-xs font-medium text-[#38BDF8]">{plan.audience}</p>
                    <h3 className="mt-2 font-display text-xl font-bold text-[#F8FAFC]">
                      {plan.name}
                    </h3>
                    <div className="mt-4 flex items-baseline gap-2">
                      <span className="font-mono-tabular text-3xl font-bold text-[#F8FAFC]">
                        {plan.price}
                      </span>
                      <span className="text-xs text-[#94A3B8]">{plan.cadence}</span>
                    </div>

                    <ul className="mt-6 space-y-3 border-t border-white/10 pt-6">
                      {plan.limits.map((item) => (
                        <li key={item} className="flex items-start gap-2.5 text-sm text-[#94A3B8]">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#38BDF8]" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Link
                    to={user ? '/dashboard' : '/auth'}
                    className={`mt-8 inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${
                      plan.featured
                        ? 'bg-[#8B5CF6] text-[#F8FAFC] hover:bg-[#7C3AED]'
                        : 'border border-white/15 bg-[#0B0D17] text-[#F8FAFC] hover:border-white/30'
                    }`}
                  >
                    {plan.cta}
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-white/10 bg-[#0B0D17] py-10">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-4 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div>
            <BrandLogo size="sm" />
            <p className="mt-2 text-xs text-[#94A3B8]">
              © {new Date().getFullYear()} ClipPilot AI. Cloud video workspace & clipping architecture.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-[#94A3B8]">
            <a href="#features" className="hover:text-[#F8FAFC]">
              Features
            </a>
            <a href="#workflow" className="hover:text-[#F8FAFC]">
              How It Works
            </a>
            <a href="#pricing" className="hover:text-[#F8FAFC]">
              Example Plans
            </a>
            <Link to="/auth" className="hover:text-[#F8FAFC]">
              Sign In
            </Link>
            <PWAInstallButton />
          </div>
        </div>
      </footer>
    </div>
  );
};

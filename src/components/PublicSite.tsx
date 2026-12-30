import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowUp,
  CheckCircle2,
  Clock,
  Facebook,
  Home,
  Info,
  Instagram,
  Layers,
  Linkedin,
  LogIn,
  Mail,
  MapPin,
  Menu,
  Phone,
  Play,
  Send,
  ShieldCheck,
  Twitter,
  X,
  Youtube,
} from 'lucide-react';
import DotGrid from './reactbits/DotGrid';
import GooeyNav, { type GooeyNavItem } from './reactbits/GooeyNav';
import SpecularButton from './reactbits/SpecularButton';
import AccordionGallery from './reactbits/AccordionGallery';
import VariableProximity from './reactbits/VariableProximity';
import CircularCarousel from './reactbits/CircularCarousel';
import LiquidDrag from './reactbits/LiquidDrag';
import StrokeText from './reactbits/StrokeText';
import { AnimatedThemeToggler } from './ui/animated-theme-toggler';
import { ABOUT, BRAND, FEATURES, SERVICES, VEHICLE_GALLERY } from '../data/content';
import { submitContactInquiry, submitDemoRequest } from '../lib/api';

interface PublicSiteProps {
  onOpenLogin: () => void;
}

const SECTION_IDS = ['home', 'about', 'services', 'features', 'contact'] as const;

export default function PublicSite({ onOpenLogin }: PublicSiteProps) {
  const heroProximityRef = useRef<HTMLDivElement>(null);
  const [isDark, setIsDark] = useState(() =>
    typeof window !== 'undefined' ? document.documentElement.classList.contains('dark') : true
  );
  const [activeNav, setActiveNav] = useState(0);
  const [activeServiceIdx, setActiveServiceIdx] = useState(1);
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const [showTop, setShowTop] = useState(false);

  // Contact form state
  const [contactForm, setContactForm] = useState({
    name: '',
    email: '',
    subject: '',
    message: '',
  });
  const [contactStatus, setContactStatus] = useState<'idle' | 'submitting' | 'sent' | 'error'>('idle');
  const [contactNotice, setContactNotice] = useState('');

  // Schedule Demo modal form state (retained from Request for Demo CTA section)
  const [demoForm, setDemoForm] = useState({
    name: '',
    company: '',
    email: '',
    phone: '',
    fleetSize: '10–50 vehicles',
    preferredDate: '',
    message: '',
  });
  const [demoStatus, setDemoStatus] = useState<'idle' | 'submitting' | 'sent' | 'error'>('idle');
  const [demoNotice, setDemoNotice] = useState('');

  useEffect(() => {
    const sync = () => setIsDark(document.documentElement.classList.contains('dark'));
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  const navItems: GooeyNavItem[] = useMemo(
    () => [
      { label: 'Home', href: '#home', icon: <Home className="h-4 w-4" /> },
      { label: 'About', href: '#about', icon: <Info className="h-4 w-4" /> },
      { label: 'Services', href: '#services', icon: <Layers className="h-4 w-4" /> },
      { label: 'Features', href: '#features', icon: <ShieldCheck className="h-4 w-4" /> },
      { label: 'Contact', href: '#contact', icon: <Mail className="h-4 w-4" /> },
    ],
    []
  );

  const accordionItems = useMemo(
    () =>
      SERVICES.map((s) => ({
        image: s.image,
        label: s.title,
        alt: s.alt,
      })),
    []
  );

  const carouselItems = useMemo(
    () =>
      FEATURES.map((f) => ({
        src: f.image,
        fallbackSrc: (f as { fallback?: string }).fallback,
        alt: f.alt,
        title: f.title,
        subtitle: f.description,
      })),
    []
  );

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 40);
      setShowTop(y > 320);

      let current = 0;
      SECTION_IDS.forEach((id, idx) => {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= 180) {
          current = idx;
        }
      });
      setActiveNav(current);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setVideoOpen(false);
        setDemoOpen(false);
      }
    };
    if (videoOpen || demoOpen) {
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }
  }, [videoOpen, demoOpen]);

  const scrollToSection = (index: number) => {
    const id = SECTION_IDS[index];
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    setActiveNav(index);
    setMobileMenuOpen(false);
  };

  const openDemoModal = () => {
    setDemoStatus('idle');
    setDemoNotice('');
    setDemoOpen(true);
  };

  const submitEnquiry = async (payload: {
    name: string;
    email: string;
    subject: string;
    message: string;
  }): Promise<'live' | 'demo'> => {
    const apiBase = import.meta.env.VITE_API_BASE_URL || '';
    try {
      const res = await fetch(`${apiBase}/api/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) return 'live';
      return 'demo';
    } catch {
      return 'demo';
    }
  };

  const handleContactSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactForm.email.trim());
    if (!contactForm.name.trim() || !emailOk || !contactForm.message.trim()) {
      setContactStatus('error');
      setContactNotice('Please enter your name, a valid email address, and your message.');
      return;
    }

    setContactStatus('submitting');
    setContactNotice('');

    const sb = await submitContactInquiry(contactForm);
    if (sb.ok) {
      setContactStatus('sent');
      setContactNotice('Thank you! Your enquiry has been saved to Supabase.');
      setContactForm({ name: '', email: '', subject: '', message: '' });
      return;
    }
    if (sb.reason === 'error') {
      setContactStatus('error');
      setContactNotice(`Could not save enquiry: ${sb.message}`);
      return;
    }

    const mode = await submitEnquiry(contactForm);
    setContactStatus('sent');
    setContactNotice(
      mode === 'live'
        ? 'Thank you! Your inquiry has been received by the configured API endpoint.'
        : 'Supabase is not configured yet (.env missing). Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to persist enquiries.'
    );
    setContactForm({ name: '', email: '', subject: '', message: '' });
  };

  const handleDemoSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(demoForm.email.trim());
    if (!demoForm.name.trim() || !emailOk || !demoForm.phone.trim()) {
      setDemoStatus('error');
      setDemoNotice('Please provide your full name, a valid email address, and a phone number.');
      return;
    }

    setDemoStatus('submitting');
    setDemoNotice('');

    const sb = await submitDemoRequest(demoForm);
    if (sb.ok) {
      setDemoStatus('sent');
      setDemoNotice('Your demo request has been saved to Supabase! Our team will reach out shortly.');
      return;
    }
    if (sb.reason === 'error') {
      setDemoStatus('error');
      setDemoNotice(`Could not submit demo request: ${sb.message}`);
      return;
    }

    const summary = [
      `Company: ${demoForm.company || 'Not specified'}`,
      `Phone: ${demoForm.phone}`,
      `Fleet size: ${demoForm.fleetSize}`,
      `Preferred date: ${demoForm.preferredDate || 'Flexible'}`,
      demoForm.message ? `Notes: ${demoForm.message}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const mode = await submitEnquiry({
      name: demoForm.name,
      email: demoForm.email,
      subject: `Demo Request — ${demoForm.company || demoForm.name}`,
      message: summary,
    });

    setDemoStatus('sent');
    setDemoNotice(
      mode === 'live'
        ? 'Your demo request has been submitted! Our team will reach out shortly.'
        : 'Supabase is not configured yet (.env missing). Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to persist demo requests.'
    );
  };

  const activeService = SERVICES[activeServiceIdx] ?? SERVICES[0];

  return (
    <div className="relative min-h-screen bg-[#f4f7fa] text-[#1e293b] transition-colors duration-300 dark:bg-[#080d14] dark:text-[#e2e8f0]">
      {/* Exact Supplied React Bits DotGrid — visible across entire homepage in both themes */}
      <div className="pointer-events-none fixed inset-0 z-0" aria-hidden="true">
        <DotGrid
          baseColor={isDark ? '#06b6d4' : '#0891b2'}
          activeColor={isDark ? '#06b6d4' : '#0284c7'}
          shape="circle"
          dotSize={5}
          gap={18}
          proximity={140}
          strength={1}
          bounce={0.6}
          tension={0.4}
          returnDuration={0.8}
          shockRadius={320}
          shockStrength={5}
          swell={0.8}
          stretch={0.5}
          glow={0.85}
          fade={0}
          opacity={isDark ? 0.42 : 0.28}
          intro={true}
        />
      </div>

      {/* Sticky Header */}
      <header
        className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${
          scrolled
            ? 'border-b border-slate-200/90 bg-white/88 py-2.5 shadow-sm backdrop-blur-lg dark:border-cyan-400/25 dark:bg-[#0a111a]/92 dark:shadow-lg'
            : 'border-b border-transparent bg-white/60 py-3.5 backdrop-blur-md dark:border-cyan-400/15 dark:bg-[#080d14]/65'
        }`}
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <a
            href="#home"
            onClick={(e) => {
              e.preventDefault();
              scrollToSection(0);
            }}
            className="flex shrink-0 items-center gap-2.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#06b6d4]"
            aria-label="Manatec Mobility Home"
          >
            <img
              src={BRAND.logo}
              alt="Manatec Mobility"
              className="h-9 w-auto rounded bg-[#101820]/90 p-1 object-contain dark:bg-transparent dark:p-0 sm:h-10"
            />
            <span className="hidden text-sm font-bold tracking-wide text-[#0f172a] dark:text-white sm:inline-block">
              Manatec Mobility
            </span>
          </a>

          {/* Desktop GooeyNav */}
          <div className="hidden lg:block">
            <GooeyNav
              items={navItems}
              activeIndex={activeNav}
              onChange={(idx) => scrollToSection(idx)}
              theme={isDark ? 'dark' : 'light'}
              color="#5EB1D4"
              activeTextColor="#0f1419"
              colors={['#5EB1D4', '#06b6d4', '#3C91E6']}
              size="sm"
              frame={true}
              particleCount={12}
              spread={42}
              animationTime={500}
              gooeyness={0.45}
              wobble={0.35}
            />
          </div>

          <div className="flex items-center gap-2">
            <AnimatedThemeToggler className="h-9 w-9 border border-slate-300 bg-white/90 shadow-sm hover:bg-slate-100 dark:border-cyan-400/35 dark:bg-white/10 dark:hover:bg-white/15" />

            <SpecularButton
              size="sm"
              radius={999}
              tint={isDark ? '#06b6d4' : '#0284c7'}
              tintOpacity={isDark ? 0.25 : 0.92}
              blur={10}
              textColor="#ffffff"
              lineColor="#67e8f9"
              baseColor={isDark ? '#155e75' : '#0369a1'}
              intensity={0.95}
              idleIntensity={0.4}
              shineSize={12}
              shineFade={36}
              thickness={1.2}
              glow={0.85}
              onClick={onOpenLogin}
              className="font-semibold"
              aria-label="Log in to Manatec Mobility FMS portal"
            >
              <LogIn className="h-4 w-4" />
              <span>Log In</span>
            </SpecularButton>

            <button
              type="button"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-300 bg-white/85 text-[#1e293b] transition hover:bg-slate-100 dark:border-cyan-400/35 dark:bg-black/50 dark:text-white dark:hover:bg-white/10 lg:hidden"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Nav Drawer */}
        {mobileMenuOpen && (
          <div className="border-t border-slate-200 bg-white/95 px-4 py-4 backdrop-blur-md dark:border-cyan-400/25 dark:bg-[#0d1520]/98 lg:hidden">
            <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
              {navItems.map((item, idx) => (
                <a
                  key={item.label}
                  href={item.href}
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection(idx);
                  }}
                  className={`flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition ${
                    activeNav === idx
                      ? 'bg-[#06b6d4]/20 text-[#0e7490] dark:text-[#67e8f9]'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-white/85 dark:hover:bg-white/5 dark:hover:text-white'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </a>
              ))}
            </nav>
          </div>
        )}
      </header>

      <main className="relative z-10">
        {/* ═══════════════════════════════════════════════════════════
            HERO — Left: heading + CTA  |  Right: truck visual
            ═══════════════════════════════════════════════════════════ */}
        <section
          id="home"
          ref={heroProximityRef}
          className="relative flex min-h-[100svh] items-center overflow-hidden px-4 pt-24 pb-10"
        >
          {/* Subtle radial accent behind truck */}
          <div
            className="pointer-events-none absolute inset-0 z-0"
            aria-hidden="true"
            style={{
              background: isDark
                ? 'radial-gradient(ellipse 60% 70% at 80% 50%, rgba(6,182,212,0.08) 0%, transparent 70%)'
                : 'radial-gradient(ellipse 60% 70% at 80% 50%, rgba(8,145,178,0.06) 0%, transparent 70%)',
            }}
          />

          <div className="relative z-10 mx-auto flex w-full max-w-[1440px] flex-col items-center gap-10 lg:flex-row lg:items-center lg:gap-4">

            {/* ── LEFT: Text block ─────────────────────────────────── */}
            <div className="flex flex-col items-center text-center lg:w-[44%] lg:items-start lg:pr-4 lg:text-left">

              {/* Main heading */}
              <h1 className="w-full">
                <StrokeText
                  text={BRAND.tagline}
                  strokeColor={isDark ? '#22d3ee' : '#0891b2'}
                  fillColor={isDark ? '#ffffff' : '#0f172a'}
                  strokeWidth={1.8}
                  drawDuration={1.4}
                  fillDelay={0.1}
                  stagger={0.035}
                  ease="power2.out"
                  trigger="mount"
                  fillMode="wipe"
                  wipeFrom="left"
                  fontSize={124}
                  fontWeight={800}
                  fontFamily="Raleway, sans-serif"
                  letterSpacing={-3}
                  hoverRedraw={true}
                  shadow={false}
                />
              </h1>

              {/* Sub-tagline — React Bits VariableProximity */}
              <p className="mt-5 text-xl font-bold leading-tight text-[#0e7490] dark:text-[#22d3ee] sm:text-2xl lg:text-[28px]">
                <VariableProximity
                  label={BRAND.subtitle}
                  containerRef={heroProximityRef}
                  fromFontVariationSettings="'wght' 420, 'opsz' 10"
                  toFontVariationSettings="'wght' 950, 'opsz' 48"
                  radius={160}
                  falloff="gaussian"
                  smoothing={0.14}
                  scale={1.1}
                  lift={0.08}
                  fromColor={isDark ? '#22d3ee' : '#0e7490'}
                  toColor={isDark ? '#ffffff' : '#0369a1'}
                  className="variable-proximity-subtitle"
                />
              </p>

              {/* Supporting text — React Bits VariableProximity */}
              <p className="mt-4 max-w-xl text-base leading-relaxed text-[#334155] dark:text-[#cbd5e1] sm:text-[17px]">
                <VariableProximity
                  label={BRAND.supportingText}
                  containerRef={heroProximityRef}
                  fromFontVariationSettings="'wght' 380, 'opsz' 10"
                  toFontVariationSettings="'wght' 850, 'opsz' 40"
                  radius={140}
                  falloff="gaussian"
                  smoothing={0.16}
                  scale={1.07}
                  lift={0.06}
                  fromColor={isDark ? '#cbd5e1' : '#334155'}
                  toColor={isDark ? '#67e8f9' : '#0284c7'}
                  className="variable-proximity-supporting"
                />
              </p>

              {/* CTA row */}
              <div className="mt-9 flex flex-wrap items-center gap-4">
                <SpecularButton
                  size="lg"
                  radius={999}
                  tint={isDark ? '#06b6d4' : '#0284c7'}
                  tintOpacity={isDark ? 0.24 : 0.94}
                  blur={10}
                  textColor="#ffffff"
                  lineColor="#67e8f9"
                  baseColor={isDark ? '#155e75' : '#0369a1'}
                  intensity={1}
                  idleIntensity={0.45}
                  shineSize={14}
                  shineFade={40}
                  thickness={1.4}
                  glow={0.95}
                  onClick={() => setVideoOpen(true)}
                  aria-label="Play Manatec Mobility overview video"
                >
                  <Play className="h-5 w-5 fill-current" />
                  <span>Watch Overview</span>
                </SpecularButton>

                <a
                  href={BRAND.googlePlayUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Get TyreMate on Google Play"
                >
                  <img
                    src={BRAND.googlePlayBadge}
                    alt="Get TyreMate on Google Play"
                    className="h-11 w-auto opacity-90 transition hover:opacity-100"
                  />
                </a>
              </div>

              {/* Quick stats strip */}
              <div className="mt-10 flex flex-wrap gap-6 lg:gap-8">
                {[
                  { value: '24/7', label: 'Live Tracking' },
                  { value: '216 PSI', label: 'Max TPMS Range' },
                ].map((stat) => (
                  <div key={stat.label} className="flex flex-col">
                    <span className="text-2xl font-bold text-[#06b6d4] dark:text-[#22d3ee]">{stat.value}</span>
                    <span className="mt-0.5 text-xs font-medium text-[#64748b] dark:text-[#94a3b8]">{stat.label}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* ── RIGHT: Image-only auto-advancing LiquidDrag vehicle gallery ── */}
            <div className="relative flex w-full items-center justify-center lg:w-[56%]">
              <div className="relative h-[260px] w-full max-w-[920px] sm:h-[360px] md:h-[420px] lg:h-[480px] lg:w-[112%] lg:max-w-none lg:translate-x-2 xl:h-[540px]">
                <LiquidDrag
                  images={VEHICLE_GALLERY}
                  interval={1500}
                  transitionDuration={900}
                  distortion={1.0}
                  dispersion={0.7}
                  shine={0.35}
                  isDark={isDark}
                  ariaLabel="Vehicle gallery"
                />
              </div>
            </div>

          </div>
        </section>

        {/* About Us — 4 relevant images, one per card */}
        <section id="about" className="scroll-mt-20 py-20 lg:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="rounded-3xl border border-slate-300/80 bg-white/82 p-6 shadow-sm backdrop-blur-md dark:border-cyan-400/30 dark:bg-[#0d1520]/82 sm:p-10 lg:p-12">
              <div className="max-w-3xl">
                <span className="text-xs font-bold tracking-widest text-[#0e7490] uppercase dark:text-[#67e8f9]">
                  Manatec Electronics Pvt. Ltd
                </span>
                <h2 className="section-heading mt-2 text-3xl font-bold text-[#0f172a] dark:text-white sm:text-4xl">
                  About Us
                </h2>
                <p className="mt-5 text-[15px] leading-relaxed text-[#334155] dark:text-[#cbd5e1]">
                  {ABOUT.intro}
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  {['ISO Certified', 'Govt. Recognised R&D', 'Export Excellence'].map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full border border-[#06b6d4]/45 bg-[#06b6d4]/10 px-3.5 py-1 text-xs font-semibold text-[#0e7490] dark:border-cyan-400/40 dark:bg-cyan-400/10 dark:text-[#67e8f9]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
                {ABOUT.points.map((point) => (
                  <article
                    key={point.title}
                    className="flex flex-col overflow-hidden rounded-2xl border border-slate-300/80 bg-white/95 shadow-sm transition hover:border-[#06b6d4] dark:border-cyan-400/30 dark:bg-[#091019]/95 dark:hover:border-cyan-300/70"
                  >
                    <div className="aspect-[16/9] w-full overflow-hidden border-b border-slate-200 bg-[#0b121a] dark:border-cyan-400/25">
                      <img
                        src={point.image}
                        alt={point.alt}
                        className="h-full w-full object-cover"
                        loading="lazy"
                        onError={(e) => {
                          const img = e.currentTarget;
                          if (point.fallback && img.src !== point.fallback) {
                            img.src = point.fallback;
                          }
                        }}
                      />
                    </div>
                    <div className="flex flex-1 flex-col p-5">
                      <h3 className="text-base font-bold text-[#0f172a] dark:text-white">
                        {point.title}
                      </h3>
                      <p className="mt-2 text-xs leading-relaxed text-[#475569] dark:text-[#b4c2d0] sm:text-sm">
                        {point.text}
                      </p>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Services — AccordionGallery with full uncropped images; NO Request Demo button inside */}
        <section id="services" className="scroll-mt-20 py-20 lg:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="section-heading section-heading-center text-3xl font-bold text-[#0f172a] dark:text-white sm:text-4xl">
                Services
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-[#334155] dark:text-[#cbd5e1] sm:text-base">
                Explore Manatec Mobility’s integrated fleet telematics and TyreMate TPMS services.
                Hover, tap, or use arrow keys to expand each panel.
              </p>
            </div>

            <div className="mt-10 rounded-3xl border border-slate-300/80 bg-white/82 p-4 shadow-sm backdrop-blur-md dark:border-cyan-400/30 dark:bg-[#0d1520]/82 sm:p-6">
              <AccordionGallery
                items={accordionItems}
                defaultIndex={1}
                accentColor="#06b6d4"
                overlayColor="#080d14"
                textColor="#ffffff"
                height={430}
                gap={10}
                radius={16}
                expandRatio={0.48}
                trigger="hover"
                showLabels={true}
                grayscale={false}
                onChange={setActiveServiceIdx}
              />

              {/* Clean Active Service Detail Bar (NO Request Demo button) */}
              <div className="mt-6 rounded-2xl border border-slate-300/80 bg-white/95 p-5 dark:border-cyan-400/30 dark:bg-[#091019]/95 sm:p-6">
                <p className="text-xs font-bold tracking-wider text-[#0e7490] uppercase dark:text-[#67e8f9]">
                  Service 0{activeServiceIdx + 1} / 0{SERVICES.length}
                </p>
                <h3 className="mt-1 text-xl font-bold text-[#0f172a] dark:text-white">
                  {activeService.title}
                </h3>
                <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-[#475569] dark:text-[#cbd5e1] sm:text-[15px]">
                  {activeService.description}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Request for Demo CTA — Prominent Tyre Background Image */}
        <section className="mx-auto my-6 max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-3xl border border-slate-300/80 bg-[#0d141b] px-6 py-20 text-white shadow-xl dark:border-cyan-400/35 sm:px-12 sm:py-24">
            <img
              src={BRAND.ctaImage}
              alt="Heavy commercial vehicle tyre tread close-up"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-80"
            />
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#070d14]/90 via-[#070d14]/55 to-[#070d14]/25"
              aria-hidden="true"
            />
            <div className="relative z-10 flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
              <div className="max-w-xl rounded-2xl border border-white/15 bg-[#070d14]/55 p-6 backdrop-blur-sm">
                <h2 className="text-2xl font-bold text-white sm:text-3xl">Request for Demo</h2>
                <p className="mt-2.5 text-sm leading-relaxed text-[#f1f5f9] sm:text-base">
                  Schedule a demo to see how Manatec Mobility helps you manage and track your fleet with real-time telematics and TyreMate TPMS.
                </p>
              </div>
              <button
                type="button"
                onClick={openDemoModal}
                className="shrink-0 cursor-pointer rounded-full bg-[#06b6d4] px-8 py-4 text-sm font-bold text-[#081018] shadow-xl transition hover:bg-[#22d3ee]"
              >
                Schedule Demo
              </button>
            </div>
          </div>
        </section>

        {/* Features — Original CircularCarousel restored with larger cards & uncropped images */}
        <section id="features" className="scroll-mt-20 py-20 lg:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="rounded-3xl border border-slate-300/80 bg-white/82 p-6 shadow-sm backdrop-blur-md dark:border-cyan-400/30 dark:bg-[#0d1520]/82 sm:p-10">
              <div className="mx-auto max-w-2xl text-center">
                <h2 className="section-heading section-heading-center text-3xl font-bold text-[#0f172a] dark:text-white sm:text-4xl">
                  Features
                </h2>
                <p className="mt-4 text-sm leading-relaxed text-[#475569] dark:text-[#cbd5e1] sm:text-base">
                  Drag, swipe, or click any card to explore the core benefits of Manatec Mobility.
                </p>
              </div>

              <div className="relative mt-8 h-[560px] w-full sm:h-[640px] lg:h-[680px]">
                <CircularCarousel
                  items={carouselItems}
                  preset="orbit"
                  intro="assemble"
                  cardWidth={340}
                  aspectRatio={0.78}
                  gap={34}
                  tilt={-12}
                  perspective={1500}
                  autoplay="drift"
                  speed={11}
                  pauseOnHover={true}
                  draggable={true}
                  snap={true}
                  focusOnClick={true}
                  depthFade={0.55}
                  fadeColor={isDark ? '#0d1520' : '#f4f7fa'}
                  cornerRadius={14}
                  captions={true}
                  imageFit="contain"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Contact — Fresh, professional enterprise layout */}
        <section id="contact" className="scroll-mt-20 py-20 lg:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="rounded-3xl border border-slate-300/80 bg-white/85 p-6 shadow-sm backdrop-blur-md dark:border-cyan-400/30 dark:bg-[#0d1520]/85 sm:p-10">
              <div className="grid gap-10 lg:grid-cols-12">
                {/* Left Column: Heading, Info Cards, Map */}
                <div className="flex flex-col gap-6 lg:col-span-6">
                  <div>
                    <span className="text-xs font-bold tracking-widest text-[#0e7490] uppercase dark:text-[#67e8f9]">
                      Get in Touch
                    </span>
                    <h2 className="section-heading mt-2 text-3xl font-bold text-[#0f172a] dark:text-white sm:text-4xl">
                      Contact
                    </h2>
                    <p className="mt-4 text-sm text-[#475569] dark:text-[#cbd5e1] sm:text-base">
                      Reach Manatec Mobility for product specifications, fleet onboarding, or technical inquiries.
                    </p>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="rounded-2xl border border-slate-300/80 bg-white/90 p-4 dark:border-cyan-400/25 dark:bg-[#091019]/90 sm:col-span-2">
                      <div className="flex items-start gap-3">
                        <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#0891b2] dark:text-[#22d3ee]" />
                        <div>
                          <h3 className="text-sm font-bold text-[#0f172a] dark:text-white">Location</h3>
                          <p className="mt-1 text-xs leading-relaxed text-[#475569] dark:text-[#cbd5e1] sm:text-sm">
                            {BRAND.contact.location}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-slate-300/80 bg-white/90 p-4 dark:border-cyan-400/25 dark:bg-[#091019]/90">
                      <div className="flex items-start gap-3">
                        <Mail className="mt-0.5 h-5 w-5 shrink-0 text-[#0891b2] dark:text-[#22d3ee]" />
                        <div>
                          <h3 className="text-sm font-bold text-[#0f172a] dark:text-white">Email</h3>
                          <a
                            href={`mailto:${BRAND.contact.email}`}
                            className="mt-1 block break-all text-xs text-[#475569] hover:text-[#0891b2] dark:text-[#cbd5e1] dark:hover:text-[#67e8f9]"
                          >
                            {BRAND.contact.email}
                          </a>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-slate-300/80 bg-white/90 p-4 dark:border-cyan-400/25 dark:bg-[#091019]/90">
                      <div className="flex items-start gap-3">
                        <Phone className="mt-0.5 h-5 w-5 shrink-0 text-[#0891b2] dark:text-[#22d3ee]" />
                        <div>
                          <h3 className="text-sm font-bold text-[#0f172a] dark:text-white">Call</h3>
                          <div className="mt-1 space-y-0.5 text-xs text-[#475569] dark:text-[#cbd5e1]">
                            {BRAND.contact.phones.map((ph) => (
                              <a
                                key={ph}
                                href={`tel:${ph.replace(/\s+/g, '')}`}
                                className="block hover:text-[#0891b2] dark:hover:text-[#67e8f9]"
                              >
                                {ph}
                              </a>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-300/80 bg-white/90 px-4 py-3 dark:border-cyan-400/25 dark:bg-[#091019]/90">
                    <div className="flex items-center gap-2.5 text-xs font-semibold text-[#0f172a] dark:text-white">
                      <Clock className="h-4 w-4 text-[#0891b2] dark:text-[#22d3ee]" />
                      <span>TyreMate Mobile App</span>
                    </div>
                    <a href={BRAND.googlePlayUrl} target="_blank" rel="noreferrer">
                      <img
                        src={BRAND.googlePlayBadge}
                        alt="Get TyreMate on Google Play"
                        className="h-9 w-auto"
                      />
                    </a>
                  </div>

                  <div className="overflow-hidden rounded-2xl border border-slate-300/80 shadow-sm dark:border-cyan-400/30">
                    <iframe
                      title="Manatec Electronics Puducherry Location"
                      src={BRAND.mapEmbedUrl}
                      className="h-56 w-full border-0 sm:h-64"
                      loading="lazy"
                      referrerPolicy="no-referrer-when-downgrade"
                    />
                  </div>
                </div>

                {/* Right Column: Clean Contact Form */}
                <div className="flex flex-col justify-center lg:col-span-6">
                  <form
                    onSubmit={handleContactSubmit}
                    className="rounded-2xl border border-slate-300/80 bg-white/95 p-6 shadow-sm dark:border-cyan-400/30 dark:bg-[#091019]/95 sm:p-8"
                    noValidate
                  >
                    <h3 className="text-xl font-bold text-[#0f172a] dark:text-white">
                      Send Us a Message
                    </h3>
                    <p className="mt-1 text-xs text-[#64748b] dark:text-[#94a3b8]">
                      Our Puducherry headquarters team will respond to your enquiry promptly.
                    </p>

                    <div className="mt-6 grid gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="contact-name" className="mb-1.5 block text-xs font-semibold text-[#0f172a] dark:text-[#e2e8f0]">
                          Your Name *
                        </label>
                        <input
                          id="contact-name"
                          type="text"
                          required
                          value={contactForm.name}
                          onChange={(e) => setContactForm((f) => ({ ...f, name: e.target.value }))}
                          placeholder="Your Name"
                          className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm text-[#0f172a] outline-none transition focus:border-[#06b6d4] focus:ring-2 focus:ring-[#06b6d4]/25 dark:border-cyan-400/25 dark:bg-[#0f1722] dark:text-white"
                        />
                      </div>
                      <div>
                        <label htmlFor="contact-email" className="mb-1.5 block text-xs font-semibold text-[#0f172a] dark:text-[#e2e8f0]">
                          Your Email *
                        </label>
                        <input
                          id="contact-email"
                          type="email"
                          required
                          value={contactForm.email}
                          onChange={(e) => setContactForm((f) => ({ ...f, email: e.target.value }))}
                          placeholder="Your Email"
                          className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm text-[#0f172a] outline-none transition focus:border-[#06b6d4] focus:ring-2 focus:ring-[#06b6d4]/25 dark:border-cyan-400/25 dark:bg-[#0f1722] dark:text-white"
                        />
                      </div>
                    </div>

                    <div className="mt-4">
                      <label htmlFor="contact-subject" className="mb-1.5 block text-xs font-semibold text-[#0f172a] dark:text-[#e2e8f0]">
                        Subject
                      </label>
                      <input
                        id="contact-subject"
                        type="text"
                        value={contactForm.subject}
                        onChange={(e) => setContactForm((f) => ({ ...f, subject: e.target.value }))}
                        placeholder="Subject"
                        className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm text-[#0f172a] outline-none transition focus:border-[#06b6d4] focus:ring-2 focus:ring-[#06b6d4]/25 dark:border-cyan-400/25 dark:bg-[#0f1722] dark:text-white"
                      />
                    </div>

                    <div className="mt-4">
                      <label htmlFor="contact-message" className="mb-1.5 block text-xs font-semibold text-[#0f172a] dark:text-[#e2e8f0]">
                        Message *
                      </label>
                      <textarea
                        id="contact-message"
                        rows={6}
                        required
                        value={contactForm.message}
                        onChange={(e) => setContactForm((f) => ({ ...f, message: e.target.value }))}
                        placeholder="Tell us about your fleet size and requirements..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm text-[#0f172a] outline-none transition focus:border-[#06b6d4] focus:ring-2 focus:ring-[#06b6d4]/25 dark:border-cyan-400/25 dark:bg-[#0f1722] dark:text-white"
                      />
                    </div>

                    {contactNotice && (
                      <p
                        role="status"
                        className={`mt-4 rounded-lg px-4 py-2.5 text-sm ${
                          contactStatus === 'error'
                            ? 'border border-red-300 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300'
                            : 'border border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300'
                        }`}
                      >
                        {contactNotice}
                      </p>
                    )}

                    <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
                      <button
                        type="submit"
                        disabled={contactStatus === 'submitting'}
                        className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#06b6d4] px-7 py-3 text-sm font-bold text-[#081018] transition hover:bg-[#22d3ee] disabled:opacity-60"
                      >
                        <Send className="h-4 w-4" />
                        <span>{contactStatus === 'submitting' ? 'Sending...' : 'Send Message'}</span>
                      </button>
                      <span className="text-xs text-[#64748b] dark:text-[#94a3b8]">
                        Endpoint: <code className="font-mono">POST /api/contact</code>
                      </span>
                    </div>
                  </form>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-slate-300 bg-[#0b1118] py-14 text-center text-white dark:border-cyan-400/25">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <img
            src={BRAND.logo}
            alt="Manatec Mobility"
            className="mx-auto h-11 w-auto object-contain"
          />
          <h3 className="font-display mt-4 text-2xl font-bold tracking-tight sm:text-3xl">
            {BRAND.name}
          </h3>
          {/* Social media icons */}
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {BRAND.socials.map((s) => {
              const iconProps = { className: 'h-5 w-5' } as const;
              const icon =
                s.label === 'YouTube'   ? <Youtube   {...iconProps} /> :
                s.label === 'LinkedIn'  ? <Linkedin  {...iconProps} /> :
                s.label === 'Instagram' ? <Instagram {...iconProps} /> :
                s.label === 'Facebook'  ? <Facebook  {...iconProps} /> :
                s.label === 'Twitter'   ? <Twitter   {...iconProps} /> :
                null;
              return (
                <a
                  key={s.label}
                  href={s.href}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={s.label}
                  title={s.label}
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-white/5 text-white/85 transition hover:border-[#06b6d4] hover:bg-[#06b6d4] hover:text-[#081018]"
                >
                  {icon ?? <span className="text-xs font-semibold">{s.label.slice(0, 2)}</span>}
                </a>
              );
            })}
          </div>
          <p className="mt-8 text-xs text-[#94a3b8]">
            &copy; Copyright <strong className="text-white">{BRAND.name}</strong>. All Rights Reserved
          </p>
        </div>
      </footer>

      {/* Back to top */}
      {showTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="fixed right-5 bottom-5 z-40 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-[#06b6d4] text-[#081018] shadow-lg transition hover:bg-[#22d3ee]"
          aria-label="Back to top"
        >
          <ArrowUp className="h-5 w-5" />
        </button>
      )}

      {/* Schedule Demo Modal */}
      {demoOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Schedule a Manatec Mobility Demo"
          onClick={() => setDemoOpen(false)}
        >
          <div
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-300 bg-white p-6 text-[#0f172a] shadow-2xl dark:border-cyan-400/35 dark:bg-[#0f1722] dark:text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-cyan-400/20">
              <div>
                <h2 className="text-xl font-bold">Schedule a Demo</h2>
                <p className="text-xs text-[#64748b] dark:text-[#94a3b8]">
                  Tell us about your fleet and our team will arrange a walkthrough.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDemoOpen(false)}
                className="cursor-pointer rounded-full p-1.5 text-slate-500 transition hover:bg-slate-100 dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-white"
                aria-label="Close demo dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {demoStatus === 'sent' ? (
              <div className="py-8 text-center">
                <CheckCircle2 className="mx-auto h-12 w-12 text-[#34C759]" />
                <h3 className="mt-4 text-lg font-bold">Demo Request Recorded</h3>
                <p className="mt-2 text-sm text-[#475569] dark:text-[#cbd5e1]">{demoNotice}</p>
                <button
                  type="button"
                  onClick={() => setDemoOpen(false)}
                  className="mt-6 cursor-pointer rounded-full bg-[#06b6d4] px-7 py-2.5 text-sm font-bold text-[#081018] hover:bg-[#22d3ee]"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleDemoSubmit} className="mt-5 space-y-4" noValidate>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="demo-name" className="mb-1 block text-xs font-semibold">
                      Full Name *
                    </label>
                    <input
                      id="demo-name"
                      type="text"
                      required
                      value={demoForm.name}
                      onChange={(e) => setDemoForm((f) => ({ ...f, name: e.target.value }))}
                      placeholder="Full Name"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm outline-none focus:border-[#06b6d4] dark:border-cyan-400/25 dark:bg-[#091019] dark:text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="demo-company" className="mb-1 block text-xs font-semibold">
                      Company / Organisation
                    </label>
                    <input
                      id="demo-company"
                      type="text"
                      value={demoForm.company}
                      onChange={(e) => setDemoForm((f) => ({ ...f, company: e.target.value }))}
                      placeholder="Company Name"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm outline-none focus:border-[#06b6d4] dark:border-cyan-400/25 dark:bg-[#091019] dark:text-white"
                    />
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="demo-email" className="mb-1 block text-xs font-semibold">
                      Work Email *
                    </label>
                    <input
                      id="demo-email"
                      type="email"
                      required
                      value={demoForm.email}
                      onChange={(e) => setDemoForm((f) => ({ ...f, email: e.target.value }))}
                      placeholder="you@company.com"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm outline-none focus:border-[#06b6d4] dark:border-cyan-400/25 dark:bg-[#091019] dark:text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="demo-phone" className="mb-1 block text-xs font-semibold">
                      Phone Number *
                    </label>
                    <input
                      id="demo-phone"
                      type="tel"
                      required
                      value={demoForm.phone}
                      onChange={(e) => setDemoForm((f) => ({ ...f, phone: e.target.value }))}
                      placeholder="+91 98765 43210"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm outline-none focus:border-[#06b6d4] dark:border-cyan-400/25 dark:bg-[#091019] dark:text-white"
                    />
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="demo-fleet" className="mb-1 block text-xs font-semibold">
                      Fleet Size
                    </label>
                    <select
                      id="demo-fleet"
                      value={demoForm.fleetSize}
                      onChange={(e) => setDemoForm((f) => ({ ...f, fleetSize: e.target.value }))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm outline-none focus:border-[#06b6d4] dark:border-cyan-400/25 dark:bg-[#091019] dark:text-white"
                    >
                      <option>1–10 vehicles</option>
                      <option>10–50 vehicles</option>
                      <option>50–200 vehicles</option>
                      <option>200+ vehicles</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="demo-date" className="mb-1 block text-xs font-semibold">
                      Preferred Date
                    </label>
                    <input
                      id="demo-date"
                      type="date"
                      value={demoForm.preferredDate}
                      onChange={(e) => setDemoForm((f) => ({ ...f, preferredDate: e.target.value }))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm outline-none focus:border-[#06b6d4] dark:border-cyan-400/25 dark:bg-[#091019] dark:text-white"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="demo-message" className="mb-1 block text-xs font-semibold">
                    Notes / Requirements
                  </label>
                  <textarea
                    id="demo-message"
                    rows={3}
                    value={demoForm.message}
                    onChange={(e) => setDemoForm((f) => ({ ...f, message: e.target.value }))}
                    placeholder="Vehicle types, TPMS sensors, or integration needs..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm outline-none focus:border-[#06b6d4] dark:border-cyan-400/25 dark:bg-[#091019] dark:text-white"
                  />
                </div>

                {demoNotice && demoStatus === 'error' && (
                  <p role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3.5 py-2 text-xs text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300">
                    {demoNotice}
                  </p>
                )}

                <div className="flex justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setDemoOpen(false)}
                    className="cursor-pointer rounded-full border border-slate-300 px-5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-white/20 dark:text-white/85 dark:hover:bg-white/10"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={demoStatus === 'submitting'}
                    className="cursor-pointer rounded-full bg-[#06b6d4] px-6 py-2.5 text-xs font-bold text-[#081018] transition hover:bg-[#22d3ee] disabled:opacity-60"
                  >
                    {demoStatus === 'submitting' ? 'Submitting...' : 'Submit Request'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Video Modal */}
      {videoOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Manatec Mobility overview video"
          onClick={() => setVideoOpen(false)}
        >
          <div
            className="relative w-full max-w-4xl overflow-hidden rounded-2xl border border-cyan-400/35 bg-[#0e1319] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
              <span className="text-sm font-semibold text-white">Manatec Mobility Overview</span>
              <button
                type="button"
                onClick={() => setVideoOpen(false)}
                className="cursor-pointer rounded-full p-1.5 text-white/75 transition hover:bg-white/10 hover:text-white"
                aria-label="Close video modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="aspect-video w-full bg-black">
              <iframe
                src={BRAND.heroVideoEmbedUrl}
                title="Manatec Mobility TyreMate Overview"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="h-full w-full border-0"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

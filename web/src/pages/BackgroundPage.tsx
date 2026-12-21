import { useRef, useState, type DragEvent, type FormEvent, type ReactNode } from 'react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ErrorBanner, Spinner } from '../components/Feedback';
import { Field, TagInput } from '../components/Field';
import { Check, FileText, Refresh, Spark, Upload, X } from '../components/icons';
import { ApiRequestError, api, errorMessage } from '../lib/api';
import { cx } from '../lib/format';
import { href, navigate } from '../lib/router';
import {
  applyCvPatch,
  blankExperience,
  formFromProfile,
  profileFromForm,
  type FormState,
} from '../lib/profileForm';
import type { CvUploadResponse, ExperienceEntry } from '../lib/types';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';

const FALLBACK_SECTORS = [
  'AI & ML',
  'Fintech',
  'Health & Bio',
  'Edtech',
  'Developer Tools',
  'SaaS & B2B',
  'Consumer & Marketplace',
  'Climate & Energy',
  'Hardware & Deep Tech',
  'Logistics & Mobility',
  'PropTech & Real Estate',
];

const ACCEPTED_EXTENSIONS = ['pdf', 'docx', 'txt', 'md', 'markdown'];
const MAX_CV_BYTES = 5 * 1024 * 1024;

function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-4">
      <h3 className="font-display text-[22px] font-semibold leading-tight tracking-tight text-ink">{title}</h3>
      {hint ? <p className="mt-1 text-sm text-ink-soft">{hint}</p> : null}
    </div>
  );
}

function ExtractedFacts({
  read,
  onDismiss,
}: {
  read: CvUploadResponse;
  onDismiss: () => void;
}) {
  const p = read.patch;
  const education = [p.college, p.major, p.graduationYear ? `Class of ${p.graduationYear}` : null].filter(Boolean).join(' · ');
  const companies = (p.experience ?? []).map((entry) => entry.company).filter(Boolean);
  const links = [p.links?.github && 'GitHub', p.links?.linkedin && 'LinkedIn', p.links?.portfolio && 'Portfolio'].filter(Boolean);
  const hasAnything = p.fullName || p.headline || p.email || education || companies.length || (p.skills?.length ?? 0) || (p.interests?.length ?? 0);

  return (
    <div className="rounded-2xl border border-line bg-paper px-4 py-4 sm:px-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow">What we read from your CV</p>
          <p className="mt-1 text-sm text-ink-soft">
            {read.filename} — these facts were filled in below. Everything is editable, and nothing is saved until you press
            Save background.
          </p>
        </div>
        <button type="button" onClick={onDismiss} aria-label="Hide extracted facts" className="rounded-full p-1.5 text-ink-faint transition hover:bg-ink/[0.06] hover:text-ink">
          <X width={15} height={15} />
        </button>
      </div>

      {hasAnything ? (
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          {p.fullName || p.headline || p.email ? (
            <FactBlock label="Profile">
              {p.fullName ? <FactLine label="Name" value={p.fullName} /> : null}
              {p.headline ? <FactLine label="Headline" value={p.headline} /> : null}
              {p.email ? <FactLine label="Email" value={p.email} /> : null}
              {p.location ? <FactLine label="Location" value={p.location} /> : null}
            </FactBlock>
          ) : null}
          {education ? (
            <FactBlock label="Education">
              <FactLine label="School" value={education} />
            </FactBlock>
          ) : null}
          {companies.length > 0 ? (
            <FactBlock label="Experience">
              <div className="flex flex-wrap gap-1.5">
                {companies.map((company) => (
                  <span key={company} className="chip border-line bg-paper-2">
                    {company}
                  </span>
                ))}
              </div>
            </FactBlock>
          ) : null}
          {(p.skills?.length ?? 0) > 0 ? (
            <FactBlock label="Skills">
              <div className="flex flex-wrap gap-1.5">
                {(p.skills ?? []).map((skill) => (
                  <span key={skill} className="chip border-line bg-paper-2">
                    {skill}
                  </span>
                ))}
              </div>
            </FactBlock>
          ) : null}
          {(p.interests?.length ?? 0) > 0 ? (
            <FactBlock label="Interests">
              <div className="flex flex-wrap gap-1.5">
                {(p.interests ?? []).map((interest) => (
                  <span key={interest} className="chip border-line bg-paper-2">
                    {interest}
                  </span>
                ))}
              </div>
            </FactBlock>
          ) : null}
          {links.length > 0 ? (
            <FactBlock label="Links">
              <p className="text-sm text-ink">{links.join(' · ')}</p>
            </FactBlock>
          ) : null}
          <div className="sm:col-span-2">
            <p className="flex items-center gap-1.5 text-[12px] font-medium text-forest">
              <Check width={13} height={13} /> From your CV — check for typos, then edit below if needed.
            </p>
          </div>
        </dl>
      ) : (
        <p className="mt-3 text-sm text-ink-soft">
          We couldn&rsquo;t confidently pull structured facts from that CV. You can fill in the fields below by hand.
        </p>
      )}
    </div>
  );
}

function FactBlock({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">{label}</dt>
      <dd className="mt-1.5 space-y-1">{children}</dd>
    </div>
  );
}

function FactLine({ label, value }: { label: string; value: string }) {
  return (
    <p className="text-sm leading-snug text-ink">
      <span className="text-ink-faint">{label}: </span>
      {value}
    </p>
  );
}

export function BackgroundPage() {
  const { profile, setProfile, meta } = useApp();
  const toast = useToast();

  const [form, setForm] = useState<FormState>(() => formFromProfile(profile));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [sampleLoading, setSampleLoading] = useState(false);
  const [confirmSample, setConfirmSample] = useState(false);

  const [fileBusy, setFileBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [cvRead, setCvRead] = useState<CvUploadResponse | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fullNameRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLDivElement>(null);

  const sectors = meta?.sectors ?? FALLBACK_SECTORS;
  const startupCount = meta?.dataset.startups ?? 251;
  const founderCount = meta?.dataset.founders ?? 488;

  const clearErrors = (...keys: string[]) => {
    setErrors((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const key of keys) {
        if (key in next) {
          delete next[key];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  };

  const markEdited = (factsMeta: Record<string, string>, factKey?: string) => {
    const next = { ...factsMeta };
    if (factKey && next[factKey] && next[factKey] !== 'edited') next[factKey] = 'edited';
    return next;
  };

  const update = <K extends keyof FormState>(key: K, value: FormState[K], factKey?: string) => {
    setForm((prev) => ({
      ...prev,
      [key]: value,
      factsMeta: markEdited(prev.factsMeta, factKey),
    }));
    clearErrors(String(key));
    setFormError(null);
  };

  const updateLink = (key: keyof FormState['links'], value: string) => {
    setForm((prev) => ({ ...prev, links: { ...prev.links, [key]: value }, factsMeta: markEdited(prev.factsMeta, 'links') }));
    clearErrors('links', `links.${key}`);
  };

  const updateExperience = (index: number, patch: Partial<ExperienceEntry>) => {
    setForm((prev) => ({
      ...prev,
      experience: prev.experience.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)),
      factsMeta: markEdited(prev.factsMeta, 'experience'),
    }));
    const keys = Object.keys(patch).map((field) => `experience.${index}.${field}`);
    clearErrors(...keys, 'experience', `experience.${index}`);
  };

  const addExperience = () => {
    setForm((prev) => (prev.experience.length >= 5 ? prev : { ...prev, experience: [...prev.experience, blankExperience()] }));
    setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => !key.startsWith('experience'))));
  };

  const removeExperience = (index: number) => {
    setForm((prev) => ({ ...prev, experience: prev.experience.filter((_, i) => i !== index) }));
    setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => !key.startsWith('experience'))));
  };

  const toggleSector = (sector: string) => {
    setForm((prev) => ({
      ...prev,
      preferredSectors: prev.preferredSectors.includes(sector)
        ? prev.preferredSectors.filter((item) => item !== sector)
        : [...prev.preferredSectors, sector],
    }));
    clearErrors('preferredSectors');
  };

  const handleFile = async (file: File) => {
    setUploadError(null);
    const extension = file.name.toLowerCase().split('.').pop() ?? '';
    if (!ACCEPTED_EXTENSIONS.includes(extension)) {
      setUploadError('That file type is not supported. Upload a PDF, DOCX, TXT or MD file, or add your profile manually.');
      return;
    }
    if (file.size > MAX_CV_BYTES) {
      setUploadError('That file is larger than 5 MB. Upload a shorter CV or add your profile manually.');
      return;
    }
    setFileBusy(true);
    try {
      const response = await api.uploadCv(file);
      setCvRead(response);
      setForm(applyCvPatch(response.patch, response.facts));
      // The form is now the user's own CV, not the fictional sample persona.
      if (profile?.isSample) setProfile({ ...profile, isSample: false });
      setErrors({});
      setFormError(null);
      toast.push('CV read. Review the facts below, then save.', 'success');
    } catch (error) {
      setUploadError(errorMessage(error));
    } finally {
      setFileBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  const scrollToForm = () => {
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => fullNameRef.current?.focus({ preventScroll: true }), 350);
  };

  const doLoadSample = async () => {
    setSampleLoading(true);
    setConfirmSample(false);
    setFormError(null);
    setUploadError(null);
    try {
      const { profile: sample } = await api.loadSample();
      setProfile(sample);
      setForm(formFromProfile(sample));
      setCvRead(null);
      setErrors({});
      setFileBusy(false);
      toast.push('Sample profile loaded. 488 founders are ranked for you.', 'success');
      navigate(href.matches);
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSampleLoading(false);
    }
  };

  const requestSample = () => {
    if (profile) setConfirmSample(true);
    else void doLoadSample();
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const nextErrors: Record<string, string> = {};
    if (!form.fullName.trim()) nextErrors.fullName = 'Add your name before saving.';
    const rawYear = form.graduationYear.trim();
    if (rawYear && (!/^\d{4}$/.test(rawYear) || Number(rawYear) < 1990 || Number(rawYear) > 2035)) {
      nextErrors.graduationYear = 'Enter a graduation year between 1990 and 2035.';
    }
    form.experience.forEach((entry, index) => {
      if (entry.company.trim() || entry.role.trim()) {
        if (!entry.company.trim()) nextErrors[`experience.${index}.company`] = 'Add the company or organisation.';
        if (!entry.role.trim()) nextErrors[`experience.${index}.role`] = 'Add your role.';
      }
    });
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setFormError(Object.values(nextErrors)[0]);
      return;
    }

    setSaving(true);
    try {
      const saved = await api.saveProfile(profileFromForm(form));
      setProfile(saved.profile);
      setForm(formFromProfile(saved.profile));
      setErrors({});
      toast.push('Background saved. Your matches are ready.');
      navigate(href.matches);
    } catch (error) {
      if (error instanceof ApiRequestError) {
        if (error.fields) setErrors(error.fields);
        setFormError(error.message);
      } else {
        setFormError(errorMessage(error));
      }
    } finally {
      setSaving(false);
    }
  };

  const fieldClass = (key: string) => cx('field-input', errors[key] && 'field-input-invalid');

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-10 pt-10 sm:px-6 lg:px-8">
      {!profile ? (
        <section className="animate-rise">
          <p className="eyebrow">Cold outreach for Indian startups</p>
          <h1 className="mt-4 max-w-4xl font-display text-[42px] font-semibold leading-[1.03] tracking-[-0.025em] text-ink sm:text-6xl lg:text-[70px]">
            Find Indian startups worth joining.{' '}
            <span className="font-normal italic text-rust">Write to the founder like a person.</span>
          </h1>
          <p className="mt-6 max-w-2xl text-[17px] leading-relaxed text-ink-soft">
            Add your background once. Chitthi pulls out the facts that matter, ranks {founderCount} founders across {startupCount}{' '}
            Indian startups against them, and drafts a short email built only from what you genuinely share.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-primary px-6 py-3 text-[15px]" onClick={requestSample} disabled={sampleLoading}>
              {sampleLoading ? <Spinner /> : <Spark width={16} height={16} />}
              {sampleLoading ? 'Loading the sample…' : 'Try the sample profile'}
            </button>
            <button type="button" className="btn btn-secondary px-6 py-3 text-[15px]" onClick={scrollToForm}>
              Add my background
            </button>
          </div>
          <dl className="mt-10 grid max-w-xl grid-cols-3 gap-4 border-t border-line pt-5">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Startups</dt>
              <dd className="mt-1 font-display text-3xl font-semibold text-ink">{startupCount}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Founders ranked</dt>
              <dd className="mt-1 font-display text-3xl font-semibold text-ink">{founderCount}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Public sources</dt>
              <dd className="mt-1 font-display text-3xl font-semibold text-ink">3</dd>
            </div>
          </dl>
          <p className="mt-4 max-w-xl text-[13px] leading-relaxed text-ink-faint">
            Y Combinator, Blume Ventures and Antler India — active, India-located startups with named founders. Every reason and
            email line is grounded in facts; no invented connections.
          </p>
        </section>
      ) : (
        <header className="animate-rise">
          <p className="eyebrow">Step 1 · Background</p>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-4xl font-semibold tracking-[-0.02em] text-ink sm:text-5xl">Your background</h1>
              <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-ink-soft">
                These facts power your ranking and your drafts. Edit anything — changes re-rank your matches the next time you
                open them.
              </p>
            </div>
            <a href={href.matches} className="nav-link">
              Back to matches
            </a>
          </div>
        </header>
      )}

      {profile?.isSample ? (
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rust/20 bg-rust-soft/60 px-4 py-3 text-sm text-ink">
          <p>
            <strong className="font-semibold">You&rsquo;re looking at the sample profile</strong> — fictional persona, real
            founders. Edit anything below, or reload the sample for a clean start.
          </p>
          <button type="button" className="btn btn-secondary px-3 py-1.5 text-xs" onClick={requestSample} disabled={sampleLoading}>
            {sampleLoading ? <Spinner /> : <Refresh width={13} height={13} />} Reset to sample
          </button>
        </div>
      ) : null}

      <div ref={formRef} className="mt-10 scroll-mt-24">
        {formError ? (
          <div className="mb-4">
            <ErrorBanner message={formError} />
          </div>
        ) : null}

        <form onSubmit={onSubmit} noValidate className="card overflow-hidden">
          {/* CV upload + what we read */}
          <section className="border-b border-line px-5 py-6 sm:px-8 sm:py-7">
            <SectionTitle
              title="Start from your CV"
              hint="Optional — upload a CV and we'll pull out education, experience, skills and interests for you to review."
            />
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cx(
                'rounded-2xl border border-dashed p-5 transition sm:p-6',
                dragging ? 'border-rust bg-rust-soft/60' : 'border-line-strong bg-paper/60 hover:border-rust/60',
              )}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.txt,.md,.markdown,application/pdf,text/plain"
                className="sr-only"
                aria-label="Upload CV file"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void handleFile(file);
                }}
              />
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rust-soft text-rust">
                    <FileText width={19} height={19} />
                  </span>
                  <div>
                    <p className="font-semibold text-ink">Drop your CV here</p>
                    <p className="mt-0.5 text-sm text-ink-soft">PDF, DOCX, TXT or MD · up to 5 MB. We read it and discard the file.</p>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary shrink-0"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={fileBusy}
                >
                  {fileBusy ? <Spinner /> : <Upload width={15} height={15} />}
                  {fileBusy ? 'Reading your CV…' : 'Choose a file'}
                </button>
              </div>
            </div>
            {uploadError ? (
              <div className="mt-4">
                <ErrorBanner message={uploadError} />
              </div>
            ) : null}
            {cvRead ? (
              <div className="mt-4">
                <ExtractedFacts read={cvRead} onDismiss={() => setCvRead(null)} />
              </div>
            ) : null}
          </section>

          {/* Basics */}
          <section className="border-b border-line px-5 py-6 sm:px-8 sm:py-7">
            <SectionTitle title="About you" hint="The facts every match and draft is built from." />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" htmlFor="full-name" error={errors.fullName}>
                <input
                  ref={fullNameRef}
                  id="full-name"
                  name="name"
                  autoComplete="name"
                  className={fieldClass('fullName')}
                  value={form.fullName}
                  onChange={(event) => update('fullName', event.target.value, 'fullName')}
                  placeholder="Ananya Iyer"
                  aria-invalid={Boolean(errors.fullName)}
                />
              </Field>
              <Field label="Headline" htmlFor="headline" optional error={errors.headline} hint="One line that sums you up. Appears in your drafts.">
                <input
                  id="headline"
                  className={fieldClass('headline')}
                  value={form.headline}
                  onChange={(event) => update('headline', event.target.value, 'headline')}
                  placeholder="Final-year CS student at BITS Pilani · building with LLMs"
                  aria-invalid={Boolean(errors.headline)}
                />
              </Field>
              <Field
                label="Your email (test sends only)"
                htmlFor="email"
                optional
                error={errors.email}
                hint="Chitthi only sends a test copy to this address. Founder emails are never used."
                className="sm:col-span-2"
              >
                <input
                  id="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  className={fieldClass('email')}
                  value={form.email}
                  onChange={(event) => update('email', event.target.value, 'email')}
                  placeholder="you@example.com"
                  aria-invalid={Boolean(errors.email)}
                />
              </Field>
              <Field label="Location" htmlFor="location" optional error={errors.location} hint="City you're in now — helps find founders nearby.">
                <input
                  id="location"
                  className={fieldClass('location')}
                  value={form.location}
                  onChange={(event) => update('location', event.target.value, 'location')}
                  placeholder="Bengaluru"
                />
              </Field>
              <Field label="Hometown" htmlFor="hometown" optional error={errors.hometown}>
                <input
                  id="hometown"
                  className={fieldClass('hometown')}
                  value={form.hometown}
                  onChange={(event) => update('hometown', event.target.value, 'hometown')}
                  placeholder="Bengaluru"
                />
              </Field>
              <Field label="College or university" htmlFor="college" optional error={errors.college}>
                <input
                  id="college"
                  className={fieldClass('college')}
                  value={form.college}
                  onChange={(event) => update('college', event.target.value, 'college')}
                  placeholder="BITS Pilani"
                />
              </Field>
              <Field label="Major" htmlFor="major" optional error={errors.major}>
                <input
                  id="major"
                  className={fieldClass('major')}
                  value={form.major}
                  onChange={(event) => update('major', event.target.value, 'major')}
                  placeholder="Computer Science"
                />
              </Field>
              <Field label="Graduation year" htmlFor="graduation-year" optional error={errors.graduationYear}>
                <input
                  id="graduation-year"
                  type="number"
                  inputMode="numeric"
                  min={1990}
                  max={2035}
                  className={fieldClass('graduationYear')}
                  value={form.graduationYear}
                  onChange={(event) => update('graduationYear', event.target.value, 'graduationYear')}
                  placeholder="2027"
                />
              </Field>
              <div className="grid gap-4 sm:col-span-2 sm:grid-cols-3">
                <Field label="GitHub" htmlFor="link-github" optional error={errors['links.github']}>
                  <input
                    id="link-github"
                    className={fieldClass('links.github')}
                    value={form.links.github}
                    onChange={(event) => updateLink('github', event.target.value)}
                    placeholder="github.com/you"
                    autoComplete="off"
                  />
                </Field>
                <Field label="LinkedIn" htmlFor="link-linkedin" optional error={errors['links.linkedin']}>
                  <input
                    id="link-linkedin"
                    className={fieldClass('links.linkedin')}
                    value={form.links.linkedin}
                    onChange={(event) => updateLink('linkedin', event.target.value)}
                    placeholder="linkedin.com/in/you"
                    autoComplete="off"
                  />
                </Field>
                <Field label="Portfolio" htmlFor="link-portfolio" optional error={errors['links.portfolio']}>
                  <input
                    id="link-portfolio"
                    className={fieldClass('links.portfolio')}
                    value={form.links.portfolio}
                    onChange={(event) => updateLink('portfolio', event.target.value)}
                    placeholder="yourname.dev"
                    autoComplete="off"
                  />
                </Field>
              </div>
            </div>
          </section>

          {/* Experience */}
          <section className="border-b border-line px-5 py-6 sm:px-8 sm:py-7">
            <SectionTitle title="Experience" hint="Internships, jobs, research or teaching. Up to five entries." />
            {form.experience.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line-strong bg-paper/50 px-4 py-4 text-sm text-ink-soft">
                No experience added yet. Add an internship, project role or teaching position if you have one.
              </p>
            ) : (
              <div className="space-y-3">
                {form.experience.map((entry, index) => (
                  <div key={index} className="rounded-xl border border-line bg-paper/50 p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Entry {index + 1}</span>
                      <button
                        type="button"
                        onClick={() => removeExperience(index)}
                        className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium text-ink-soft transition hover:bg-danger/10 hover:text-danger"
                      >
                        <X width={12} height={12} /> Remove
                      </button>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="Role" htmlFor={`exp-role-${index}`} error={errors[`experience.${index}.role`]}>
                        <input
                          id={`exp-role-${index}`}
                          className={fieldClass(`experience.${index}.role`)}
                          value={entry.role}
                          onChange={(event) => updateExperience(index, { role: event.target.value })}
                          placeholder="Software Engineering Intern"
                        />
                      </Field>
                      <Field label="Company or organisation" htmlFor={`exp-company-${index}`} error={errors[`experience.${index}.company`]}>
                        <input
                          id={`exp-company-${index}`}
                          className={fieldClass(`experience.${index}.company`)}
                          value={entry.company}
                          onChange={(event) => updateExperience(index, { company: event.target.value })}
                          placeholder="Finlite"
                        />
                      </Field>
                      <Field label="Period" htmlFor={`exp-period-${index}`} optional error={errors[`experience.${index}.period`]}>
                        <input
                          id={`exp-period-${index}`}
                          className={fieldClass(`experience.${index}.period`)}
                          value={entry.period ?? ''}
                          onChange={(event) => updateExperience(index, { period: event.target.value })}
                          placeholder="May 2026 – Jul 2026"
                        />
                      </Field>
                      <Field label="What you did" htmlFor={`exp-summary-${index}`} optional error={errors[`experience.${index}.summary`]} className="sm:col-span-2">
                        <textarea
                          id={`exp-summary-${index}`}
                          rows={2}
                          className={cx(fieldClass(`experience.${index}.summary`), 'resize-y')}
                          value={entry.summary ?? ''}
                          onChange={(event) => updateExperience(index, { summary: event.target.value })}
                          placeholder="Built a reconciliation dashboard in Python and PostgreSQL…"
                        />
                      </Field>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {form.experience.length < 5 ? (
              <button type="button" onClick={addExperience} className="btn btn-secondary mt-4 px-4 py-2 text-[13px]">
                + Add experience
              </button>
            ) : null}
          </section>

          {/* Skills & interests */}
          <section className="border-b border-line px-5 py-6 sm:px-8 sm:py-7">
            <SectionTitle title="Skills & interests" hint="Be specific — these are matched against what each startup works on." />
            <div className="grid gap-5 md:grid-cols-2">
              <Field label="Skills" htmlFor="skills" error={errors.skills} hint="Press Enter or a comma after each one. E.g. Python, Figma, SQL.">
                <TagInput
                  id="skills"
                  values={form.skills}
                  onChange={(next) => update('skills', next, 'skills')}
                  placeholder="Python, TypeScript, Figma…"
                  invalid={Boolean(errors.skills)}
                  describedBy={errors.skills ? 'skills-error' : undefined}
                />
              </Field>
              <Field label="Interests" htmlFor="interests" error={errors.interests} hint="What you care about outside coursework. E.g. Fintech, Cricket, Open source.">
                <TagInput
                  id="interests"
                  values={form.interests}
                  onChange={(next) => update('interests', next, 'interests')}
                  placeholder="Fintech, Cricket, Open source…"
                  max={15}
                  invalid={Boolean(errors.interests)}
                  describedBy={errors.interests ? 'interests-error' : undefined}
                />
              </Field>
            </div>
          </section>

          {/* Intent */}
          <section className="border-b border-line px-5 py-6 sm:px-8 sm:py-7">
            <SectionTitle title="What you want next" hint="Tells Chitthi which founders and sectors to put first." />
            <div className="grid gap-5">
              <Field label="Looking for" htmlFor="looking-for" optional error={errors.lookingFor}>
                <input
                  id="looking-for"
                  className={fieldClass('lookingFor')}
                  value={form.lookingFor}
                  onChange={(event) => update('lookingFor', event.target.value, 'lookingFor')}
                  placeholder="Founding engineer or SDE internship at an early-stage Indian startup"
                />
              </Field>
              <div>
                <p className="field-label">
                  Preferred sectors <span className="ml-1.5 font-normal normal-case tracking-normal text-ink-faint">pick any</span>
                </p>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Preferred sectors">
                  {sectors.map((sector) => {
                    const active = form.preferredSectors.includes(sector);
                    return (
                      <button
                        key={sector}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleSector(sector)}
                        className={cx(
                          'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition',
                          active ? 'border-ink bg-ink text-paper-2' : 'border-line bg-paper-2 text-ink-soft hover:border-ink/40 hover:text-ink',
                        )}
                      >
                        {active ? <Check width={12} height={12} /> : null}
                        {sector}
                      </button>
                    );
                  })}
                </div>
                {errors.preferredSectors ? (
                  <p role="alert" className="mt-1.5 text-sm text-danger">
                    {errors.preferredSectors}
                  </p>
                ) : null}
              </div>
              <Field label="Preferred cities" htmlFor="cities" optional error={errors.preferredCities} hint="Press Enter after each. E.g. Bengaluru, Mumbai, Remote.">
                <TagInput
                  id="cities"
                  values={form.preferredCities}
                  onChange={(next) => update('preferredCities', next)}
                  placeholder="Bengaluru, Mumbai, Remote…"
                  max={8}
                  invalid={Boolean(errors.preferredCities)}
                  describedBy={errors.preferredCities ? 'cities-error' : undefined}
                />
              </Field>
            </div>
          </section>

          {/* Open answer */}
          <section className="px-5 py-6 sm:px-8 sm:py-7">
            <SectionTitle title="A little more about you" />
            <Field
              label="What do you spend real time on outside work or study?"
              htmlFor="spend-time"
              optional
              error={errors['answers.whatSpendTimeOn'] || errors.answers}
              hint="A sentence or two. Used to find real common ground and personalise drafts."
            >
              <textarea
                id="spend-time"
                rows={3}
                className={cx(fieldClass('answers.whatSpendTimeOn'), 'resize-y')}
                value={form.spendTimeOn}
                onChange={(event) => update('spendTimeOn', event.target.value)}
                placeholder="Building small LLM tools for Indian fintech workflows, contributing to open-source developer tools, and following cricket."
              />
            </Field>
          </section>

          <div className="flex flex-col-reverse gap-3 border-t border-line bg-paper/50 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <p className="text-[13px] text-ink-faint">No account needed — your profile stays in this browser&rsquo;s session.</p>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn-secondary" onClick={requestSample} disabled={sampleLoading || saving}>
                {sampleLoading ? <Spinner /> : <Refresh width={14} height={14} />}
                {profile ? 'Load sample profile' : 'Try sample instead'}
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? (
                  <>
                    <Spinner /> Saving…
                  </>
                ) : (
                  <>
                    Save background <span aria-hidden="true">→</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>

      <ConfirmDialog
        open={confirmSample}
        title="Load the sample profile?"
        description="This replaces your background with the sample persona and clears any drafts and outreach logged in this browser."
        confirmLabel="Load sample"
        cancelLabel="Keep my profile"
        busy={sampleLoading}
        onConfirm={() => void doLoadSample()}
        onCancel={() => setConfirmSample(false)}
      />
    </div>
  );
}

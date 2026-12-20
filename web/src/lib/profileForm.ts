import type { ExperienceEntry, Profile } from './types';

export interface FormState {
  fullName: string;
  headline: string;
  email: string;
  location: string;
  hometown: string;
  college: string;
  major: string;
  graduationYear: string;
  links: { github: string; linkedin: string; portfolio: string };
  experience: ExperienceEntry[];
  skills: string[];
  interests: string[];
  lookingFor: string;
  preferredSectors: string[];
  preferredCities: string[];
  spendTimeOn: string;
  factsMeta: Record<string, string>;
}

export function emptyForm(): FormState {
  return {
    fullName: '',
    headline: '',
    email: '',
    location: '',
    hometown: '',
    college: '',
    major: '',
    graduationYear: '',
    links: { github: '', linkedin: '', portfolio: '' },
    experience: [],
    skills: [],
    interests: [],
    lookingFor: '',
    preferredSectors: [],
    preferredCities: [],
    spendTimeOn: '',
    factsMeta: {},
  };
}

export function formFromProfile(profile: Profile | null): FormState {
  if (!profile) return emptyForm();
  return {
    fullName: profile.fullName ?? '',
    headline: profile.headline ?? '',
    email: profile.email ?? '',
    location: profile.location ?? '',
    hometown: profile.hometown ?? '',
    college: profile.college ?? '',
    major: profile.major ?? '',
    graduationYear: profile.graduationYear != null ? String(profile.graduationYear) : '',
    links: {
      github: profile.links?.github ?? '',
      linkedin: profile.links?.linkedin ?? '',
      portfolio: profile.links?.portfolio ?? '',
    },
    experience: (profile.experience ?? []).map((entry) => ({
      company: entry.company ?? '',
      role: entry.role ?? '',
      period: entry.period ?? '',
      summary: entry.summary ?? '',
    })),
    skills: [...(profile.skills ?? [])],
    interests: [...(profile.interests ?? [])],
    lookingFor: profile.lookingFor ?? '',
    preferredSectors: [...(profile.preferredSectors ?? [])],
    preferredCities: [...(profile.preferredCities ?? [])],
    spendTimeOn: profile.answers?.whatSpendTimeOn ?? '',
    factsMeta: { ...(profile.factsMeta ?? {}) },
  };
}

function nullIfEmpty(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function profileFromForm(form: FormState): Profile {
  const year = form.graduationYear.trim();
  const parsedYear = year ? Number(year) : null;
  return {
    fullName: form.fullName.trim(),
    headline: nullIfEmpty(form.headline),
    email: nullIfEmpty(form.email),
    location: nullIfEmpty(form.location),
    hometown: nullIfEmpty(form.hometown),
    college: nullIfEmpty(form.college),
    major: nullIfEmpty(form.major),
    graduationYear: parsedYear !== null && Number.isFinite(parsedYear) ? parsedYear : null,
    links: {
      github: nullIfEmpty(form.links.github),
      linkedin: nullIfEmpty(form.links.linkedin),
      portfolio: nullIfEmpty(form.links.portfolio),
    },
    experience: form.experience
      .filter((entry) => entry.company.trim() || entry.role.trim())
      .map((entry) => ({
        company: entry.company.trim(),
        role: entry.role.trim(),
        period: nullIfEmpty(entry.period ?? ''),
        summary: nullIfEmpty(entry.summary ?? ''),
      })),
    skills: form.skills,
    interests: form.interests,
    lookingFor: nullIfEmpty(form.lookingFor),
    preferredSectors: form.preferredSectors,
    preferredCities: form.preferredCities,
    answers: form.spendTimeOn.trim() ? { whatSpendTimeOn: form.spendTimeOn.trim() } : {},
    factsMeta: form.factsMeta,
  };
}

const FACT_FIELD_MAP: Record<string, keyof FormState> = {
  fullName: 'fullName',
  headline: 'headline',
  email: 'email',
  location: 'location',
  college: 'college',
  major: 'major',
  graduationYear: 'graduationYear',
  skills: 'skills',
  interests: 'interests',
  experience: 'experience',
  links: 'links',
};

/** Merge CV-extracted facts into the editable form; fields the CV didn't mention are left untouched. */
export function applyCvPatch(form: FormState, patch: Partial<Profile>, facts: string[]): FormState {
  const next: FormState = {
    ...form,
    links: { ...form.links },
    experience: [...form.experience],
    skills: [...form.skills],
    interests: [...form.interests],
    factsMeta: { ...form.factsMeta },
  };
  if (patch.fullName) next.fullName = patch.fullName;
  if (patch.headline) next.headline = patch.headline;
  if (patch.email) next.email = patch.email;
  if (patch.location) next.location = patch.location;
  if (patch.college) next.college = patch.college;
  if (patch.major) next.major = patch.major;
  if (patch.graduationYear != null) next.graduationYear = String(patch.graduationYear);
  if (patch.links) {
    if (patch.links.github) next.links.github = patch.links.github;
    if (patch.links.linkedin) next.links.linkedin = patch.links.linkedin;
    if (patch.links.portfolio) next.links.portfolio = patch.links.portfolio;
  }
  if (patch.experience && patch.experience.length > 0) {
    next.experience = patch.experience.map((entry) => ({
      company: entry.company ?? '',
      role: entry.role ?? '',
      period: entry.period ?? '',
      summary: entry.summary ?? '',
    }));
  }
  if (patch.skills && patch.skills.length > 0) next.skills = [...patch.skills];
  if (patch.interests && patch.interests.length > 0) next.interests = [...patch.interests];
  for (const fact of facts) {
    const formKey = FACT_FIELD_MAP[fact];
    if (formKey) next.factsMeta[fact] = 'cv';
  }
  return next;
}

export function blankExperience(): ExperienceEntry {
  return { company: '', role: '', period: '', summary: '' };
}

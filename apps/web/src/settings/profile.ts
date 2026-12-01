// The local engineer profile ("prepared by" on reports and sender of packages, PRD §17–18) as form text.
import type { EngineerProfile } from '@oet/tonnage-core';

export interface ProfileForm {
  name: string;
  initials: string;
  company: string;
  role: string;
  contact: string;
}

const OPTIONAL = ['initials', 'company', 'role', 'contact'] as const;

export function profileToForm(profile: EngineerProfile | undefined): ProfileForm {
  return {
    name: profile?.name ?? '',
    initials: profile?.initials ?? '',
    company: profile?.company ?? '',
    role: profile?.role ?? '',
    contact: profile?.contact ?? '',
  };
}

/** The stored profile, or undefined while the name (the only required field) is empty. */
export function profileFromForm(form: Partial<ProfileForm> & { name: string }): EngineerProfile | undefined {
  const name = form.name.trim();
  if (name === '') return undefined;
  const profile: EngineerProfile = { name };
  for (const key of OPTIONAL) {
    const v = form[key]?.trim();
    if (v) profile[key] = v;
  }
  return profile;
}

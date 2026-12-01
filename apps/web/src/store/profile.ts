// The local engineer profile (PRD §17): name, initials, company, role, contact. Stamped as "prepared by" on issued
// revisions and used as the package sender. Kept in the IndexedDB `meta` store under `profile` (ADR-0033); never
// leaves the browser except inside a snapshot or package the user exports.
import { EngineerProfileSchema, type EngineerProfile } from '@oet/tonnage-core';
import { getMeta, openTonnageDb, setMeta, type TonnageDb } from './db';

type OpenDb = () => Promise<TonnageDb>;

/** The stored profile, or undefined when none is stored, it does not validate, or storage is unavailable. */
export async function loadProfile(
  openDb: OpenDb = () => openTonnageDb(),
): Promise<EngineerProfile | undefined> {
  let db: TonnageDb | undefined;
  try {
    db = await openDb();
    const parsed = EngineerProfileSchema.safeParse(await getMeta(db, 'profile'));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  } finally {
    db?.close();
  }
}

/** Stores the profile; false when storage is unavailable (the caller carries on: the profile is a convenience). */
export async function saveProfile(
  profile: EngineerProfile,
  openDb: OpenDb = () => openTonnageDb(),
): Promise<boolean> {
  let db: TonnageDb | undefined;
  try {
    db = await openDb();
    await setMeta(db, 'profile', EngineerProfileSchema.parse(profile));
    return true;
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

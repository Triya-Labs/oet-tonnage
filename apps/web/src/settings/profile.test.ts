import { describe, expect, it } from 'vitest';
import { profileFromForm, profileToForm } from './profile';

describe('engineer profile form', () => {
  it('needs a name', () => {
    expect(profileFromForm({ name: '  ', company: 'EPC' })).toBeUndefined();
  });
  it('trims and leaves out empty optional fields', () => {
    expect(
      profileFromForm({ name: ' A. Estimator ', initials: '', company: ' EPC Ltd ', role: ' ', contact: '' }),
    ).toEqual({ name: 'A. Estimator', company: 'EPC Ltd' });
  });
  it('round-trips a full profile', () => {
    const full = { name: 'A', initials: 'AE', company: 'C', role: 'Lead', contact: 'a@example.com' };
    expect(profileFromForm(profileToForm(full))).toEqual(full);
    expect(profileToForm(undefined)).toEqual({ name: '', initials: '', company: '', role: '', contact: '' });
  });
});

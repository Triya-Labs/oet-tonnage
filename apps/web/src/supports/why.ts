// The reason for a support's size in sentences (M9 step 2), from the check the kernel reports (KERNEL §4.2).
import { SKIRT_WIND_KPA, display, unitLabel, type SupportCheck, type UnitSystem } from '@oet/tonnage-core';
import { t, type StringKey } from '../app/i18n';
import { tf } from '../components/table/text';

const thousands = (v: number): string => String(v).replace(/\B(?=(\d{3})+$)/g, ',');
/** Three figures are enough for an estimate: 493.7 → 494, 1234 → 1,230. */
const figures = (v: number): string => {
  if (!(v > 0)) return '0';
  const step = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 2);
  return v < 10 ? String(Math.round(v * 10) / 10) : thousands(Math.round(v / step) * step);
};

const LBF_PER_KN = 224.809;
export const forceText = (kN: number, units: UnitSystem): string =>
  units === 'metric' ? `${figures(kN)} kN` : `${figures(kN * LBF_PER_KN)} lbf`;
const momentText = (kNm: number, units: UnitSystem): string =>
  units === 'metric' ? `${figures(kNm)} kN·m` : `${figures(kNm * 737.562)} lbf·ft`;
const lengthText = (mm: number, units: UnitSystem, quantity: 'length' | 'thickness'): string => {
  const d = display(mm, quantity, units);
  return `${d.text.replace(/\.0$/, '')} ${d.unit}`;
};

/** Sentences for the "Why this size" box, most useful first. */
export function whySentences(check: SupportCheck, what: StringKey | undefined, units: UnitSystem): string[] {
  const when = t(`supportSheet.case.${check.loadCase}`);
  const total = `${figures(display(check.totalKg, 'itemMass', units).value)} ${unitLabel('itemMass', units)}`;
  const kn = (v: number) => forceText(v, units);
  const out: string[] = [];
  if (check.momentKnM !== undefined || !what) {
    out.push(
      tf('supportSheet.why.skirt', {
        total,
        when,
        wind:
          units === 'metric'
            ? `${SKIRT_WIND_KPA.toFixed(1)} kN/m²`
            : `${figures(SKIRT_WIND_KPA * 20.885)} lb/ft²`,
        moment: momentText(check.momentKnM ?? 0, units),
      }),
    );
    if ((check.upliftKn ?? 0) >= 1) out.push(tf('supportSheet.why.uplift', { uplift: kn(check.upliftKn!) }));
    if (check.bolts)
      out.push(
        tf('supportSheet.why.bolts', {
          n: check.bolts.count,
          dia: lengthText(check.bolts.diaMm, units, 'thickness'),
        }),
      );
    if (check.rule === 'beyond') out.push(t('supportSheet.why.skirtBeyond'));
  } else {
    out.push(
      tf('supportSheet.why.load', { total, when, n: check.count, what: t(what), load: kn(check.loadKn) }),
    );
    const rating = kn(check.ratingKn ?? 0);
    if (check.rule === 'standard')
      out.push(
        check.standardToMm === undefined
          ? tf('supportSheet.why.standardPlain', { rating })
          : tf('supportSheet.why.standard', { to: lengthText(check.standardToMm, units, 'length'), rating }),
      );
    if (check.rule === 'heavier')
      out.push(
        check.standardKn === undefined
          ? tf('supportSheet.why.heavierPlain', { rating })
          : tf('supportSheet.why.heavier', { standard: kn(check.standardKn), rating }),
      );
    if (check.rule === 'calculated') out.push(tf('supportSheet.why.calculated', { rating }));
    if (check.rule === 'beyond') out.push(t('supportSheet.why.beyond'));
    if (check.rule === 'typed') out.push(t('supportSheet.why.typed'));
  }
  if (check.rule === 'company') out.push(t('supportSheet.why.company'));
  else if (check.rule !== 'typed') out.push(t('supportSheet.why.estimate'));
  return out;
}

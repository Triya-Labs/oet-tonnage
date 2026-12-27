// Pipe and tube sizes typed in the data book: NPS or DN for pipes (as in the nozzle list), inches for tubes.
import { datasetKey } from '@oet/tonnage-core';
import { t } from '../app/i18n';
import { parseNps } from '../builders/pipeSize';
import type { BookColumn } from './table';

type Read = NonNullable<BookColumn['read']>;

/** The size as the tables spell it: `1-1/2`. */
const label = (size: string | number): string | undefined => {
  const k = datasetKey('pipe.b36', [size, 'STD']);
  return k.ok ? k.key.split('|')[0] : undefined;
};

const reader =
  (size: (text: string) => string | number | undefined): Read =>
  (text) => {
    if (text.trim() === '') return { ok: true, value: null };
    const v = size(text);
    const l = v === undefined ? undefined : label(v);
    return l
      ? { ok: true, value: l }
      : { ok: false, message: t('dataBook.error.size', { text: text.trim() }) };
  };

export const readPipeSize = reader((text) => parseNps(text));
export const readTubeSize = reader((text) => text);

/** `1-1/2` as a number. */
export const sizeNumber = (size: string): number =>
  size.split('-').reduce((sum, p) => {
    const [a, b] = p.split('/').map(Number);
    return sum + (b === undefined ? a! : a! / b);
  }, 0);

// Under the Internals and Attachments tables (M9 step 5, ADR-0135): the item the user is on, its pieces drawn to scale,
// its sizes as boxes that take a number or a formula, and where it goes. The kernel supplies every size and weight.
import {
  type Equipment,
  type EquipmentResult,
  type EvaluatedLine,
  type Part,
  type PartInstance,
  type PartUseResult,
  type ProjectDoc,
} from '@oet/tonnage-core';
import { useId, useMemo, useRef, useState } from 'react';
import { t } from '../app/i18n';
import { localizeLabel } from '../app/lineLabel';
import { tf } from '../components/table/text';
import { SectionList } from '../components/SectionList';
import { effectivePlate } from '../builders/mainMaterial';
import { Sheet, type SheetContext } from '../customparts/context';
import { DrawnPicture } from '../customparts/DrawnPicture';
import { pipeSizes, readSection } from '../customparts/lists';
import { ShapeIcon } from '../customparts/ShapeIcon';
import { massText, namedSizes, numberText, unitText } from '../customparts/sheet';
import { Choice, SizeBox } from '../customparts/SizeBox';
import { useBoxes } from '../customparts/useBoxes';
import part_ from '../customparts/CustomPart.module.css';
import { sizeNumber } from '../databook/pipeSizeText';
import { specChoices, tablesInUse } from '../library/available';
import { useEvaluationStore } from '../store/evaluation';
import sheet_ from '../supports/SupportSheet.module.css';
import { countedIn } from './counted';
import styles from './ItemSheet.module.css';
import { lettersFor, piecesOf, type ItemPiece } from './pieces';
import { Placement } from './Placement';
import {
  choiceOf,
  itemSizes,
  problemWith,
  sizesTyped,
  unitsFor,
  withSection,
  withSize,
  withoutSizes,
  type ItemSize,
} from './sheet';

export interface ItemSheetProps {
  doc: ProjectDoc;
  equipment: Equipment;
  result: EquipmentResult | null;
  part: Part;
  instance: PartInstance;
  siteFitted: boolean;
  /** The line the item is weighed on. */
  lineId: string;
  lines: readonly EvaluatedLine[];
  /** Place of this item in the table, when there is more than one. */
  place?: { n: number; total: number } | undefined;
  onInstance: (change: (p: PartInstance) => PartInstance, key?: string) => void;
  onSiteFitted: (on: boolean) => void;
  /** Opens the size table of this item in the data book. */
  onOpenTable?: (() => void) | undefined;
  /** Opens the pieces: of a copy when the item is a built-in one. */
  onPieces: (use: PartUseResult | undefined) => void;
}

export function ItemSheet(props: ItemSheetProps) {
  const { doc, equipment, result, part, instance, onInstance } = props;
  const env = useEvaluationStore((s) => s.env);
  const id = useId();
  const root = useRef<HTMLElement>(null);
  const boxes = useBoxes(root);
  const [active, setActive] = useState<string>();
  const use = result?.parts?.find((p) => p.lineId === props.lineId);
  const units = unitsFor(instance, doc.unitSystem);
  const datasets = tablesInUse(env, doc.scoped.datasetOverrides);
  const specs = useMemo(() => specChoices(env, doc.scoped), [env, doc.scoped]);
  const pieces = useMemo(() => piecesOf(part, use, units), [part, use, units]);
  const counts = new Map<string, number>();
  for (const p of pieces) {
    const key = p.id.split(':')[0]!;
    counts.set(key, (counts.get(key) ?? 0) + Math.abs(p.qty));
  }
  const sizes = itemSizes(part, instance, use, counts);
  const main = sizes.filter((s) => !s.more);
  const more = sizes.filter((s) => s.more);
  const some = pieces.filter((p) => p.qty !== 0);
  // Nothing yet, such as tray beams before there are trays: the pieces are drawn all the same.
  const shown = some.length > 0 ? some : pieces;
  const letters = lettersFor(
    [...main, ...more].map((s) => s.input.name),
    pieces,
  );
  const choice = choiceOf(part.id);
  const chosen = use?.inputs.find((i) => i.name === choice?.input);

  // A formula sees the vessel's sizes and the item's own, by their shown names.
  const bindings = Object.fromEntries(
    (use?.inputs ?? []).flatMap((i) => {
      const binding = part.inputs.find((x) => x.name === i.name)?.binding;
      return binding ? [[binding, i.value]] : [];
    }),
  );
  const body = equipment.body;
  const hasShell = body.kind === 'vessel' || body.kind === 'exchanger' || body.kind === 'tank';
  const names = namedSizes(
    part,
    hasShell ? { 'shell.ID': 1, 'shell.OD': 1, 'shell.t': 1, 'body.length': 1, ...bindings } : bindings,
    body.kind === 'tank',
  );
  const context: SheetContext = {
    // Boxes are typed in the project's units, whatever the part was made in.
    part: { ...part, lengthUnit: units === 'imperial' ? 'in' : undefined },
    units,
    bindings,
    names,
    evaluation: undefined,
    results: new Map(),
    datasets,
    specs,
    sectionListId: `${id}-sections`,
    edit: () => undefined,
    register: boxes.register,
    activate: boxes.activate,
    move: boxes.move,
    pasteBlock: boxes.pasteBlock,
    selected: undefined,
    select: () => undefined,
  };

  const type = (input: string, value: number | string | undefined) =>
    onInstance((p) => withSize(p, input, value, units), `size:${input}`);
  const textOfSize = (s: ItemSize, v: number) =>
    `${s.pipe ? `NPS ${v}` : numberText(v, s.unit, units)} ${s.unitText ?? unitText(s.unit, units)}`.trim();
  const pipes = [...pipeSizes(datasets).keys()];
  const undo = (label: string, onClick: () => void, title?: string) => (
    <button type="button" className={sheet_.undo} title={title} aria-label={label} onClick={onClick}>
      {t('supportSheet.undo')}
    </button>
  );

  const row = (s: ItemSize) => {
    const { name } = s.input;
    return (
      <tr key={name} data-row={name} data-active={active === name || undefined}>
        <td className={sheet_.letter}>{letters.get(name)}</td>
        <td className={styles.name} aria-hidden="true">
          {s.name}
        </td>
        <td className={styles.value}>
          {s.pipe && typeof s.typed !== 'string' ? (
            <Choice
              label={s.name}
              hideLabel
              value={String(s.value)}
              options={[
                ...(pipes.some((p) => sizeNumber(p) === s.value)
                  ? []
                  : [{ value: String(s.value), label: `NPS ${s.value}` }]),
                ...pipes.map((p) => ({ value: String(sizeNumber(p)), label: `NPS ${p}` })),
              ]}
              onChange={(v) => type(name, Number(v))}
            />
          ) : (
            <SizeBox
              label={s.name}
              hideLabel
              value={s.typed ?? s.value}
              typed={s.typed !== undefined}
              unit={s.unit}
              unitName={s.unitText}
              result={s.value}
              commit={(v) => {
                if (s.input.unit === 'count' && typeof v === 'number' && !Number.isInteger(v))
                  return t('supportSheet.error.countZero');
                type(name, v);
              }}
              clear={() => type(name, undefined)}
              problem={problemWith(result?.diagnostics ?? [], props.lineId, name)}
              onActive={(on) => setActive((a) => (on ? name : a === name ? undefined : a))}
            />
          )}
        </td>
        <td className={styles.back}>
          {s.typed !== undefined &&
            undo(
              tf('supportSheet.undoOne', { name: s.name, value: textOfSize(s, s.auto) }),
              () => type(name, undefined),
              tf('supportSheet.automatic', { value: textOfSize(s, s.auto) }),
            )}
        </td>
      </tr>
    );
  };
  const table = (list: readonly ItemSize[], label: string) => (
    <table className={sheet_.table} aria-label={label}>
      <thead className={sheet_.hiddenHead}>
        <tr>
          <th scope="col">{t('supportSheet.col.letter')}</th>
          <th scope="col">{t('supportSheet.col.name')}</th>
          <th scope="col">{t('supportSheet.col.value')}</th>
          <th scope="col">{t('supportSheet.undo')}</th>
        </tr>
      </thead>
      <tbody>{list.map(row)}</tbody>
    </table>
  );

  const usesSection = (name: string) =>
    part.primitives.some((p) => p.params['designation'] === name && counts.get(p.id) !== 0);
  const kg = props.lines.reduce((sum, l) => sum + l.finishedKg, 0);
  const title = tf('supportSheet.title', { name: part.name });
  const plate = specs.find((s) => s.id === effectivePlate(equipment, doc.settings.formDefaults))?.name;

  return (
    <Sheet.Provider value={context}>
      <section ref={root} className={sheet_.root} aria-labelledby={`${id}-title`} data-testid="item-sheet">
        <SectionList id={context.sectionListId} />
        <div className={sheet_.head}>
          <h3 id={`${id}-title`} className={sheet_.title}>
            {title}
          </h3>
          {props.place && <span className={sheet_.place}>{tf('item.row', props.place)}</span>}
          {sizesTyped(instance) > 1 && (
            <button
              type="button"
              className={sheet_.undo}
              onClick={() => onInstance(withoutSizes, 'undo-all')}
            >
              {t('supportSheet.undoAll')}
            </button>
          )}
          <button
            type="button"
            className={sheet_.undo}
            title={part.scope === 'builtin' ? t('item.makeOwnHelp') : undefined}
            onClick={() => props.onPieces(use)}
          >
            {t('item.makeOwn')}
          </button>
        </div>
        {choice && (
          <div className={sheet_.choice} role="group" aria-label={t(choice.label)}>
            <span className={sheet_.choiceLabel}>{t(choice.label)}</span>
            {choice.options.map((o) => (
              <button
                key={o.value}
                type="button"
                className={sheet_.chip}
                aria-pressed={chosen?.value === o.value}
                onClick={() => {
                  const auto = chosen?.source === 'entered' ? chosen.auto : chosen?.value;
                  type(choice.input, o.value === auto ? undefined : o.value);
                }}
              >
                {t(o.label)}
              </button>
            ))}
            {instance.inputValues?.[choice.input] !== undefined &&
              undo(`${t('supportSheet.undo')}: ${t(choice.label)}`, () => type(choice.input, undefined))}
          </div>
        )}
        <div className={styles.columns}>
          <figure className={styles.figure}>
            <div className={styles.pieces}>
              {shown.map((p) => (
                <Piece key={p.id} piece={p} letters={letters} active={active} units={units} />
              ))}
            </div>
            {shown.some((p) => p.picture) && (
              <figcaption className={sheet_.caption}>{t('item.scale')}</figcaption>
            )}
          </figure>
          <div className={styles.sizes}>
            {(part.sections ?? [])
              .filter((s) => usesSection(s.name))
              .map((s) => {
                const now = use?.sections?.find((x) => x.name === s.name)?.value ?? s.default;
                const typed = instance.sections?.[s.name];
                return (
                  <div key={s.name} className={styles.section} data-row={s.name}>
                    <SizeBox
                      label={t('item.section')}
                      value={typed ?? now}
                      typed={typed !== undefined}
                      unit="section"
                      list={context.sectionListId}
                      read={(raw) => readSection(datasets, units, raw)}
                      commit={(v) =>
                        onInstance((p) => withSection(p, s.name, String(v)), `section:${s.name}`)
                      }
                      clear={() => onInstance((p) => withSection(p, s.name, undefined), `section:${s.name}`)}
                    />
                    {typed !== undefined &&
                      undo(`${t('supportSheet.undo')}: ${t('item.section')}`, () =>
                        onInstance((p) => withSection(p, s.name, undefined), `section:${s.name}`),
                      )}
                  </div>
                );
              })}
            {table(main, title)}
            {more.length > 0 && (
              <details className={sheet_.more}>
                <summary>{t('supportSheet.more')}</summary>
                {table(more, t('supportSheet.more'))}
              </details>
            )}
            <details className={sheet_.more}>
              <summary>{t('item.formula')}</summary>
              <div className={part_.chips} role="group" aria-label={t('item.formula')}>
                {names.map((n) => (
                  <button
                    key={n.name}
                    type="button"
                    className={part_.chip}
                    title={tf('customPart.insert', { name: n.label })}
                    // The box keeps its caret, so the name goes where the user was typing.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => boxes.insert(n.label)}
                  >
                    {n.label}
                  </button>
                ))}
              </div>
              <p className={part_.note}>{t('item.formulaHint')}</p>
            </details>
            <p className={sheet_.weight} data-testid="item-weight">
              {tf('item.weight', { kg: massText(kg, doc.unitSystem) })}
            </p>
            {use?.sizedBy && (
              <p className={part_.note} data-testid="sized-by">
                {use.sizedBy === 'size table'
                  ? t('item.sizedBySingle')
                  : tf('item.sizedBy', {
                      why: localizeLabel(use.sizedBy.replace(/^size table, /, ''), doc.unitSystem),
                    })}{' '}
                {props.onOpenTable && (
                  <button type="button" className={sheet_.undo} onClick={props.onOpenTable}>
                    {t('supportSheet.table')}
                  </button>
                )}
              </p>
            )}
            <p className={sheet_.legend}>
              {t('item.legend')}
              {units !== doc.unitSystem &&
                ` ${t(units === 'imperial' ? 'item.inchFormulas' : 'item.mmFormulas')}`}
            </p>
          </div>
          <section className={styles.place} aria-label={t('customPart.where')} data-row="place">
            <h4 className={part_.groupLabel}>{t('customPart.where')}</h4>
            <Placement
              equipment={equipment}
              part={part}
              instance={instance}
              siteFitted={props.siteFitted}
              specs={specs}
              plate={plate}
              onInstance={onInstance}
              onSiteFitted={props.onSiteFitted}
            />
            <p className={part_.note}>{countedIn(doc, equipment, part, props.siteFitted)}</p>
          </section>
        </div>
      </section>
    </Sheet.Provider>
  );
}

function Piece({
  piece,
  letters,
  active,
  units,
}: {
  piece: ItemPiece;
  letters: ReadonlyMap<string, string>;
  active: string | undefined;
  units: ProjectDoc['unitSystem'];
}) {
  const n = Math.abs(piece.qty);
  const count = String(Math.round(n * 100) / 100);
  const cut = piece.qty < 0 ? tf('item.cutOut', { name: piece.name }) : piece.name;
  const name = n === 1 ? cut : tf('item.pieceCount', { name: cut, n: count });
  const marked = (input: string | undefined, text: string) => {
    const letter = input && letters.get(input);
    return letter ? `${letter} ${text}` : text;
  };
  return (
    <figure className={styles.piece} data-testid="item-piece">
      <figcaption>{name}</figcaption>
      {piece.picture ? (
        <DrawnPicture
          picture={piece.picture}
          hole={piece.qty < 0}
          width={260}
          height={170}
          label={tf('customPart.pictureOf', { name: piece.name })}
          text={(d) => marked(d.input, numberText(Math.round(d.mm * 10) / 10, 'length', units))}
          isActive={(d) => d.input !== undefined && d.input === active}
        />
      ) : (
        <div className={part_.noPicture}>
          <ShapeIcon shape={piece.shape ?? 'known'} section={piece.section} />
        </div>
      )}
      {piece.more.length > 0 && (
        <p className={styles.more}>
          {piece.more.map((s, i) => (
            <span key={s.label} data-active={(s.input !== undefined && s.input === active) || undefined}>
              {i > 0 && ' · '}
              {s.label} {marked(s.input, s.text)}
            </span>
          ))}
        </p>
      )}
    </figure>
  );
}

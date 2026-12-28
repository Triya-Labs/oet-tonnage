// Tank tab (PRD §10, KERNEL §7, ADR-0077): the shell, courses, bottom, roof (and a supported cone's rafters,
// girders and columns), curb angle, wind girders, stairway or ladder and roof handrail of an atmospheric tank in the
// shared EditableTable. Rows are views of the body's own objects (see tank.ts); every table action is one store
// edit (one undo step). Plate counts, areas, weights and diagnostics are the kernel's; nothing here weighs. Rows
// carry the kernel's line ids, so hovering one lights the same part of the tank sketch and the other way round.
import {
  tankDefaultCurbAngle,
  tankDefaultRoofStructure,
  tankDefaultWindGirder,
  type Equipment,
  type EquipmentResult,
  type ProjectDoc,
  type TankBody,
} from '@oet/tonnage-core';
import { useMemo, type ReactNode } from 'react';
import { t } from '../app/i18n';
import { EditableTable, type TableChange } from '../components/table';
import { specChoices, tablesInUse } from '../library/available';
import { sectionOptions } from '../library/sections';
import { useEvaluationStore } from '../store/evaluation';
import { useProjectStore } from '../store/project';
import { useUiStore } from '../store/ui';
import { datasetResolverFor } from './exchanger';
import { LiquidsPanel } from './LiquidsPanel';
import {
  bottomColumns,
  bottomRow,
  coursesOf,
  courseColumns,
  courseRows,
  curbColumns,
  curbRow,
  girderColumns,
  girderRows,
  girdersOf,
  handrailColumns,
  handrailRow,
  newCourse,
  newGirder,
  roofColumns,
  roofPartColumns,
  roofPartRows,
  roofStructureHint,
  roofRow,
  shellColumns,
  shellRow,
  stairsColumns,
  stairsRow,
  tankBodyOf,
  tankDiagnostics,
  withBottomRow,
  withCurbRow,
  withHandrailRow,
  withRoofPartRow,
  withRoofRow,
  withShellRow,
  withStairsRow,
  type BottomRow,
  type CourseRow,
  type CurbRow,
  type GirderRow,
  type HandrailRow,
  type RoofPartRow,
  type RoofRow,
  type ShellRow,
  type StairsRow,
} from './tank';
import styles from './TankTab.module.css';

const editKey = (name: string, c: TableChange): string | undefined =>
  c.type === 'edit' ? `tank:${name}:${c.rowId}:${c.columnId}` : undefined;

/** Header (40 px) + dense rows (28 px) + the status line, so each table is as tall as its rows. */
const tableHeight = (rows: number, room: number) => 40 + rows * 28 + 36 + room;

function Section({
  id,
  title,
  hint,
  height,
  children,
}: {
  id: string;
  title: string;
  hint: string;
  height: number;
  children: ReactNode;
}) {
  return (
    <section className={styles.section} aria-labelledby={`tank-${id}`}>
      <h2 id={`tank-${id}`} className={styles.heading}>
        {title}
      </h2>
      <p className={styles.hint}>{hint}</p>
      <div className={styles.table} style={{ height }}>
        {children}
      </div>
    </section>
  );
}

export function TankTab({
  doc,
  equipment,
  result,
}: {
  doc: ProjectDoc;
  equipment: Equipment;
  result: EquipmentResult | null;
}) {
  const edit = useProjectStore((s) => s.editEquipment);
  const env = useEvaluationStore((s) => s.env);
  const hovered = useUiStore((s) => s.hoveredRowId);
  const setHovered = useUiStore((s) => s.setHoveredRowId);
  const body = tankBodyOf(equipment);
  const eq = equipment.id;

  const editBody = (recipe: (b: TankBody) => TankBody, key?: string) =>
    edit(eq, (e) => (e.body.kind === 'tank' ? { ...e, body: recipe(e.body) } : e), key);

  const specs = useMemo(() => specChoices(env, doc.scoped), [env, doc.scoped]);
  const plateSpecs = useMemo(() => specs.filter((s) => s.form === 'plate'), [specs]);
  const plateDefault = (() => {
    const id = equipment.formDefaultsOverride?.plate ?? doc.settings.formDefaults.plate;
    return plateSpecs.find((s) => s.id === id)?.name ?? id;
  })();

  const resolver = useMemo(() => datasetResolverFor(env, doc), [env, doc]);
  const sectionKnown = useMemo(
    () => (designation: string) => (resolver ? resolver.section(designation).ok : undefined),
    [resolver],
  );
  const tables = tablesInUse(env, doc.scoped.datasetOverrides);
  const sections = useMemo(() => sectionOptions(tables, doc.unitSystem), [tables, doc.unitSystem]);
  const suggestedCurb = useMemo(() => {
    if (!resolver || !body) return undefined;
    const c = tankDefaultCurbAngle(body.diameter, resolver);
    return c.designation ? { designation: c.designation, sectionFound: c.sectionFound } : undefined;
  }, [resolver, body]);
  const roofDefault = useMemo(
    () =>
      resolver && body && body.roof.type === 'cone-supported'
        ? tankDefaultRoofStructure(body, resolver)
        : undefined,
    [resolver, body],
  );
  const girderDefaults = useMemo(() => {
    const m = new Map<number, { label: string; kgPerM: number }>();
    if (!resolver || !body) return m;
    for (const g of body.windGirders) {
      if (m.has(g.elevation)) continue;
      const c = tankDefaultWindGirder(body, g.elevation, resolver).choice;
      if (c)
        m.set(g.elevation, {
          label: `${c.count === 2 ? '2 × ' : ''}${c.designation}`,
          kgPerM: c.kgPerM,
        });
    }
    return m;
  }, [resolver, body]);

  const diag = useMemo(() => tankDiagnostics(result?.diagnostics ?? []), [result]);
  const lines = useMemo(() => result?.lines ?? [], [result]);
  const common = { unitSystem: doc.unitSystem, rounding: doc.settings.rounding };
  const lapBottom = doc.settings.lapAllowancePct.bottom;
  const lapRoof = doc.settings.lapAllowancePct.roof;

  const shellCols = useMemo(
    () => (body ? shellColumns({ ...common, kernel: diag.byPath, lines, body, equipmentId: eq }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.unitSystem, doc.settings.rounding, diag, lines, body, eq],
  );
  const courseCols = useMemo(
    () =>
      body
        ? courseColumns({
            ...common,
            specs: plateSpecs,
            formDefaultName: plateDefault,
            body,
            lines,
            kernel: diag.byPath,
          })
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.unitSystem, doc.settings.rounding, plateSpecs, plateDefault, body, lines, diag],
  );
  const bottomCols = useMemo(
    () =>
      body
        ? bottomColumns({
            ...common,
            body,
            lapPct: lapBottom,
            lines,
            kernel: diag.byPath,
            sectionKnown,
            sections,
          })
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.unitSystem, doc.settings.rounding, body, lapBottom, lines, diag, sectionKnown, sections],
  );
  const roofCols = useMemo(
    () =>
      body
        ? roofColumns({
            ...common,
            body,
            lapPct: lapRoof,
            lines,
            kernel: diag.byPath,
            sectionKnown,
            sections,
          })
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.unitSystem, doc.settings.rounding, body, lapRoof, lines, diag, sectionKnown, sections],
  );
  const roofPartCols = useMemo(
    () =>
      body ? roofPartColumns({ ...common, body, lines, kernel: diag.byPath, sectionKnown, sections }) : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.unitSystem, doc.settings.rounding, body, lines, diag, sectionKnown, sections],
  );
  const curbCols = useMemo(
    () =>
      curbColumns({
        ...common,
        lines,
        kernel: diag.byPath,
        sectionKnown,
        sections,
        suggested: suggestedCurb,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.unitSystem, doc.settings.rounding, lines, diag, sectionKnown, sections, suggestedCurb],
  );
  const girderCols = useMemo(
    () =>
      body
        ? girderColumns({
            ...common,
            body,
            lines,
            kernel: diag.byPath,
            sectionKnown,
            sections,
            defaultFor: (z) => girderDefaults.get(z),
          })
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.unitSystem, doc.settings.rounding, body, lines, diag, sectionKnown, sections, girderDefaults],
  );
  const stairsCols = useMemo(
    () => stairsColumns({ ...common, lines, kernel: diag.byPath, sectionKnown, sections }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.unitSystem, doc.settings.rounding, lines, diag, sectionKnown, sections],
  );
  const handrailCols = useMemo(
    () => handrailColumns({ ...common, lines, kernel: diag.byPath }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.unitSystem, doc.settings.rounding, lines, diag],
  );

  if (!body) return <p className={styles.hint}>{t('tank.notTank')}</p>;

  const supported = body.roof.type === 'cone-supported';
  const courses = courseRows(eq, body);
  const girders = girderRows(eq, body);
  const hover = { highlightRowId: hovered, onRowHover: setHovered };

  return (
    <div className={styles.root}>
      <p className={styles.intro}>{t('tank.intro')}</p>
      {diag.checks.length > 0 && (
        <ul className={styles.checks} aria-label={t('tank.checks')}>
          {diag.checks.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}

      <Section
        id="shell"
        title={t('tank.shell.title')}
        hint={t('tank.shell.hint')}
        height={tableHeight(1, 24)}
      >
        <EditableTable<ShellRow>
          fixedRows
          label={t('tank.shell.label')}
          columns={shellCols}
          rows={[shellRow(body)]}
          getRowId={(r) => r.id}
          onChange={(rows, change) =>
            editBody((b) => withShellRow(b, rows[0] ?? shellRow(b)), editKey('shell', change))
          }
        />
      </Section>

      <Section
        id="courses"
        title={t('tank.courses.title')}
        hint={t('tank.courses.hint')}
        height={tableHeight(courses.length + 1, 40)}
      >
        <EditableTable<CourseRow>
          label={t('tank.courses.label')}
          columns={courseCols}
          rows={courses}
          getRowId={(r) => r.id}
          onChange={(rows, change) =>
            editBody((b) => ({ ...b, courses: coursesOf(rows, b.courses) }), editKey('courses', change))
          }
          createRow={() => ({ id: 'course-new', ...newCourse(body) })}
          duplicateRow={(r) => ({ ...r, id: 'course-new' })}
          emptyHint={t('tank.courses.empty')}
          {...hover}
        />
      </Section>

      <Section
        id="bottom"
        title={t('tank.bottom.title')}
        hint={t('tank.bottom.hint')}
        height={tableHeight(1, 130)}
      >
        <EditableTable<BottomRow>
          fixedRows
          label={t('tank.bottom.label')}
          columns={bottomCols}
          rows={[bottomRow(eq, body)]}
          getRowId={(r) => r.id}
          onChange={(rows, change) =>
            editBody((b) => withBottomRow(b, rows[0] ?? bottomRow(eq, b)), editKey('bottom', change))
          }
          {...hover}
        />
      </Section>

      <Section id="roof" title={t('tank.roof.title')} hint={t('tank.roof.hint')} height={tableHeight(1, 130)}>
        <EditableTable<RoofRow>
          fixedRows
          label={t('tank.roof.label')}
          columns={roofCols}
          rows={[roofRow(eq, body)]}
          getRowId={(r) => r.id}
          onChange={(rows, change) =>
            editBody((b) => withRoofRow(b, rows[0] ?? roofRow(eq, b)), editKey('roof', change))
          }
          {...hover}
        />
      </Section>

      {supported && (
        <Section
          id="roof-structure"
          title={t('tank.roofStructure.title')}
          hint={roofStructureHint(roofDefault, body.diameter, doc.unitSystem, doc.settings.rounding)}
          height={tableHeight(3, 0)}
        >
          <EditableTable<RoofPartRow>
            fixedRows
            label={t('tank.roofStructure.label')}
            columns={roofPartCols}
            rows={roofPartRows(eq, body)}
            getRowId={(r) => r.id}
            onChange={(rows, change) =>
              editBody(
                (b) => {
                  let next = b;
                  const before = roofPartRows(eq, b);
                  for (const row of rows) {
                    const was = before.find((x) => x.id === row.id);
                    if (!was || JSON.stringify(was) === JSON.stringify(row)) continue;
                    next = withRoofPartRow(next, row, roofDefault?.counts?.[row.part]);
                  }
                  return next;
                },
                editKey('roof-structure', change),
              )
            }
          />
        </Section>
      )}

      <Section id="curb" title={t('tank.curb.title')} hint={t('tank.curb.hint')} height={tableHeight(1, 24)}>
        <EditableTable<CurbRow>
          fixedRows
          label={t('tank.curb.label')}
          columns={curbCols}
          rows={[curbRow(eq, body)]}
          getRowId={(r) => r.id}
          onChange={(rows, change) =>
            editBody(
              (b) =>
                withCurbRow(
                  b,
                  rows[0] ?? curbRow(eq, b),
                  suggestedCurb?.sectionFound ? suggestedCurb.designation : undefined,
                ),
              editKey('curb', change),
            )
          }
          {...hover}
        />
      </Section>

      <Section
        id="girders"
        title={t('tank.girders.title')}
        hint={t('tank.girders.hint')}
        height={tableHeight(girders.length + 1, 40)}
      >
        <EditableTable<GirderRow>
          label={t('tank.girders.label')}
          columns={girderCols}
          rows={girders}
          getRowId={(r) => r.id}
          onChange={(rows, change) =>
            editBody((b) => ({ ...b, windGirders: girdersOf(rows) }), editKey('girders', change))
          }
          createRow={() => ({ id: 'girder-new', ...newGirder(body) })}
          duplicateRow={(r) => ({ ...r, id: 'girder-new' })}
          emptyHint={t('tank.girders.empty')}
          {...hover}
        />
      </Section>

      <Section
        id="stairs"
        title={t('tank.stairs.title')}
        hint={t('tank.stairs.hint')}
        height={tableHeight(1, 130)}
      >
        <EditableTable<StairsRow>
          fixedRows
          label={t('tank.stairs.label')}
          columns={stairsCols}
          rows={[stairsRow(eq, body)]}
          getRowId={(r) => r.id}
          onChange={(rows, change) =>
            editBody((b) => withStairsRow(b, rows[0] ?? stairsRow(eq, b)), editKey('stairs', change))
          }
          {...hover}
        />
      </Section>

      <Section
        id="handrail"
        title={t('tank.handrail.title')}
        hint={t('tank.handrail.hint')}
        height={tableHeight(1, 24)}
      >
        <EditableTable<HandrailRow>
          fixedRows
          label={t('tank.handrail.label')}
          columns={handrailCols}
          rows={[handrailRow(eq, body)]}
          getRowId={(r) => r.id}
          onChange={(rows, change) =>
            editBody((b) => withHandrailRow(b, rows[0] ?? handrailRow(eq, b)), editKey('handrail', change))
          }
          {...hover}
        />
      </Section>

      <LiquidsPanel doc={doc} equipment={equipment} result={result} />
    </div>
  );
}

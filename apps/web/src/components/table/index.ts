// Public surface of the shared table (docs/UI-DESIGN.md §4, ADR-0030). Tabs import from here.
export { EditableTable, type EditableTableProps, type RowTone, type TableChange } from './EditableTable';
export {
  checkboxColumn,
  computedColumn,
  integerColumn,
  layOut,
  matchOption,
  quantityColumn,
  selectColumn,
  textColumn,
  type CellValue,
  type Column,
  type ColumnKind,
  type ParseResult,
  type SelectOption,
} from './columns';
export type { FinishPasted, PasteQuestion } from './paste';

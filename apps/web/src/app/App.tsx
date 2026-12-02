import { Workbench } from '../workbench/Workbench';
import { useApplyStyle, useApplyTheme } from './useApplyTheme';

export function App() {
  useApplyTheme();
  useApplyStyle();
  return <Workbench />;
}

import { Workbench } from '../workbench/Workbench';
import { useApplyTheme } from './useApplyTheme';

export function App() {
  useApplyTheme();
  return <Workbench />;
}

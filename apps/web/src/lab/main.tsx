// Component lab (ADR-0030): `/lab.html` renders shared components in isolation for e2e tests and
// screenshots. Not linked from the app; a separate entry, so it adds nothing to the app's bundle.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/fonts.css';
import '../styles/tokens.css';
import '../styles/base.css';
import { TableLab } from './TableLab';

const root = document.getElementById('root');
if (!root) throw new Error('Tonnage lab: #root element missing from lab.html');

createRoot(root).render(
  <StrictMode>
    <TableLab />
  </StrictMode>,
);

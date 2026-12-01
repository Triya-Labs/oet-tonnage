import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/base.css';
import { App } from './app/App';
import { UpdateBanner } from './app/UpdateBanner';
import { startEvaluation } from './store/evaluation';
import { startSession } from './store/session';

// Outside React so StrictMode's double effects cannot start two sessions: IndexedDB autosave and the
// reopening of the last project (PRD §21), and live evaluation over the vendored datasets (ARCHITECTURE §3).
startSession();
startEvaluation();

const root = document.getElementById('root');
if (!root) throw new Error('Tonnage: #root element missing from index.html');

createRoot(root).render(
  <StrictMode>
    <App />
    <UpdateBanner />
  </StrictMode>,
);

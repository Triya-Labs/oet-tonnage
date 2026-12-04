import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/fonts.css';
import './styles/fonts-workshop.css';
import './styles/fonts-professional.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/motion.css';
import './styles/style-instrument.css';
import './styles/style-workshop.css';
import './styles/style-professional.css';
import { App } from './app/App';
import { UpdateBanner } from './app/UpdateBanner';
import { startEvaluation } from './store/evaluation';
import { registerLibraryPartSink } from './parts/save';
import { library, startLibrary } from './store/library';
import { startUserTemplates } from './store/userTemplates';
import { startPacks } from './store/packs';
import { startProjectFiles } from './store/projectFiles';
import { startSession } from './store/session';
import { startTabPresence } from './store/tabs';

// Outside React so StrictMode's double effects cannot start two sessions: IndexedDB autosave and the
// reopening of the last project (PRD §21), and live evaluation over the vendored datasets (ARCHITECTURE §3).
startSession();
// The user library (ADR-0049) before evaluation, which waits for it and layers it on the vendored datasets.
startLibrary();
// The part editor saves to the library through this sink (ADR-0050).
registerLibraryPartSink({
  save: (p) => library()!.savePart(p),
  versions: (id) => library()?.partVersions(id) ?? [],
});
// Installed standard packs (ADR-0053), before evaluation, which layers them on as env.packs.
startPacks();
startEvaluation();
// User equipment templates (ADR-0095): read on start, used by the new-equipment dialog.
startUserTemplates();
// Package export records, the linked local file and the export reminder; the multi-tab warning (ADR-0031).
startProjectFiles();
startTabPresence();

const root = document.getElementById('root');
if (!root) throw new Error('Tonnage: #root element missing from index.html');

createRoot(root).render(
  <StrictMode>
    <App />
    <UpdateBanner />
  </StrictMode>,
);

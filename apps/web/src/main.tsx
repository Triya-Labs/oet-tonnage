import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/base.css';
import { App } from './app/App';
import { UpdateBanner } from './app/UpdateBanner';

const root = document.getElementById('root');
if (!root) throw new Error('Tonnage: #root element missing from index.html');

createRoot(root).render(
  <StrictMode>
    <App />
    <UpdateBanner />
  </StrictMode>,
);

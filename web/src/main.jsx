import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

try {
  const theme = localStorage.getItem('helpdesk.theme');
  if (theme) document.documentElement.dataset.theme = theme;
} catch { /* sem preferência salva */ }

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

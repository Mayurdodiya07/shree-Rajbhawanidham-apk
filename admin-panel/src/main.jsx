import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Toaster } from 'react-hot-toast';
import './i18n';
import './index.css';
import App from './App';

// Open the native picker when clicking anywhere in a date/time box, not just on the small calendar icon
document.addEventListener('click', (e) => {
  const el = e.target;
  if (el instanceof HTMLInputElement && ['date', 'datetime-local', 'time', 'month'].includes(el.type) && !el.readOnly && !el.disabled) {
    try {
      el.showPicker();
    } catch {
      /* picker already open or not supported */
    }
  }
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
    <Toaster position="top-right" toastOptions={{ duration: 3500, style: { fontSize: '14px', borderRadius: '10px' } }} />
  </StrictMode>
);

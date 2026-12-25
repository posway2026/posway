import { installCapInput } from './lib/capInput.js';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './lib/theme.js';
import App from './App.jsx';
import './fonts.css';
import './index.css';
import { startErrorReport } from './lib/errorReport.js';
import { startNumberGuard } from './lib/numberGuard.js';

installCapInput();

startNumberGuard();
startErrorReport();
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);

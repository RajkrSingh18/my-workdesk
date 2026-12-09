import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider, PrivacyProvider, ThemeProvider, UIProvider } from './context.jsx';
import App from './App.jsx';
import './index.css';

createRoot(document.getElementById('root')).render(
  <BrowserRouter><ThemeProvider><UIProvider><PrivacyProvider><AuthProvider><App /></AuthProvider></PrivacyProvider></UIProvider></ThemeProvider></BrowserRouter>
);

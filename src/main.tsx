import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './styles/global.css';
import { LibraryImport } from './components/LibraryImport';

const pack = new URLSearchParams(location.hash.slice(1)).get('addLibrary')
  || new URLSearchParams(location.search).get('addLibrary');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {pack ? <LibraryImport source={pack} /> : <App />}
  </React.StrictMode>
);

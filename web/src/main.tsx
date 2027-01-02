import { render } from 'preact';
import './fonts.css';
import './app.css';
import { App } from './App.tsx';
import { boot, demo, loadDemo } from './store.ts';

const theme = localStorage.getItem('ontime.theme');
if (theme) document.documentElement.dataset.theme = theme;

// Refuse to run inside someone else's page.
if (window.top === window.self) {
  const start = () => { boot(); render(<App />, document.getElementById('app')!); };
  if (demo) import('./demo.ts').then((d) => { loadDemo(d.sample(), d.habits(), d.notes(), d.maps(), d.projects(), d.files()); start(); }); else start();
}

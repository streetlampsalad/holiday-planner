import { createRoot } from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import '../../../design-system/fonts.css';
import '../../../design-system/tokens.css';
import '../../../design-system/icons.css';
import '../../../design-system/components.css';
import './app.css';
import { App } from './App.tsx';

createRoot(document.getElementById('root')!).render(<App />);

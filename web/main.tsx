import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';

import '@fontsource-variable/manrope/wght.css';
import '@fontsource-variable/space-grotesk/wght.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/orbit.css';
import './styles/charts.css';
import './styles/overview.css';
import './styles/history.css';
import './styles/feedback.css';
import './styles/forms.css';
import './styles/responsive.css';
import './styles/tv.css';
import './styles/setup.css';

createRoot(document.getElementById('root')!).render(<App />);

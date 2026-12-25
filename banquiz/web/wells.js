import { roundWindow } from './round-window.js';

export const wellsTitle = 'Информационные колодцы';
const title = `Раунд 3. ${wellsTitle}.`;

export function mountWellsIntro(root, { icon, voice, onDone }) {
  const shell = roundWindow(root, { title, icon, opening: {}, onReady: onDone });
  shell.frame.classList.add('wells-round');
  voice?.show(shell.frame);
  return {
    get presenting() { return shell.presenting; },
    render() { voice?.show(shell.frame); },
    destroy: shell.destroy,
  };
}

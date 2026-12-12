// tv.html: the stage on the whole screen, nothing over it. The app's play-mode rules (styles/) size the stage for
// its layout (a share of a column) and draw its hud and log; here neither is wanted.
// (No "global" followed by a dot in a comment here: vanilla-extract reads that as CommonJS and won't scope the file.)
import { globalStyle } from '@vanilla-extract/css';

globalStyle('body', { background: '#000' });
globalStyle('#stageWrap', { position: 'fixed', inset: 0, flex: 'none', borderBottom: 0 });
globalStyle('#hud, #log', { display: 'none' });
// a dev build's debug corner (the mode's own km-button on the stage): nothing over the forest here either
globalStyle('#stageWrap > km-button', { display: 'none' });

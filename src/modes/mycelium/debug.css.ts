// The debug menu's styles (dev builds only: debug.ts): a panel in the top layer (popover), top right, over the stage.
import { globalStyle, style } from '@vanilla-extract/css';
import { layout, rgba, vars } from '../../styles/theme.css';

export const panel = style({
  position: 'fixed',
  inset: 'auto',
  top: `calc(56px + ${layout.safeTop})`,
  right: 8,
  margin: 0,
  width: 300,
  maxHeight: `calc(100dvh - 72px - ${layout.safeTop})`,
  overflowY: 'auto',
  padding: '8px 12px 12px',
  border: `1px solid ${rgba(vars.rgb.fg, 0.18)}`,
  borderRadius: 10,
  background: 'rgba(8,10,8,.86)',
  backdropFilter: 'blur(6px)',
  color: vars.color.text,
  font: '11px/1.5 ui-monospace, monospace',
});

export const section = style({ marginTop: 8 });

export const head = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  margin: '4px 0',
  color: rgba(vars.rgb.fg, 0.6),
  textTransform: 'uppercase',
  letterSpacing: '.08em',
});

/** a control: its name, its input, its value */
export const row = style({
  display: 'grid',
  gridTemplateColumns: '92px 1fr 52px',
  alignItems: 'center',
  gap: 6,
  minHeight: 22,
  selectors: { '&.pinned': { color: rgba(vars.rgb.accent, 1) } },
});

export const value = style({ textAlign: 'right', fontVariantNumeric: 'tabular-nums' });

/** checkboxes, several to a line */
export const checks = style({ display: 'flex', flexWrap: 'wrap', gap: '2px 12px' });

export const small = style({
  font: 'inherit',
  padding: '1px 8px',
  border: `1px solid ${rgba(vars.rgb.fg, 0.25)}`,
  borderRadius: 6,
  background: 'transparent',
  color: 'inherit',
  cursor: 'pointer',
});

export const readout = style({ whiteSpace: 'pre', color: rgba(vars.rgb.fg, 0.75), fontVariantNumeric: 'tabular-nums' });

globalStyle(`${panel} input[type="range"]`, { width: '100%', accentColor: rgba(vars.rgb.accent, 1) });
globalStyle(`${panel} input[type="checkbox"]`, { accentColor: rgba(vars.rgb.accent, 1), margin: '0 4px 0 0' });
globalStyle(`${panel} label`, { cursor: 'pointer', userSelect: 'none' });
globalStyle(`${panel} select`, {
  gridColumn: 'span 2',
  font: 'inherit',
  padding: '1px 4px',
  border: `1px solid ${rgba(vars.rgb.fg, 0.25)}`,
  borderRadius: 6,
  background: 'transparent',
  color: 'inherit',
});
globalStyle(`${panel} option`, { background: 'rgb(8,10,8)', color: vars.color.text });

/** the capture (capture/capture.ts): over the frozen stage, a region dragged out on it, a bar for the note */
export const captureLayer = style({
  position: 'absolute',
  inset: 0,
  zIndex: 7,
  cursor: 'crosshair',
  touchAction: 'none',
  boxShadow: `inset 0 0 0 2px ${rgba(vars.rgb.accent, 0.8)}`,
});

export const captureRegion = style({
  position: 'absolute',
  outline: `2px solid ${rgba(vars.rgb.accent, 1)}`,
  boxShadow: '0 0 0 100vmax rgba(0,0,0,.35)',
  pointerEvents: 'none',
});

export const captureBar = style({
  position: 'absolute',
  left: 8,
  right: 8,
  bottom: 8,
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 6,
  padding: '6px 8px',
  borderRadius: 8,
  background: 'rgba(8,10,8,.86)',
  color: vars.color.text,
  font: '11px/1.5 ui-monospace, monospace',
  cursor: 'auto',
});

export const captureHint = style({ flexBasis: '100%', color: rgba(vars.rgb.fg, 0.7) });

export const captureNote = style({
  flex: 1,
  minWidth: 160,
  font: 'inherit',
  padding: '3px 6px',
  border: `1px solid ${rgba(vars.rgb.fg, 0.25)}`,
  borderRadius: 6,
  background: 'transparent',
  color: 'inherit',
});

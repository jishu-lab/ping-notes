import { DROPDOWN_CSS } from '../dropdown-style';

export const QUICK_NOTE_CSS = `
* { box-sizing: border-box; }
html, body {
  margin: 0;
  height: 100%;
  background: var(--vscode-editor-background);
  color: var(--vscode-editor-foreground);
  font-family: var(--vscode-font-family);
  font-size: var(--vscode-font-size);
  font-weight: var(--vscode-font-weight);
}
body {
  min-height: 100vh;
}
button, input, select, textarea { font: inherit; color: inherit; }
button { cursor: pointer; }
.canvas {
  min-height: 100vh;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding: 11vh 24px 32px;
}
.card {
  width: min(720px, 100%);
  background: var(--vscode-editorWidget-background, var(--vscode-editor-background));
  color: var(--vscode-editorWidget-foreground, var(--vscode-editor-foreground));
  border: 1px solid var(--vscode-widget-border, var(--vscode-editorWidget-border, var(--vscode-contrastBorder, transparent)));
  border-radius: 8px;
  box-shadow: 0 16px 40px var(--vscode-widget-shadow, transparent);
  padding: 16px 16px 14px;
}
.card-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}
.card-head h1 {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}
.card-head h1 svg { display: block; opacity: 0.9; }
.card-head p {
  margin: 0;
  color: var(--vscode-descriptionForeground);
  font-size: 12px;
  text-align: right;
}
.editor-host {
  position: relative;
  min-height: 108px;
  max-height: 46vh;
  overflow: auto;
}
.cm-md-atxheading1 { font-size: 1.35em; font-weight: 700; }
.cm-md-atxheading2 { font-size: 1.2em; font-weight: 700; }
.cm-md-atxheading3 { font-size: 1.1em; font-weight: 650; }
.cm-md-strong { font-weight: 700; }
.cm-md-em { font-style: italic; }
.cm-md-strike { text-decoration: line-through; }
.cm-md-atxheading4, .cm-md-atxheading5, .cm-md-atxheading6 { font-weight: 650; }
.cm-md-link { color: var(--vscode-textLink-foreground); text-decoration: underline; }
.cm-bullet { color: var(--vscode-descriptionForeground); margin-right: 6px; }
.cm-md-code {
  font-family: var(--vscode-editor-font-family, monospace);
  background: var(--vscode-textCodeBlock-background, rgba(127,127,127,0.18));
  border-radius: 3px;
  padding: 0 3px;
}
.editor-tools {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 8px;
}
.attach-image {
  border: none;
  background: transparent;
  color: var(--vscode-textLink-foreground);
  padding: 0;
  font-size: 12px;
}
.attach-hint {
  color: var(--vscode-descriptionForeground);
  font-size: 12px;
}
.cm-line.cm-md-quote {
  border-left: 3px solid var(--vscode-textBlockQuote-border, var(--vscode-focusBorder, #0078d4));
  background: var(--vscode-textBlockQuote-background, rgba(127, 127, 127, 0.16));
  padding-left: 8px;
  color: var(--vscode-textBlockQuote-foreground, var(--vscode-descriptionForeground, inherit));
}
.cm-image { display: inline-block; position: relative; margin: 6px 0; max-width: 100%; overflow: visible; }
.cm-image img {
  display: block;
  max-width: 100%;
  height: auto;
  border-radius: 4px;
  cursor: pointer;
}
.cm-image.selected img {
  outline: 1px solid var(--vscode-focusBorder);
}
.cm-image-actions {
  display: none;
  position: absolute;
  top: 6px;
  right: 6px;
  gap: 4px;
  flex-wrap: nowrap;
  width: max-content;
  white-space: nowrap;
}
.cm-image.selected .cm-image-actions { display: flex; }
.cm-image-actions button {
  border: 1px solid var(--vscode-widget-border, rgba(0, 0, 0, 0.28));
  border-radius: 3px;
  padding: 2px 6px;
  background: var(--vscode-button-secondaryBackground, #3a3d41);
  color: var(--vscode-button-secondaryForeground, #ffffff);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
  font-size: 11px;
  white-space: nowrap;
  flex-shrink: 0;
}
.image-toolbar { display: none !important; }
.cm-image-handle {
  display: none;
  position: absolute;
  width: 8px;
  height: 8px;
  background: var(--vscode-editor-background);
  border: 1px solid var(--vscode-focusBorder);
  border-radius: 1px;
}
.cm-image.selected .cm-image-handle { display: block; }
.cm-image-handle.nw { left: -4px; top: -4px; cursor: nwse-resize; }
.cm-image-handle.ne { right: -4px; top: -4px; cursor: nesw-resize; }
.cm-image-handle.sw { left: -4px; bottom: -4px; cursor: nesw-resize; }
.cm-image-handle.se { right: -4px; bottom: -4px; cursor: nwse-resize; }
.cm-checkbox { margin: 0 6px 0 0; }
.image-toolbar {
  position: absolute;
  z-index: 4;
  transform: translateY(-100%);
  display: flex;
  gap: 4px;
  padding: 4px;
  border-radius: 4px;
  background: var(--vscode-editorWidget-background);
  border: 1px solid var(--vscode-widget-border, transparent);
}
.image-toolbar[hidden], .image-preview[hidden] { display: none; }
.image-toolbar button {
  border: 1px solid var(--vscode-widget-border, rgba(0, 0, 0, 0.28));
  border-radius: 3px;
  padding: 2px 6px;
  background: var(--vscode-button-secondaryBackground, #3a3d41);
  color: var(--vscode-button-secondaryForeground, #ffffff);
  font-size: 11px;
}
.image-preview {
  position: fixed;
  inset: 0;
  z-index: 8;
  display: flex;
  align-items: center;
  justify-content: center;
  background: color-mix(in srgb, var(--vscode-editor-background) 72%, transparent);
}
.image-preview img { max-width: 90%; max-height: 90%; }
.search-picker { position: relative; display: inline-flex; }
.search-picker-button {
  height: 26px;
  min-width: 136px;
  max-width: 200px;
  border-radius: 4px;
  border: 1px solid var(--vscode-dropdown-border, var(--vscode-input-border, transparent));
  background: var(--vscode-dropdown-background, var(--vscode-input-background));
  color: var(--vscode-dropdown-foreground, var(--vscode-input-foreground));
  padding: 0 22px 0 8px;
  font-size: 12px;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.select-wrap.has-adornment .search-picker-button { padding-left: 24px; }
.search-picker-panel {
  position: fixed;
  z-index: 20;
  top: calc(100% + 4px);
  left: 0;
  min-width: 280px;
  padding: 6px;
  border-radius: 6px;
  border: 1px solid var(--vscode-widget-border, var(--vscode-menu-border, transparent));
  background: var(--vscode-menu-background, var(--vscode-editorWidget-background));
  box-shadow: 0 8px 24px var(--vscode-widget-shadow, transparent);
}
.search-picker-search {
  width: 100%;
  height: 26px;
  margin-bottom: 6px;
  border-radius: 4px;
  border: 1px solid var(--vscode-input-border, transparent);
  background: var(--vscode-input-background);
  color: var(--vscode-input-foreground);
  padding: 0 8px;
}
.search-picker-list { max-height: 280px; overflow: auto; }
.search-picker-option {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  border: none;
  background: transparent;
  color: inherit;
  text-align: left;
  border-radius: 4px;
  padding: 4px 8px;
  font-size: 12px;
}
.search-picker-option.active,
.search-picker-option:hover {
  background: var(--vscode-menu-selectionBackground, var(--vscode-list-hoverBackground));
  color: var(--vscode-menu-selectionForeground, var(--vscode-list-activeSelectionForeground));
}
.search-picker-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.search-picker-option mark {
  background: var(--vscode-editor-findMatchHighlightBackground, rgba(234, 92, 0, 0.38));
  color: inherit;
  font-weight: 700;
  padding: 0 1px;
  margin: 0;
  border-radius: 2px;
}
.search-picker-option.active mark,
.search-picker-option:hover mark {
  background: var(--vscode-editor-findMatchBackground, #ea5c00);
  color: var(--vscode-editor-findMatchForeground, #ffffff);
}
.search-picker-hint, .search-picker-empty {
  color: var(--vscode-descriptionForeground);
  font-size: 11px;
}
.validation {
  min-height: 0;
  margin: 6px 2px 0;
  color: var(--vscode-errorForeground, var(--vscode-editorError-foreground, #f14c4c));
  font-size: 12px;
}
.validation:empty { display: none; }
.fields {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px 12px;
  width: 100%;
  margin-top: 14px;
}
.fields:has(#repository-field[hidden]) {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.card { overflow: visible; }
.fields { max-width: 100%; overflow: visible; }
.field {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  min-width: 0;
}
.field[hidden] { display: none; }
.field .select-wrap,
.field .search-picker,
.field .search-picker-button,
.field .tag-input {
  width: 100%;
  max-width: none;
  min-width: 0;
}
.field .search-picker { display: flex; }
.field-label {
  color: var(--vscode-descriptionForeground);
  font-size: 12px;
  white-space: nowrap;
}
.select-wrap { position: relative; display: inline-flex; align-items: center; }
.field .select-wrap, .field .select-wrap select { width: 100%; }
.select-wrap .adornment {
  position: absolute;
  left: 8px;
  display: none;
  pointer-events: none;
  color: var(--vscode-foreground);
  opacity: 0.85;
}
.select-wrap.has-adornment .adornment { display: inline-flex; }
.select-wrap select,
.tag-input,
.custom-interval input {
  height: 26px;
  border-radius: 4px;
  border: 1px solid var(--vscode-dropdown-border, var(--vscode-input-border, transparent));
  background: var(--vscode-dropdown-background, var(--vscode-input-background));
  color: var(--vscode-dropdown-foreground, var(--vscode-input-foreground));
  padding: 0 22px 0 8px;
  font-size: 12px;
  outline: none;
  appearance: none;
}
.select-wrap select:focus,
.tag-input:focus {
  border-color: var(--vscode-focusBorder);
  box-shadow: 0 0 0 1px var(--vscode-focusBorder);
}
.select-wrap.has-adornment select { padding-left: 24px; }
.select-wrap::after {
  content: "";
  position: absolute;
  right: 8px;
  width: 6px;
  height: 6px;
  border-right: 1.5px solid var(--vscode-foreground);
  border-bottom: 1.5px solid var(--vscode-foreground);
  transform: translateY(-2px) rotate(45deg);
  opacity: 0.75;
  pointer-events: none;
}
.tag-input { width: 100%; padding-right: 8px; }
.tag-input[hidden], #tag-wrap[hidden] { display: none; }
@media (max-width: 560px) {
  .fields,
  .fields:has(#repository-field[hidden]) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.tag-input::placeholder { color: var(--vscode-input-placeholderForeground); }
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.dot.low { background: var(--vscode-editorInfo-foreground, #3794ff); }
.dot.medium { background: var(--vscode-editorWarning-foreground, #cca700); }
.dot.high { background: var(--vscode-errorForeground, var(--vscode-editorError-foreground, #f14c4c)); }
.divider {
  height: 1px;
  margin: 14px 0 12px;
  background: var(--vscode-widget-border, var(--vscode-panel-border, transparent));
}
.remind-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.remind {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  cursor: pointer;
  user-select: none;
}
.remind input {
  width: 14px;
  height: 14px;
  margin: 0;
  accent-color: var(--vscode-focusBorder, var(--vscode-button-background));
}
.custom-interval {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--vscode-descriptionForeground);
  font-size: 12px;
}
.custom-interval[hidden] { display: none; }
.custom-interval input {
  width: 72px;
  padding: 0 8px;
  background: var(--vscode-input-background);
  color: var(--vscode-input-foreground);
  border-color: var(--vscode-input-border, var(--vscode-dropdown-border, transparent));
}
.custom-interval input:focus {
  border-color: var(--vscode-focusBorder);
  box-shadow: 0 0 0 1px var(--vscode-focusBorder);
}
.date-interval {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.date-interval[hidden] { display: none; }
.date-interval input {
  height: 26px;
  border-radius: 4px;
  border: 1px solid var(--vscode-input-border, var(--vscode-dropdown-border, transparent));
  background: var(--vscode-input-background);
  color: var(--vscode-input-foreground);
  padding: 0 8px;
  font-size: 12px;
  outline: none;
  color-scheme: inherit;
}
.date-interval input:focus {
  border-color: var(--vscode-focusBorder);
  box-shadow: 0 0 0 1px var(--vscode-focusBorder);
}
.date-interval input[type="date"] { width: 132px; }
.date-interval input[type="time"] { width: 108px; }
body.vscode-dark .date-interval input::-webkit-calendar-picker-indicator,
body.vscode-high-contrast .date-interval input::-webkit-calendar-picker-indicator {
  filter: invert(1);
  opacity: 0.9;
}
.footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 16px;
}
.footer p {
  margin: 0;
  color: var(--vscode-descriptionForeground);
  font-size: 12px;
}
.actions { display: flex; gap: 8px; flex-shrink: 0; flex-wrap: wrap; justify-content: flex-end; }
.actions button {
  height: 28px;
  border: none;
  border-radius: 4px;
  padding: 0 10px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.actions button[hidden] { display: none; }
.actions button:focus-visible {
  outline: 1px solid var(--vscode-focusBorder);
  outline-offset: 2px;
}
.primary {
  background: var(--vscode-button-background);
  color: var(--vscode-button-foreground);
}
.primary:hover { background: var(--vscode-button-hoverBackground, var(--vscode-button-background)); }
.secondary {
  background: var(--vscode-button-secondaryBackground);
  color: var(--vscode-button-secondaryForeground);
}
.secondary:hover { background: var(--vscode-button-secondaryHoverBackground, var(--vscode-button-secondaryBackground)); }
.hint { opacity: 0.8; font-size: 11px; }
@media (max-width: 560px) {
  .card-head { flex-direction: column; align-items: flex-start; }
  .card-head p { text-align: left; }
  .footer { flex-direction: column; align-items: stretch; }
  .actions { justify-content: flex-end; }
}
${DROPDOWN_CSS}
`;

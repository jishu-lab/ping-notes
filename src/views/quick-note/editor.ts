import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { syntaxTree } from '@codemirror/language';
import { EditorState, RangeSetBuilder, type Extension } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  keymap,
  placeholder,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown';

export interface LiveEditor {
  view: EditorView;
  getText(): string;
  setText(text: string): void;
  setAttachmentUris(uris: Record<string, string>): void;
  insertImage(id: string, uri: string, alt?: string): void;
  focus(): void;
  destroy(): void;
}

export interface LiveEditorOptions {
  parent: HTMLElement;
  nonce: string;
  placeholder: string;
  attachmentUris: Record<string, string>;
  onChange: () => void;
  onAttachRequest: () => void;
  onPasteImage: (file: File) => void;
  onDropImage: (file: File) => void;
}

const IMAGE_RE = /!\[([^\]]*)\]\(attachment:([A-Za-z0-9._-]+)(?:\s+"w=(\d+)")?\)/g;

export function createLiveEditor(options: LiveEditorOptions): LiveEditor {
  const uris = { ...options.attachmentUris };
  let selectedImage: { from: number; to: number; id: string } | undefined;
  const toolbar = document.createElement('div');
  toolbar.className = 'image-toolbar';
  toolbar.hidden = true;
  const preview = document.createElement('div');
  preview.className = 'image-preview';
  preview.hidden = true;

  const hideMarks = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildDecorations(view, uris);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = buildDecorations(update.view, uris);
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );

  const view = new EditorView({
    parent: options.parent,
    state: EditorState.create({
      doc: '',
      extensions: [
        history(),
        markdown({ base: markdownLanguage }),
        placeholder(options.placeholder),
        EditorView.cspNonce.of(options.nonce),
        EditorView.lineWrapping,
        hideMarks,
        keymap.of([
          { key: 'Enter', run: insertNewlineContinueMarkup },
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        EditorView.domEventHandlers({
          paste(event) {
            const file = imageFromClipboard(event.clipboardData);
            if (!file) {
              return false;
            }
            event.preventDefault();
            options.onPasteImage(file);
            return true;
          },
          drop(event) {
            const file = imageFromList(event.dataTransfer?.files);
            if (!file) {
              if (event.dataTransfer?.files?.length) {
                event.preventDefault();
                options.onPasteImage(event.dataTransfer.files[0] as File);
              }
              return false;
            }
            event.preventDefault();
            options.onDropImage(file);
            return true;
          },
          click(event, current) {
            const target = event.target;
            if (!(target instanceof HTMLElement)) {
              return false;
            }
            if (target.classList.contains('cm-checkbox')) {
              const pos = current.posAtDOM(target);
              toggleCheckbox(current, pos);
              return true;
            }
            const image = target.closest('.cm-image');
            if (image instanceof HTMLElement) {
              const from = Number(image.dataset.from);
              const to = Number(image.dataset.to);
              selectedImage = { from, to, id: image.dataset.id ?? '' };
              showToolbar(toolbar, image, current, selectedImage, preview);
              return true;
            }
            toolbar.hidden = true;
            selectedImage = undefined;
            return false;
          },
          keydown(event, current) {
            if ((event.key === 'Backspace' || event.key === 'Delete') && selectedImage) {
              event.preventDefault();
              current.dispatch({ changes: { from: selectedImage.from, to: selectedImage.to } });
              selectedImage = undefined;
              toolbar.hidden = true;
              return true;
            }
            if (event.key === 'Escape' && !preview.hidden) {
              event.preventDefault();
              event.stopPropagation();
              preview.hidden = true;
              return true;
            }
            return false;
          },
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            options.onChange();
          }
        }),
        theme,
      ],
    }),
  });

  options.parent.append(toolbar, preview);

  return {
    view,
    getText() {
      return view.state.doc.toString();
    },
    setText(text: string) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: text },
        selection: { anchor: Math.min(text.length, text.length) },
      });
    },
    setAttachmentUris(next: Record<string, string>) {
      Object.assign(uris, next);
      view.dispatch({});
    },
    insertImage(id: string, uri: string, alt = '') {
      uris[id] = uri;
      const markdownImage = `![${alt}](attachment:${id})`;
      const insert = `${view.state.doc.length > 0 && !view.state.doc.toString().endsWith('\n') ? '\n' : ''}${markdownImage}\n`;
      const from = view.state.selection.main.from;
      view.dispatch({
        changes: { from, insert },
        selection: { anchor: from + insert.length },
      });
      view.focus();
    },
    focus() {
      view.focus();
    },
    destroy() {
      view.destroy();
    },
  };
}

class ImageWidget extends WidgetType {
  constructor(
    readonly id: string,
    readonly uri: string,
    readonly alt: string,
    readonly width: number | undefined,
    readonly from: number,
    readonly to: number,
  ) {
    super();
  }
  override eq(other: ImageWidget) {
    return other.id === this.id && other.uri === this.uri && other.width === this.width && other.from === this.from;
  }
  override toDOM() {
    const wrap = document.createElement('div');
    wrap.className = 'cm-image';
    wrap.dataset.id = this.id;
    wrap.dataset.from = String(this.from);
    wrap.dataset.to = String(this.to);
    const img = document.createElement('img');
    img.src = this.uri;
    img.alt = this.alt || 'Attached image';
    if (this.width) {
      img.style.width = `${this.width}px`;
    }
    wrap.append(img);
    return wrap;
  }
  override ignoreEvent() {
    return false;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }
  override eq(other: CheckboxWidget) {
    return other.checked === this.checked;
  }
  override toDOM() {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'cm-checkbox';
    box.checked = this.checked;
    return box;
  }
}

function buildDecorations(view: EditorView, uris: Record<string, string>): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const ranges: { from: number; to: number; deco: Decoration }[] = [];
  const cursor = view.state.selection.main;
  const text = view.state.doc.toString();

  const imageRanges: { from: number; to: number }[] = [];
  IMAGE_RE.lastIndex = 0;
  let imageMatch: RegExpExecArray | null;
  while ((imageMatch = IMAGE_RE.exec(text))) {
    imageRanges.push({ from: imageMatch.index, to: imageMatch.index + imageMatch[0].length });
  }
  const insideImage = (from: number, to: number) => imageRanges.some((range) => from >= range.from && to <= range.to);

  syntaxTree(view.state).iterate({
    enter(node) {
      if (insideImage(node.from, node.to)) {
        return;
      }
      const active = cursor.from >= node.from && cursor.from <= node.to;
      if (node.name === 'HeaderMark' || node.name === 'EmphasisMark' || node.name === 'StrikethroughMark' || node.name === 'CodeMark' || node.name === 'QuoteMark' || node.name === 'LinkMark' || node.name === 'URL') {
        if (!active && !selectionTouches(cursor.from, cursor.to, node.from, node.to)) {
          ranges.push({ from: node.from, to: node.to, deco: Decoration.replace({}) });
        }
      }
      if (node.name === 'ATXHeading1' || node.name === 'ATXHeading2' || node.name === 'ATXHeading3') {
        ranges.push({ from: node.from, to: node.to, deco: Decoration.mark({ class: `cm-md-${node.name.toLowerCase()}` }) });
      }
      if (node.name === 'StrongEmphasis') {
        ranges.push({ from: node.from, to: node.to, deco: Decoration.mark({ class: 'cm-md-strong' }) });
      }
      if (node.name === 'Emphasis') {
        ranges.push({ from: node.from, to: node.to, deco: Decoration.mark({ class: 'cm-md-em' }) });
      }
      if (node.name === 'Strikethrough') {
        ranges.push({ from: node.from, to: node.to, deco: Decoration.mark({ class: 'cm-md-strike' }) });
      }
      if (node.name === 'InlineCode') {
        ranges.push({ from: node.from, to: node.to, deco: Decoration.mark({ class: 'cm-md-code' }) });
      }
      if (node.name === 'FencedCode') {
        ranges.push({ from: node.from, to: node.to, deco: Decoration.mark({ class: 'cm-md-fence' }) });
      }
      if (node.name === 'Blockquote') {
        ranges.push({ from: node.from, to: node.to, deco: Decoration.mark({ class: 'cm-md-quote' }) });
      }
      if (node.name === 'Link') {
        ranges.push({ from: node.from, to: node.to, deco: Decoration.mark({ class: 'cm-md-link' }) });
      }
    },
  });

  IMAGE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = IMAGE_RE.exec(text))) {
    const from = match.index;
    const to = from + match[0].length;
    const id = match[2] ?? '';
    const uri = uris[id];
    if (!uri) {
      continue;
    }
    const width = match[3] ? Number(match[3]) : undefined;
    ranges.push({
      from,
      to,
      deco: Decoration.replace({
        widget: new ImageWidget(id, uri, match[1] ?? '', width, from, to),
      }),
    });
  }

  const checkbox = /(^|\n)(\s*[-*+]\s+)\[([ xX])\]/g;
  while ((match = checkbox.exec(text))) {
    const markStart = match.index + match[1].length + match[2].length;
    const markEnd = markStart + 3;
    ranges.push({
      from: markStart,
      to: markEnd,
      deco: Decoration.replace({ widget: new CheckboxWidget(match[3] !== ' ') }),
    });
  }

  ranges.sort((a, b) => a.from - b.from || a.to - b.to);
  let last = -1;
  for (const range of ranges) {
    if (range.from < last) {
      continue;
    }
    builder.add(range.from, range.to, range.deco);
    last = range.to;
  }
  return builder.finish();
}

function selectionTouches(from: number, to: number, start: number, end: number): boolean {
  return from <= end && to >= start;
}

function toggleCheckbox(view: EditorView, pos: number): void {
  const line = view.state.doc.lineAt(pos);
  const match = /^(\s*[-*+]\s+)\[([ xX])\]/.exec(line.text);
  if (!match) {
    return;
  }
  const markStart = line.from + match[1].length;
  const checked = match[2] !== ' ';
  view.dispatch({
    changes: { from: markStart, to: markStart + 3, insert: checked ? '[ ]' : '[x]' },
  });
}

function showToolbar(
  toolbar: HTMLElement,
  image: HTMLElement,
  view: EditorView,
  selected: { from: number; to: number; id: string },
  preview: HTMLElement,
): void {
  toolbar.hidden = false;
  toolbar.replaceChildren();
  const smaller = button('Smaller', () => resize(view, selected, -40));
  const larger = button('Larger', () => resize(view, selected, 40));
  const open = button('Preview', () => {
    const img = image.querySelector('img');
    preview.hidden = false;
    preview.replaceChildren();
    if (img) {
      const clone = img.cloneNode(true);
      preview.append(clone);
    }
  });
  const remove = button('Remove', () => {
    view.dispatch({ changes: { from: selected.from, to: selected.to } });
    toolbar.hidden = true;
  });
  toolbar.append(smaller, larger, open, remove);
  const rect = image.getBoundingClientRect();
  const parent = toolbar.parentElement?.getBoundingClientRect();
  toolbar.style.top = `${rect.bottom - (parent?.top ?? 0) + 4}px`;
  toolbar.style.left = `${rect.left - (parent?.left ?? 0)}px`;
}

function resize(view: EditorView, selected: { from: number; to: number }, delta: number): void {
  const current = view.state.doc.sliceString(selected.from, selected.to);
  const match = /!\[([^\]]*)\]\(attachment:([A-Za-z0-9._-]+)(?:\s+"w=(\d+)")?\)/.exec(current);
  if (!match) {
    return;
  }
  const width = Math.max(80, (match[3] ? Number(match[3]) : 320) + delta);
  const next = `![${match[1]}](attachment:${match[2]} "w=${width}")`;
  view.dispatch({ changes: { from: selected.from, to: selected.to, insert: next } });
  selected.to = selected.from + next.length;
}

function button(label: string, run: () => void): HTMLButtonElement {
  const node = document.createElement('button');
  node.type = 'button';
  node.textContent = label;
  node.addEventListener('click', (event) => {
    event.preventDefault();
    run();
  });
  return node;
}

function imageFromClipboard(data: DataTransfer | null): File | undefined {
  if (!data) {
    return undefined;
  }
  for (let index = 0; index < data.items.length; index += 1) {
    const item = data.items[index];
    if (item?.type.startsWith('image/')) {
      return item.getAsFile() ?? undefined;
    }
  }
  return imageFromList(data.files);
}

function imageFromList(files: FileList | undefined): File | undefined {
  if (!files) {
    return undefined;
  }
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    if (file?.type.startsWith('image/')) {
      return file;
    }
  }
  return undefined;
}

const theme = EditorView.theme({
  '&': {
    minHeight: '108px',
    border: '1px solid var(--vscode-focusBorder)',
    borderRadius: '4px',
    background: 'var(--vscode-input-background)',
    color: 'var(--vscode-input-foreground)',
    fontSize: 'var(--vscode-font-size)',
  },
  '&.cm-focused': {
    outline: 'none',
    boxShadow: '0 0 0 1px var(--vscode-focusBorder)',
  },
  '.cm-content': {
    padding: '10px 12px',
    caretColor: 'var(--vscode-editorCursor-foreground, var(--vscode-foreground))',
    fontFamily: 'var(--vscode-font-family)',
    lineHeight: '1.45',
  },
  '.cm-placeholder': {
    color: 'var(--vscode-input-placeholderForeground)',
  },
  '.cm-md-atxheading1': { fontSize: '1.35em', fontWeight: '700' },
  '.cm-md-atxheading2': { fontSize: '1.2em', fontWeight: '700' },
  '.cm-md-atxheading3': { fontSize: '1.1em', fontWeight: '650' },
  '.cm-md-strong': { fontWeight: '700' },
  '.cm-md-em': { fontStyle: 'italic' },
  '.cm-md-strike': { textDecoration: 'line-through' },
  '.cm-md-code, .cm-md-fence': {
    fontFamily: 'var(--vscode-editor-font-family, monospace)',
    background: 'var(--vscode-textCodeBlock-background, transparent)',
  },
  '.cm-md-quote': {
    borderLeft: '3px solid var(--vscode-textBlockQuote-border, var(--vscode-focusBorder))',
    paddingLeft: '8px',
    color: 'var(--vscode-descriptionForeground)',
  },
  '.cm-md-link': { color: 'var(--vscode-textLink-foreground)', textDecoration: 'underline' },
});

export type { Extension };

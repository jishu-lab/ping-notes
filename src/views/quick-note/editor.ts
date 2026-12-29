import { defaultKeymap, history, indentWithTab, redo, undo } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { syntaxTree } from '@codemirror/language';
import { EditorState, Prec, RangeSetBuilder, type Extension } from '@codemirror/state';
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
import { linkHrefAt, linkRanges } from '../../util/links';
import { backspaceEmptyListItem, continueOrExitList } from './list-commands';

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
  initialText?: string;
  attachmentUris: Record<string, string>;
  onChange: () => void;
  onAttachRequest: () => void;
  onPasteImage: (file: File) => void;
  onDropImage: (file: File) => void;
  onDropUris: (uris: string[]) => void;
  onOpenLink: (href: string) => void;
  openLinkHint: string;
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
        this.decorations = buildDecorations(view, uris, options.openLinkHint);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = buildDecorations(update.view, uris, options.openLinkHint);
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );

  const extensions: Extension[] = [
        history(),
        markdown({ base: markdownLanguage, addKeymap: false }),
        placeholder(options.placeholder),
        EditorView.cspNonce.of(options.nonce),
        EditorView.lineWrapping,
        hideMarks,
        Prec.highest(
          keymap.of([
            { key: 'Enter', run: continueOrExitList },
            { key: 'Backspace', run: backspaceEmptyListItem },
            { key: 'Mod-z', run: consumeUndo, preventDefault: true, stopPropagation: true },
            { key: 'Mod-y', run: consumeRedo, preventDefault: true, stopPropagation: true },
            { key: 'Mod-Shift-z', run: consumeRedo, preventDefault: true, stopPropagation: true },
            { key: 'Ctrl-Shift-z', run: consumeRedo, preventDefault: true, stopPropagation: true },
          ]),
        ),
        keymap.of([...defaultKeymap, indentWithTab]),
        EditorView.domEventHandlers({
          paste(event) {
            const file = imageFromClipboard(event.clipboardData);
            const text = event.clipboardData?.getData('text/plain') ?? '';
            if (!file) {
              return false;
            }
            if (clipboardTextIsMeaningful(text)) {
              return false;
            }
            event.preventDefault();
            options.onPasteImage(file);
            return true;
          },
          dragover(event) {
            event.preventDefault();
            if (event.dataTransfer) {
              event.dataTransfer.dropEffect = 'copy';
            }
            return true;
          },
          click(event, current) {
            if (event.ctrlKey || event.metaKey) {
              const pos = current.posAtCoords({ x: event.clientX, y: event.clientY });
              const href = pos == null ? undefined : linkHrefAt(current.state.doc.toString(), pos);
              if (href) {
                event.preventDefault();
                options.onOpenLink(href);
                return true;
              }
            }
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
              markSelectedImage(current.dom, image);
              showToolbar(toolbar, image, current, selectedImage, preview);
              return true;
            }
            toolbar.hidden = true;
            selectedImage = undefined;
            markSelectedImage(current.dom, undefined);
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
  ];

  const view = new EditorView({
    parent: options.parent,
    state: EditorState.create({
      doc: options.initialText ?? '',
      extensions,
    }),
  });

  options.parent.append(toolbar, preview);

  return {
    view,
    getText() {
      return view.state.doc.toString();
    },
    setText(text: string) {
      if (view.state.doc.toString() === text) {
        return;
      }
      view.setState(
        EditorState.create({
          doc: text,
          selection: { anchor: text.length },
          extensions,
        }),
      );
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
  override toDOM(view: EditorView) {
    const wrap = document.createElement('div');
    wrap.className = 'cm-image';
    wrap.dataset.id = this.id;
    wrap.dataset.from = String(this.from);
    wrap.dataset.to = String(this.to);
    const img = document.createElement('img');
    img.src = this.uri;
    img.alt = this.alt || 'Attached image';
    img.draggable = false;
    if (this.width) {
      img.style.width = `${this.width}px`;
    }
    wrap.append(img);
    const actions = document.createElement('div');
    actions.className = 'cm-image-actions';
    const previewBtn = document.createElement('button');
    previewBtn.type = 'button';
    previewBtn.textContent = 'Preview';
    previewBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const preview = document.querySelector('.image-preview');
      if (preview instanceof HTMLElement) {
        preview.hidden = false;
        preview.replaceChildren(img.cloneNode(true));
      }
    });
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.textContent = 'Remove';
    removeBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      view.dispatch({ changes: { from: this.from, to: this.to } });
    });
    actions.append(previewBtn, removeBtn);
    wrap.append(actions);
    for (const corner of ['nw', 'ne', 'sw', 'se'] as const) {
      const handle = document.createElement('span');
      handle.className = `cm-image-handle ${corner}`;
      handle.addEventListener('mousedown', (event) => {
        event.preventDefault();
        event.stopPropagation();
        startImageResize(view, wrap, img, this.from, this.to, event.clientX);
      });
      wrap.append(handle);
    }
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

function buildDecorations(view: EditorView, uris: Record<string, string>, openLinkHint: string): DecorationSet {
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

  const constructs: { from: number; to: number }[] = [];
  syntaxTree(view.state).iterate({
    enter(node) {
      if (
        node.name.startsWith('ATXHeading') ||
        node.name === 'StrongEmphasis' ||
        node.name === 'Emphasis' ||
        node.name === 'Strikethrough' ||
        node.name === 'InlineCode' ||
        node.name === 'Link'
      ) {
        constructs.push({ from: node.from, to: node.to });
      }
    },
  });
  const constructActive = (from: number, to: number) =>
    constructs.some((range) => range.from <= from && range.to >= to && cursor.from >= range.from && cursor.from <= range.to);

  syntaxTree(view.state).iterate({
    enter(node) {
      if (insideImage(node.from, node.to)) {
        return;
      }
      if (node.name === 'QuoteMark') {
        const line = view.state.doc.lineAt(node.from);
        const caretOnLine = cursor.from <= line.to && cursor.to >= line.from;
        if (!caretOnLine) {
          ranges.push({ from: node.from, to: node.to, deco: Decoration.replace({}) });
        }
      }
      if (node.name === 'HeaderMark' || node.name === 'EmphasisMark' || node.name === 'StrikethroughMark' || node.name === 'CodeMark') {
        if (!constructActive(node.from, node.to) && !selectionTouches(cursor.from, cursor.to, node.from, node.to)) {
          ranges.push({ from: node.from, to: node.to, deco: Decoration.replace({}) });
        }
      }
      if (/^ATXHeading[1-6]$/.test(node.name)) {
        const inner = innerContentRange(view, node.from, node.to);
        if (inner) {
          ranges.push({ from: inner.from, to: inner.to, deco: Decoration.mark({ class: `cm-md-${node.name.toLowerCase()}` }) });
        }
      }
      if (node.name === 'StrongEmphasis' || node.name === 'Emphasis' || node.name === 'Strikethrough' || node.name === 'InlineCode') {
        const inner = innerContentRange(view, node.from, node.to);
        const cls =
          node.name === 'StrongEmphasis' ? 'cm-md-strong' : node.name === 'Emphasis' ? 'cm-md-em' : node.name === 'Strikethrough' ? 'cm-md-strike' : 'cm-md-code';
        if (inner) {
          ranges.push({ from: inner.from, to: inner.to, deco: Decoration.mark({ class: cls }) });
        }
      }
      if (node.name === 'FencedCode') {
        ranges.push({ from: node.from, to: node.to, deco: Decoration.mark({ class: 'cm-md-fence' }) });
      }
      if (node.name === 'Blockquote') {
        let pos = node.from;
        while (pos <= node.to) {
          const line = view.state.doc.lineAt(pos);
          ranges.push({ from: line.from, to: line.from, deco: Decoration.line({ class: 'cm-md-quote' }) });
          if (line.to >= node.to) {
            break;
          }
          pos = line.to + 1;
        }
      }
      if (node.name === 'Link') {
        const textEnd = linkTextEnd(view, node.from, node.to);
        if (textEnd > node.from + 1) {
          ranges.push({
            from: node.from + 1,
            to: textEnd - 1,
            deco: Decoration.mark({ class: 'cm-md-link', attributes: { title: openLinkHint } }),
          });
        }
        if (!(cursor.from >= node.from && cursor.from <= node.to)) {
          if (textEnd > node.from + 1) {
            ranges.push({ from: node.from, to: node.from + 1, deco: Decoration.replace({}) });
            ranges.push({ from: textEnd - 1, to: node.to, deco: Decoration.replace({}) });
          }
        }
      }
    },
  });

  for (const link of linkRanges(text)) {
    if (text.startsWith('[', link.from)) {
      continue;
    }
    ranges.push({
      from: link.from,
      to: link.to,
      deco: Decoration.mark({ class: 'cm-md-link', attributes: { title: openLinkHint } }),
    });
  }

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

  const bullet = /(^|\n)(\s*)([-*+])\s+(?!\[[ xX]\])/g;
  while ((match = bullet.exec(text))) {
    const markStart = match.index + match[1].length + match[2].length;
    const line = view.state.doc.lineAt(markStart);
    if (cursor.from >= line.from && cursor.from <= line.to) {
      continue;
    }
    ranges.push({
      from: markStart,
      to: markStart + 1,
      deco: Decoration.replace({ widget: new BulletWidget() }),
    });
  }

  const checkbox = /(^|\n)(\s*)([-*+]\s+)\[([ xX])\]/g;
  while ((match = checkbox.exec(text))) {
    const lineStart = match.index + match[1].length;
    const markStart = lineStart + match[2].length;
    const boxStart = markStart + match[3].length;
    ranges.push({
      from: markStart,
      to: boxStart + 3,
      deco: Decoration.replace({ widget: new CheckboxWidget(match[4] !== ' ') }),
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

function consumeUndo(view: EditorView): boolean {
  undo(view);
  return true;
}

function consumeRedo(view: EditorView): boolean {
  redo(view);
  return true;
}

function linkTextEnd(view: EditorView, from: number, to: number): number {
  const text = view.state.doc.sliceString(from, to);
  const close = text.indexOf(']');
  return close >= 0 ? from + close + 1 : to;
}

class BulletWidget extends WidgetType {
  override toDOM() {
    const node = document.createElement('span');
    node.className = 'cm-bullet';
    node.textContent = '•';
    return node;
  }
  override eq() {
    return true;
  }
}

function innerContentRange(view: EditorView, from: number, to: number): { from: number; to: number } | undefined {
  const text = view.state.doc.sliceString(from, to);
  const startSkip = /^(#{1,6}\s+|[*_~`]{1,2})/.exec(text)?.[0].length ?? 0;
  const endSkip = /([*_~`]{1,2})$/.exec(text)?.[0].length ?? 0;
  const innerFrom = from + startSkip;
  const innerTo = to - endSkip;
  return innerTo > innerFrom ? { from: innerFrom, to: innerTo } : undefined;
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
  toolbar.append(open, remove);
  const rect = image.getBoundingClientRect();
  const parent = toolbar.parentElement?.getBoundingClientRect();
  toolbar.style.top = `${rect.top - (parent?.top ?? 0) - 4}px`;
  toolbar.style.left = `${rect.left - (parent?.left ?? 0)}px`;
}

function markSelectedImage(root: HTMLElement, image: HTMLElement | undefined): void {
  root.querySelectorAll('.cm-image.selected').forEach((node) => node.classList.remove('selected'));
  image?.classList.add('selected');
}

function startImageResize(
  view: EditorView,
  wrap: HTMLElement,
  img: HTMLImageElement,
  from: number,
  to: number,
  startX: number,
): void {
  const startWidth = img.getBoundingClientRect().width || 320;
  const onMove = (event: MouseEvent) => {
    const next = Math.max(80, Math.round(startWidth + (event.clientX - startX)));
    img.style.width = `${next}px`;
    img.style.height = 'auto';
  };
  const onUp = (event: MouseEvent) => {
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
    const width = Math.max(80, Math.round(img.getBoundingClientRect().width || startWidth + (event.clientX - startX)));
    persistImageWidth(view, from, to, width);
    wrap.classList.add('selected');
    document.querySelectorAll('.image-toolbar').forEach((node) => {
      if (node instanceof HTMLElement) {
        node.hidden = true;
      }
    });
  };
  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);
}

function persistImageWidth(view: EditorView, from: number, to: number, width: number): void {
  const current = view.state.doc.sliceString(from, to);
  const match = /!\[([^\]]*)\]\(attachment:([A-Za-z0-9._-]+)(?:\s+"w=(\d+)")?\)/.exec(current);
  if (!match) {
    return;
  }
  const next = `![${match[1]}](attachment:${match[2]} "w=${Math.round(width)}")`;
  view.dispatch({ changes: { from, to, insert: next } });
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

function clipboardTextIsMeaningful(text: string): boolean {
  const value = text.trim();
  if (!value) {
    return false;
  }
  if (/^(https?:\/\/|file:\/\/|vscode-file:\/\/)/i.test(value) && /\.(png|jpe?g|gif|webp)(\?|#|$)/i.test(value)) {
    return false;
  }
  if (/^[^\s/\\]+\.(png|jpe?g|gif|webp)$/i.test(value)) {
    return false;
  }
  return true;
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
    border: '1px solid var(--vscode-input-border, var(--vscode-widget-border, var(--vscode-editorWidget-border, transparent)))',
    borderRadius: '4px',
    background: 'var(--vscode-input-background)',
    color: 'var(--vscode-input-foreground)',
    fontSize: 'var(--vscode-font-size)',
  },
  '&.cm-focused': {
    outline: 'none',
    border: '1px solid var(--vscode-focusBorder)',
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
    borderLeft: '3px solid var(--vscode-textBlockQuote-border, var(--vscode-focusBorder, #0078d4))',
    background: 'var(--vscode-textBlockQuote-background, rgba(127, 127, 127, 0.16))',
    paddingLeft: '8px',
    color: 'var(--vscode-textBlockQuote-foreground, var(--vscode-descriptionForeground, inherit))',
  },
  '.cm-md-link': { color: 'var(--vscode-textLink-foreground)', textDecoration: 'underline' },
});

export type { Extension };
